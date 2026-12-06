import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound, badRequest, ApiError } from '@/lib/api';
import { canEditUnit, canViewUnit } from '@/lib/permissions';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { canAttachProposal, contentDisposition, detectAttachmentType, attachmentSizeAllowed, sanitizePdfFileName } from '@/lib/card-attachment';
import { loadCommercialCard } from '@/lib/commercial/repository';

type Params = { id: string; purpose: string };

export const GET = withAuth<Params>(async (request, { params, actor }) => {
  if (params.purpose !== 'PROPOSTA') throw notFound('Finalidade de anexo desconhecida.');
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
  if (params.purpose !== 'PROPOSTA') throw notFound('Finalidade de anexo desconhecida.');
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canEditUnit(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  const gainCurrent = card.phase.stageType === 'GANHO' && !card.cancelledAt && card.commercialEvents.some((event) => event.type === 'CLOSED_WON');
  if (!canAttachProposal(card.phase.stageType, card.phase.name, gainCurrent)) throw badRequest('O PDF da proposta só pode ser anexado enquanto a RP está aberta ou há um ganho vigente.');
  if (Number(request.headers.get('content-length') ?? 0) > COMMERCIAL_CONFIG.attachments.maxFileBytes + 64 * 1024) throw new ApiError(413, 'Arquivo muito grande. O limite é de 10 MB.');
  let form: FormData;
  try { form = await request.formData(); } catch { throw badRequest('Envie um formulário multipart com o campo "file".'); }
  const file = form.get('file');
  if (!(file instanceof File)) throw badRequest('Selecione um arquivo PDF.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectAttachmentType(bytes);
  if (!attachmentSizeAllowed(bytes)) throw new ApiError(413, 'Arquivo vazio ou maior que 10 MB.');
  if (!detected || detected.mimeType !== 'application/pdf') throw new ApiError(415, 'O arquivo precisa ser um PDF válido.');
  const saved = await prisma.$transaction(async (tx) => {
    const [count, latest] = await Promise.all([
      tx.cardDocumentAttachment.count({ where: { cardId: card.id, purpose: 'PROPOSTA' } }),
      tx.cardDocumentAttachment.findFirst({ where: { cardId: card.id, purpose: 'PROPOSTA' }, orderBy: { version: 'desc' }, select: { version: true } }),
    ]);
    if (count >= COMMERCIAL_CONFIG.attachments.maxProposalVersions) throw new ApiError(409, 'O Card já atingiu o limite de 20 versões do PDF da proposta.');
    const created = await tx.cardDocumentAttachment.create({ data: { cardId: card.id, purpose: 'PROPOSTA', version: (latest?.version ?? 0) + 1, fileName: sanitizePdfFileName(file.name), mimeType: detected.mimeType, sizeBytes: bytes.byteLength, data: Buffer.from(bytes), uploadedById: actor.id } });
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Versão ${created.version} do PDF da proposta anexada: ${created.fileName}.`, metadata: JSON.stringify({ purpose: 'PROPOSTA', version: created.version, fileName: created.fileName, sizeBytes: bytes.byteLength }) } });
    return created;
  });
  return NextResponse.json({ attachment: { id: saved.id, version: saved.version, fileName: saved.fileName, mimeType: saved.mimeType, sizeBytes: saved.sizeBytes, createdAt: saved.createdAt } }, { status: 201 });
});

export const DELETE = withAuth<Params>(async (_request, { params, actor }) => {
  if (params.purpose !== 'PROPOSTA') throw notFound('Finalidade de anexo desconhecida.');
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canEditUnit(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  throw new ApiError(409, 'Versões da proposta são preservadas no histórico. Anexe uma nova versão para corrigir o PDF.');
});
