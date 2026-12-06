import { NextResponse } from 'next/server';
import { withAuth, notFound } from '@/lib/api';
import { contentDisposition } from '@/lib/card-attachment';
import { getExecucaoService, getProposalPdfFile } from '@/lib/execucao/route-deps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PDF ATUAL da proposta do projeto (`?download=1` força download). Exige o mesmo acesso do detalhe
 * (403 caso contrário, 503 se a hierarquia estiver indisponível); não expõe outras versões.
 */
export const GET = withAuth<{ id: string }>(async (request, { params, actor }) => {
  await getExecucaoService().getProjectDetail(actor, params.id);
  const file = await getProposalPdfFile(params.id);
  if (!file) throw notFound('Este projeto não tem PDF de proposta.');
  const download = new URL(request.url).searchParams.get('download') === '1';
  return new NextResponse(new Uint8Array(file.data), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(file.sizeBytes),
      'Content-Disposition': contentDisposition(file.fileName, download),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  });
});
