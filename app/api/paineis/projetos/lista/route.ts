import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { badRequest, forbidden, withAuth } from '@/lib/api';
import { isValidDayKey, saoPauloDayKey } from '@/lib/dashboards/period';
import { homeLinks } from '@/lib/home/types';
import { canViewPanelProjetos, type Person } from '@/lib/permissions';
import { ALVO_VALUES, listOf, type Alvo } from '@/lib/paineis/projetos-aggregate';
import { loadProjetoRows } from '@/lib/paineis/projetos-repository';
import { PANEL_HEADERS, parseOr400 } from '@/lib/paineis/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Lista do Recorte da Visão Projetos. `alvo` escolhe o gráfico de origem (`etapas`, `prazo`, `status` ou `entregas`);
 * `bucket` (AAAA-MM-DD) restringe `entregas` a um bucket da série. Os itens são só de projetos com `canViewProjectDetail`;
 * `total` e `hiddenCount` contam o recorte inteiro, para a contagem agregada bater com o gráfico. Hierarquia
 * indisponível: 503 para todos (falha fechada).
 */
export const GET = withAuth(async (req, { actor: base }) => {
  const person = base as unknown as Person & typeof base;
  if (!canViewPanelProjetos(person)) throw forbidden('Sem acesso à visão de projetos.');
  const now = new Date();
  const { query, window } = parseOr400('projetos', req, now);
  if (query.view !== 'projetos') throw new Error('unreachable');
  const sp = new URL(req.url).searchParams;
  const alvo = sp.get('alvo');
  if (!alvo || !(ALVO_VALUES as readonly string[]).includes(alvo)) {
    throw badRequest(`Alvo inválido. Use ${ALVO_VALUES.join(', ')}.`);
  }
  const bucket = sp.get('bucket') || undefined;
  if (bucket !== undefined && (!isValidDayKey(bucket) || alvo !== 'entregas')) {
    throw badRequest('Bucket inválido. Use AAAA-MM-DD e só com alvo=entregas.');
  }
  const { rows } = await loadProjetoRows(prisma, person, now, { closedVisibility: true });
  const list = listOf(rows, query.filters, alvo as Alvo, window, saoPauloDayKey(now), bucket);
  return NextResponse.json(
    {
      view: 'projetos',
      alvo,
      total: list.total,
      hiddenCount: list.hiddenCount,
      items: list.items.map((item) => ({ ...item, href: homeLinks.project(item.projectId) })),
    },
    { headers: PANEL_HEADERS },
  );
});
