import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { getExecucaoService } from '@/lib/execucao/route-deps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Lista de resumos de projeto (todo membro ativo). Nenhum campo do detalhe operacional. */
export const GET = withAuth(async (_request, { actor }) => {
  const projects = await getExecucaoService().listProjects(actor);
  return NextResponse.json({ projects }, { headers: { 'Cache-Control': 'private, no-store' } });
});
