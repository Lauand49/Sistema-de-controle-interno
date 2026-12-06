import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, badRequest, notFound, ApiError } from '@/lib/api';
import { canEditUnit, canViewUnit } from '@/lib/permissions';
import {
  MAX_ATTACHMENT_BYTES,
  contentDisposition,
  isProposalPhaseName,
  looksLikePdf,
  sanitizePdfFileName,
} from '@/lib/card-attachment';

export const dynamic = 'force-dynamic';

type Params = { id: string };

/** Unidade e fase do card (a permissão vem sempre do card carregado, nunca do cliente). */
async function loadCard(id: string) {
  const card = await prisma.card.findUnique({
    where: { id },
    select: { id: true, title: true, phase: { select: { name: true, pipe: { select: { unit: { select: { code: true } } } } } } },
  });
  if (!card) throw notFound('Card não encontrado.');
  return { card, unitCode: card.phase.pipe.unit.code, phaseName: card.phase.name };
}

const metaSelect = {
  id: true,
  fileName: true,
  sizeBytes: true,
  createdAt: true,
  uploadedBy: { select: { id: true, name: true } },
} as const;

/**
 * GET: baixa/abre o PDF (`?download=1` força download). `?meta=1` devolve só os metadados em JSON.
 * Quem pode ver a unidade do card pode ler o anexo.
 */
export const GET = withAuth<Params>(async (request, { params, actor }) => {
  const { unitCode } = await loadCard(params.id);
  assert(canViewUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não tem acesso a este card.');
  const url = new URL(request.url);

  if (url.searchParams.get('meta') === '1') {
    const attachment = await prisma.cardAttachment.findUnique({ where: { cardId: params.id }, select: metaSelect });
    return NextResponse.json({ attachment }, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  const file = await prisma.cardAttachment.findUnique({
    where: { cardId: params.id },
    select: { fileName: true, data: true, sizeBytes: true },
  });
  if (!file) throw notFound('Este card não tem anexo.');
  return new NextResponse(new Uint8Array(file.data), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(file.sizeBytes),
      'Content-Disposition': contentDisposition(file.fileName, url.searchParams.get('download') === '1'),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  });
});

/** POST (multipart, campo `file`): anexa ou SUBSTITUI o PDF da proposta. Só com o card na fase Proposta. */
export const POST = withAuth<Params>(async (request, { params, actor }) => {
  const { unitCode, phaseName } = await loadCard(params.id);
  assert(canEditUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não participa da unidade deste funil.');
  if (!isProposalPhaseName(phaseName)) {
    throw badRequest('O PDF da proposta só pode ser anexado enquanto o card está na fase Proposta.');
  }

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_ATTACHMENT_BYTES + 64 * 1024) {
    throw new ApiError(413, 'Arquivo muito grande. O limite é de 10 MB.');
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest('Envie o arquivo em um formulário multipart com o campo "file".');
  }
  const file = form.get('file');
  if (!(file instanceof File)) throw badRequest('Selecione um arquivo PDF.');
  if (file.size === 0) throw badRequest('O arquivo está vazio.');
  if (file.size > MAX_ATTACHMENT_BYTES) throw new ApiError(413, 'Arquivo muito grande. O limite é de 10 MB.');

  const bytes = Buffer.from(await file.arrayBuffer());
  // O tipo declarado pelo navegador e a extensão não bastam: confere o conteúdo real.
  if (!looksLikePdf(bytes)) throw new ApiError(415, 'O arquivo não é um PDF válido.');

  const fileName = sanitizePdfFileName(file.name);
  const saved = await prisma.cardAttachment.upsert({
    where: { cardId: params.id },
    create: {
      cardId: params.id,
      kind: 'PROPOSTA',
      fileName,
      mimeType: 'application/pdf',
      sizeBytes: bytes.byteLength,
      data: bytes,
      uploadedById: actor.id,
    },
    update: { fileName, mimeType: 'application/pdf', sizeBytes: bytes.byteLength, data: bytes, uploadedById: actor.id },
    select: metaSelect,
  });
  await prisma.cardActivity.create({
    data: {
      cardId: params.id,
      userId: actor.id,
      type: 'COMMENT',
      description: `PDF da proposta anexado: ${fileName}.`,
      metadata: JSON.stringify({ attachmentId: saved.id, fileName, sizeBytes: bytes.byteLength }),
    },
  });
  return NextResponse.json({ attachment: saved }, { status: 201 });
});

/** DELETE: remove o anexo (quem edita a unidade do card). */
export const DELETE = withAuth<Params>(async (_req, { params, actor }) => {
  const { unitCode } = await loadCard(params.id);
  assert(canEditUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não participa da unidade deste funil.');
  const existing = await prisma.cardAttachment.findUnique({ where: { cardId: params.id }, select: { fileName: true } });
  if (!existing) throw notFound('Este card não tem anexo.');
  await prisma.cardAttachment.delete({ where: { cardId: params.id } });
  await prisma.cardActivity.create({
    data: {
      cardId: params.id,
      userId: actor.id,
      type: 'COMMENT',
      description: `PDF da proposta removido: ${existing.fileName}.`,
    },
  });
  return NextResponse.json({ success: true });
});
