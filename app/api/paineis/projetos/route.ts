import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { forbidden, withAuth } from '@/lib/api';
import { loadOpenProjectsForPanels } from '@/lib/execucao/dashboard';
import { canViewPanelProjetos, type Person } from '@/lib/permissions';
import { buildProjetosPanel } from '@/lib/paineis/projetos';
import { PANEL_HEADERS, parseOr400 } from '@/lib/paineis/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Visão Projetos. Indicadores agregados para todo membro ativo; `detail` (etapas atrasadas, pendências do cliente e
 * valor concluído) só para quem vê o detalhe de algum projeto, pela mesma regra de `lib/execucao/dashboard.ts`.
 * A hierarquia dos projetos é lida na hora; falha → 503 para todos (falha fechada).
 */
export const GET = withAuth(async (req, { actor: base }) => {
  const person = base as unknown as Person & typeof base;
  if (!canViewPanelProjetos(person)) throw forbidden('Sem acesso à visão de projetos.');
  const now = new Date();
  const { query, window } = parseOr400('projetos', req, now);
  if (query.view !== 'projetos') throw new Error('unreachable');
  const projects = await loadOpenProjectsForPanels(prisma, person, now);
  const dto = await buildProjetosPanel({ db: prisma, window, filters: query.filters, projects, now });
  return NextResponse.json(dto, { headers: PANEL_HEADERS });
});
