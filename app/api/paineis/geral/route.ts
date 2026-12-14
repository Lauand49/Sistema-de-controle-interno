import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { forbidden, withAuth, withUnitOrg } from '@/lib/api';
import { allUnitCodes } from '@/lib/org/all-units';
import { canViewPanelGeral, isGlobal, type Person } from '@/lib/permissions';
import { prismaHomeRepository } from '@/lib/home/repository';
import { buildGeralPanel } from '@/lib/paineis/geral';
import { loadProjetoRows } from '@/lib/paineis/projetos-repository';
import { PANEL_HEADERS, parseOr400 } from '@/lib/paineis/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Visão Geral da área de análise. Como `/api/home`, avalia todas as unidades (propostas e reuniões de Negócios
 * dependem de `canViewUnit`), então carrega a hierarquia de todas; falha dessa carga → 503 (falha fechada).
 * O resumo comercial só existe para quem pode abrir a Visão Negócios.
 */
export const GET = withAuth(async (req, { actor: base }) => {
  if (!canViewPanelGeral(base as unknown as Person)) throw forbidden('Sem acesso à visão geral.');
  const now = new Date();
  const { window } = parseOr400('geral', req, now);
  const codes = isGlobal(base) ? [] : await allUnitCodes();
  const actor = (isGlobal(base) ? base : await withUnitOrg(base, codes)) as unknown as Person & typeof base;
  const { rows, open: projects } = await loadProjetoRows(prisma, base as unknown as Person & typeof base, now, { closedVisibility: false });
  const dto = await buildGeralPanel({
    repo: prismaHomeRepository(prisma),
    db: prisma,
    actor,
    allUnitCodes: codes,
    window,
    now,
    projects,
    rows,
  });
  return NextResponse.json(dto, { headers: PANEL_HEADERS });
});
