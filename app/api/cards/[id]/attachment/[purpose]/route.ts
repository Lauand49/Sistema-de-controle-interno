import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound, badRequest, ApiError } from '@/lib/api';
import { canAttachCardDocument, canViewUnit } from '@/lib/permissions';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { canAttachProposal, contentDisposition, detectAttachmentType, attachmentSizeAllowed, sanitizePdfFileName } from '@/lib/card-attachment';
import { isGainCurrent } from '@/lib/commercial/gain';
import { loadCommercialCard } from '@/lib/commercial/repository';
import { canDeleteProposalVersion, nextAttachmentVersion } from '@/lib/commercial/engine';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; purpose: string };

export const GET = withAuth<Params>(async (request, { params, actor }) => {
  if (params.purpose !== 'PROPOSTA') throw new ApiError(400, 'Finalidade de anexo desconhecida. Só o PDF da proposta (PROPOSTA) usa esta rota; o documento do diagnóstico é anexado à reunião.', { code: 'UNKNOWN_ATTACHMENT_PURPOSE' });
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canViewUnit(await withUnitOrg(actor, [code]), code), 'Você não tem acesso a este Card.');
  const url = new URL(request.url);
  if (url.searchParams.get('meta') === '1') {
    const versions = await prisma.cardDocumentAttachment.findMany({ where: { cardId: card.id, purpose: 'PROPOSTA' }, orderBy: { version: 'desc' }, select: { id: true, version: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true } });
    if (!versions[0]) throw notFound('Este Card ainda não tem PDF da proposta.');
    return NextResponse.json({ attachment: versions[0], versions }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  const requestedVersion = url.searchParams.get('version');
  const version = requestedVersion === null ? null : Number(requestedVersion);
  if (requestedVersion !== null && (!Number.isSafeInteger(version) || version! < 1)) throw badRequest('Versão do PDF inválida.');
  const selected = await prisma.cardDocumentAttachment.findFirst({ where: { cardId: card.id, purpose: 'PROPOSTA', ...(version === null ? {} : { version }) }, orderBy: { version: 'desc' }, select: { fileName: true, mimeType: true, sizeBytes: true, data: true } });
  if (!selected) throw notFound('Esta versão do PDF da proposta não foi encontrada.');
  return new NextResponse(new Uint8Array(selected.data), { headers: { 'Content-Type': selected.mimeType, 'Content-Length': String(selected.sizeBytes), 'Content-Disposition': contentDisposition(selected.fileName, url.searchParams.get('download') === '1'), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, no-store' } });
});
export const POST = withAuth<Params>(async (request, { params, actor }) => {
  if (params.purpose !== 'PROPOSTA') throw new ApiError(400, 'Finalidade de anexo desconhecida. Só o PDF da proposta (PROPOSTA) usa esta rota; o documento do diagnóstico é anexado à reunião.', { code: 'UNKNOWN_ATTACHMENT_PURPOSE' });
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canAttachCardDocument(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  const gainCurrent = isGainCurrent({ stageType: card.phase.stageType, cancelledAt: card.cancelledAt, eventTypes: card.commercialEvents.map((event) => event.type) });
  if (!canAttachProposal(card.phase.stageType, card.phase.name, gainCurrent)) throw badRequest('O PDF da proposta só pode ser anexado enquanto a RP está aberta ou há um ganho vigente.');
  if (Number(request.headers.get('content-length') ?? 0) > COMMERCIAL_CONFIG.attachments.maxFileBytes + 64 * 1024) throw new ApiError(413, 'Arquivo muito grande. O limite é de 10 MB.', { code: 'FILE_TOO_LARGE' });
  let form: FormData;
  try { form = await request.formData(); } catch { throw badRequest('Envie um formulário multipart com o campo "file".'); }
  const file = form.get('file');
  if (!(file instanceof File)) throw badRequest('Selecione um arquivo PDF.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectAttachmentType(bytes);
  if (!attachmentSizeAllowed(bytes)) throw new ApiError(413, 'Arquivo vazio ou maior que 10 MB.', { code: 'FILE_TOO_LARGE' });
  if (!detected || detected.mimeType !== 'application/pdf') throw new ApiError(415, 'O arquivo precisa ser um PDF válido.', { code: 'UNSUPPORTED_FILE_TYPE' });
  const saved = await prisma.$transaction(async (tx) => {
    // R6.7, R6.12, D-47: numeração e limite vêm da função pura; só `CardDocumentAttachment` entra (o legado nunca é lido).
    const rows = await tx.cardDocumentAttachment.findMany({ where: { cardId: card.id, purpose: 'PROPOSTA' }, select: { version: true } });
    const next = nextAttachmentVersion(rows);
    if (!next.ok) throw new ApiError(422, next.message, { code: next.code });
    const created = await tx.cardDocumentAttachment.create({ data: { cardId: card.id, purpose: 'PROPOSTA', version: next.version, fileName: sanitizePdfFileName(file.name), mimeType: detected.mimeType, sizeBytes: bytes.byteLength, data: Buffer.from(bytes), uploadedById: actor.id } });
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Versão ${created.version} do PDF da proposta anexada: ${created.fileName}.`, metadata: JSON.stringify({ purpose: 'PROPOSTA', version: created.version, fileName: created.fileName, sizeBytes: bytes.byteLength }) } });
    return created;
  });
  return NextResponse.json({ attachment: { id: saved.id, version: saved.version, fileName: saved.fileName, mimeType: saved.mimeType, sizeBytes: saved.sizeBytes, createdAt: saved.createdAt } }, { status: 201 });
});

export const DELETE = withAuth<Params>(async (_request, { params, actor }) => {
  if (params.purpose !== 'PROPOSTA') throw new ApiError(400, 'Finalidade de anexo desconhecida. Só o PDF da proposta (PROPOSTA) usa esta rota; o documento do diagnóstico é anexado à reunião.', { code: 'UNKNOWN_ATTACHMENT_PURPOSE' });
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canAttachCardDocument(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  // R6.7, R6.9: nenhuma versão é excluída; a mensagem varia com o ganho vigente.
  const decision = canDeleteProposalVersion({ stageType: card.phase.stageType, cancelledAt: card.cancelledAt, eventTypes: card.commercialEvents.map((event) => event.type) });
  throw new ApiError(409, decision.message, { code: decision.code });
});
