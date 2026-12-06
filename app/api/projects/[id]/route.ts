import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { getExecucaoService } from '@/lib/execucao/route-deps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Resumo + detalhe operacional. Sem acesso ao detalhe: 403 sem nenhum campo dele (R8.5).
 * Hierarquia indisponível: 503 para todos, inclusive Presidência e Vice (D-40).
 */
export const GET = withAuth<{ id: string }>(async (_request, { params, actor }) => {
  const { summary, detail } = await getExecucaoService().getProjectDetail(actor, params.id);
  return NextResponse.json({ summary, detail }, { headers: { 'Cache-Control': 'private, no-store' } });
});
