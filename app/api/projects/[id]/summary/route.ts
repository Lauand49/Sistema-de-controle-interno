import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { getExecucaoService } from '@/lib/execucao/route-deps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Resumo de um projeto (todo membro ativo). 404 se não existe. */
export const GET = withAuth<{ id: string }>(async (_request, { params, actor }) => {
  const summary = await getExecucaoService().getProjectSummary(actor, params.id);
  return NextResponse.json({ summary }, { headers: { 'Cache-Control': 'private, no-store' } });
});
