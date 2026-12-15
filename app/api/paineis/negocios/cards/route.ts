import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { forbidden, withAuth, withUnitOrg } from '@/lib/api';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { canViewPanelNegocios, isGlobal, type Person } from '@/lib/permissions';
import { prismaHomeRepository } from '@/lib/home/repository';
import { homeLinks } from '@/lib/home/types';
import { cardsOf } from '@/lib/paineis/negocios-aggregate';
import { loadNegociosRows } from '@/lib/paineis/negocios-repository';
import { PANEL_HEADERS, parseOr400 } from '@/lib/paineis/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Lista de cards do Recorte da Visão Negócios (detalhe de um gráfico). Mesma regra de acesso de `/api/paineis/negocios`
 * (403 antes de ler os parâmetros) e o MESMO filtro dos totais (`cardsOf`). Só id, título, etapa, responsável e link:
 * nenhum valor de campo, descrição, contato ou valor monetário.
 */
export const GET = withAuth(async (req, { actor: base }) => {
  const actor = (isGlobal(base) ? base : await withUnitOrg(base, [COMMERCIAL_CONFIG.salesUnitCode])) as unknown as Person;
  if (!canViewPanelNegocios(actor)) throw forbidden('Sem acesso à visão de Negócios.');
  const { query, window } = parseOr400('negocios', req, new Date());
  if (query.view !== 'negocios') throw new Error('unreachable');
  const events = await prismaHomeRepository(prisma).commercialAggregates();
  const rows = await loadNegociosRows(prisma, events);
  const items = cardsOf(rows, query.filters, window).map(({ phaseId: _phaseId, ...item }) => ({
    ...item,
    href: homeLinks.card(item.id),
  }));
  return NextResponse.json({ view: 'negocios', total: items.length, items }, { headers: PANEL_HEADERS });
});
