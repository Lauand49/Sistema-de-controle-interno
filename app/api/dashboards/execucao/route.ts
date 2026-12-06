import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, badRequest } from '@/lib/api';
import { parsePeriodo } from '@/lib/dashboards/period';
import { getExecutionDashboard } from '@/lib/execucao/dashboard';
import type { Person } from '@/lib/permissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Painel_de_Execucao (R10). Todo Membro_Ativo vê contagens e valor de projetos concluídos; o detalhe só vem
 * para quem passa em `canViewProjectDetail`. A hierarquia é lida na hora (sem cache); falha → 503.
 */
export const GET = withAuth(async (req, { actor }) => {
  const periodo = parsePeriodo(new URL(req.url).searchParams.get('periodo'));
  if (periodo === null) throw badRequest('Período inválido. Use 7d, 30d, 90d ou tudo.');
  const dto = await getExecutionDashboard(prisma, actor as unknown as Person & typeof actor, periodo);
  return NextResponse.json(dto, { headers: { 'Cache-Control': 'private, no-store' } });
});
