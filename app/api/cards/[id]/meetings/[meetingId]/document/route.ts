import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound, badRequest, ApiError } from '@/lib/api';
import { canAttachCardDocument, canViewUnit } from '@/lib/permissions';
import { attachmentSizeAllowed, canAttachDiagnosticDocument, contentDisposition, detectAttachmentType } from '@/lib/card-attachment';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import type { StageType } from '@/lib/stage-type';
import { loadCommercialCard } from '@/lib/commercial/repository';
import { canChangeMeetingDocument, meetingCardState, meetingDocumentCardLock } from '@/lib/commercial/meetings';

type Params = { id: string; meetingId: string };

export const GET = withAuth<Params>(async (request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canViewUnit(await withUnitOrg(actor, [code]), code), 'Você não tem acesso a este Card.');
  const meeting = await prisma.cardMeeting.findFirst({ where: { id: params.meetingId, cardId: card.id, hiddenAt: null }, select: { id: true } });
  if (!meeting) throw notFound('Reunião não encontrada.');
  const document = await prisma.cardDocumentAttachment.findUnique({ where: { meetingId: meeting.id }, select: { fileName: true, mimeType: true, sizeBytes: true, data: true } });
  if (!document) throw notFound('Esta reunião não tem documento.');
  const url = new URL(request.url);
  return new NextResponse(new Uint8Array(document.data), { headers: { 'Content-Type': document.mimeType, 'Content-Length': String(document.sizeBytes), 'Content-Disposition': contentDisposition(document.fileName, url.searchParams.get('download') === '1'), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, no-store' } });
});

export const POST = withAuth<Params>(async (request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canAttachCardDocument(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  // D-73: Card fechado bloqueia; Card reaberto só aceita documento em reunião da rodada atual. Card legado em GANHO sem
  // evento cai na janela de Etapa (422) logo abaixo, como antes; ele continua recusado.
  const state = { ...meetingCardState(card), stageType: null };
  const cardLock = meetingDocumentCardLock('REPLACE', state);
  if (!cardLock.ok) throw new ApiError(cardLock.status, cardLock.error, { code: cardLock.code });
  const meeting = await prisma.cardMeeting.findFirst({ where: { id: params.meetingId, cardId: card.id } });
  if (!meeting) throw notFound('Reunião não encontrada.');
  const roundLock = canChangeMeetingDocument('REPLACE', state, meeting);
  if (!roundLock.ok) throw new ApiError(roundLock.status, roundLock.error, { code: roundLock.code });
  if (meeting.hiddenAt) throw new ApiError(422, 'Esta reunião está oculta e não aceita documento.', { code: 'MEETING_DOCUMENT_NOT_ALLOWED' });
  if (meeting.type !== 'RD') throw new ApiError(422, 'O documento do diagnóstico só é aceito em reunião de diagnóstico (RD).', { code: 'MEETING_DOCUMENT_NOT_ALLOWED' });
  const stageType = card.phase.stageType as StageType;
  if (!canAttachDiagnosticDocument({ meetingType: meeting.type as 'RD' | 'RP', meetingHidden: Boolean(meeting.hiddenAt), stageType, createdDirectlyInRp: card.createdDirectlyInRp })) {
    const atual = COMMERCIAL_CONFIG.stageLabels[stageType] ?? 'esta etapa';
    throw new ApiError(422, `O documento do diagnóstico só é aceito com o Card em "Reunião marcada" ou em "Reunião de diagnóstico" (ou em "Reunião de proposta", se o Card foi criado diretamente nela). O Card está em "${atual}".`, { code: 'MEETING_DOCUMENT_NOT_ALLOWED' });
  }
  if (!meeting.heldAt) throw badRequest('Registre a realização da RD antes de anexar o diagnóstico.');
  if (Number(request.headers.get('content-length') ?? 0) > COMMERCIAL_CONFIG.attachments.maxFileBytes + 64 * 1024) throw new ApiError(413, 'Arquivo muito grande. O limite é de 10 MB.', { code: 'FILE_TOO_LARGE' });
  let form: FormData;
  try { form = await request.formData(); } catch { throw badRequest('Envie um formulário multipart com o campo "file".'); }
  const file = form.get('file');
  if (!(file instanceof File)) throw badRequest('Selecione um arquivo de diagnóstico.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectAttachmentType(bytes);
  if (!attachmentSizeAllowed(bytes)) throw new ApiError(413, 'Arquivo vazio ou maior que 10 MB.', { code: 'FILE_TOO_LARGE' });
  if (!type) throw new ApiError(415, 'Formato não aceito. Use PDF, JPG, PNG ou WebP.', { code: 'UNSUPPORTED_FILE_TYPE' });
  const safeName = `${file.name.replace(/[\\/]+/g, '_').replace(/[\u0000-\u001f\u007f"<>:|?*]/g, '').slice(0, 116) || 'diagnostico'}${type.extension}`;
  const saved = await prisma.$transaction(async (tx) => {
    // `version` é uma sequência interna por Card (única em cardId+purpose+version); cada reunião RD tem o seu documento.
    // Trava a linha do Card para que anexos simultâneos em reuniões diferentes não calculem o mesmo número.
    await tx.$queryRaw`SELECT "id" FROM "Card" WHERE "id" = ${card.id} FOR UPDATE`;
    const previous = await tx.cardDocumentAttachment.findUnique({ where: { meetingId: meeting.id }, select: { fileName: true } });
    await tx.cardDocumentAttachment.deleteMany({ where: { meetingId: meeting.id } });
    const last = await tx.cardDocumentAttachment.aggregate({ where: { cardId: card.id, purpose: 'DIAGNOSTICO' }, _max: { version: true } });
    const created = await tx.cardDocumentAttachment.create({ data: { cardId: card.id, meetingId: meeting.id, purpose: 'DIAGNOSTICO', version: (last._max.version ?? 0) + 1, fileName: safeName, mimeType: type.mimeType, sizeBytes: bytes.byteLength, data: Buffer.from(bytes), uploadedById: actor.id } });
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `${previous ? 'Documento do diagnóstico substituído' : 'Documento do diagnóstico anexado'}: ${safeName}.`, metadata: JSON.stringify({ purpose: 'DIAGNOSTICO', meetingId: meeting.id, fileName: safeName, replacedFileName: previous?.fileName ?? null, sizeBytes: bytes.byteLength }) } });
    return created;
  });
  return NextResponse.json({ id: saved.id, fileName: saved.fileName, mimeType: saved.mimeType, sizeBytes: saved.sizeBytes }, { status: 201 });
});

export const DELETE = withAuth<Params>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canAttachCardDocument(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  const state = meetingCardState(card);
  const cardLock = meetingDocumentCardLock('REMOVE', state);
  if (!cardLock.ok) throw new ApiError(cardLock.status, cardLock.error, { code: cardLock.code });
  const meeting = await prisma.cardMeeting.findFirst({ where: { id: params.meetingId, cardId: card.id } });
  if (!meeting) throw notFound('Reunião não encontrada.');
  const roundLock = canChangeMeetingDocument('REMOVE', state, meeting);
  if (!roundLock.ok) throw new ApiError(roundLock.status, roundLock.error, { code: roundLock.code });
  await prisma.$transaction(async (tx) => {
    const document = await tx.cardDocumentAttachment.findUnique({ where: { meetingId: meeting.id }, select: { fileName: true } });
    if (!document) throw notFound('Esta reunião não tem documento.');
    await tx.cardDocumentAttachment.delete({ where: { meetingId: meeting.id } });
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Documento do diagnóstico removido: ${document.fileName}.`, metadata: JSON.stringify({ purpose: 'DIAGNOSTICO', meetingId: meeting.id, fileName: document.fileName }) } });
  });
  return NextResponse.json({ success: true });
});
