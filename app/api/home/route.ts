import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, badRequest } from '@/lib/api';
import { allUnitCodes } from '@/lib/org/all-units';
import { parsePeriodo } from '@/lib/dashboards/period';
import { loadVisibleOpenProjects } from '@/lib/execucao/dashboard';
import { isGlobal, type Person } from '@/lib/permissions';
import { prismaHomeRepository } from '@/lib/home/repository';
import { getHome } from '@/lib/home/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Home da pessoa da sessão. A hierarquia é carregada para TODAS as unidades, porque a Home avalia todas
 * (Cards visíveis, solicitações, painel de vendas); Presidência/Vice veem tudo e não consultam. Falha dessa
 * carga → 503 (falha fechada). A hierarquia dos projetos é lida à parte; se falhar, só a seção de projetos
 * fica indisponível.
 */
export const GET = withAuth(async (req, { actor: base }) => {
  const periodo = parsePeriodo(new URL(req.url).searchParams.get('periodo'));
  if (periodo === null) throw badRequest('Período inválido. Use 7d, 30d, 90d ou tudo.');
  const codes = isGlobal(base) ? [] : await allUnitCodes();
  const actor = isGlobal(base) ? base : await withUnitOrg(base, codes);
  const person = actor as unknown as Person & typeof base;
  const dto = await getHome({
    repo: prismaHomeRepository(prisma),
    actor: person,
    allUnitCodes: codes,
    periodo,
    now: new Date(),
    loadProjects: (now) => loadVisibleOpenProjects(prisma, base as unknown as Person & typeof base, now),
  });
  return NextResponse.json(dto, { headers: { 'Cache-Control': 'private, no-store' } });
});
