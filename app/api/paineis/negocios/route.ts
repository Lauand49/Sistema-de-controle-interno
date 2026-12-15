import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { forbidden, withAuth, withUnitOrg } from '@/lib/api';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { canViewPanelNegocios, isGlobal, type Person } from '@/lib/permissions';
import { prismaHomeRepository } from '@/lib/home/repository';
import { buildNegociosPanel } from '@/lib/paineis/negocios';
import { loadNegociosRows } from '@/lib/paineis/negocios-repository';
import { PANEL_HEADERS, parseOr400 } from '@/lib/paineis/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Visão Negócios: 403 (sem dados) para quem não passa em `canViewPanelNegocios`. A permissão é decidida ANTES de
 * interpretar os parâmetros, para que uma consulta mal formada não revele nada a quem não tem acesso.
 * Indicadores, gráficos e lista usam o agregador único (`lib/paineis/negocios-aggregate.ts`) e respeitam os filtros;
 * sem filtros, os totais são as métricas comerciais oficiais (as mesmas do painel de Negócios e da Home).
 */
export const GET = withAuth(async (req, { actor: base }) => {
  const actor = (isGlobal(base) ? base : await withUnitOrg(base, [COMMERCIAL_CONFIG.salesUnitCode])) as unknown as Person;
  if (!canViewPanelNegocios(actor)) throw forbidden('Sem acesso à visão de Negócios.');
  const now = new Date();
  const { query, window } = parseOr400('negocios', req, now);
  if (query.view !== 'negocios') throw new Error('unreachable');
  const events = await prismaHomeRepository(prisma).commercialAggregates();
  const rows = await loadNegociosRows(prisma, events);
  const dto = buildNegociosPanel({ rows, filters: query.filters, window });
  return NextResponse.json(dto, { headers: PANEL_HEADERS });
});
