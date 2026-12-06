import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/api';
import { withAllUnitsOrg } from '@/lib/org/all-units';
import { prismaDashboardRepository } from '@/lib/dashboards/repository';
import { getHub } from '@/lib/dashboards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Tela_Hub: painéis de Unidade e de Membro que o ator pode abrir. */
export const GET = withAuth(async (_req, { actor: base }) => {
  // O hub avalia painel de toda unidade e o escopo de toda pessoa (carga ampla, por ação). O serviço
  // é puro: o ator enriquecido aqui, no ponto de entrada. Presidência/Vice não consultam a hierarquia.
  const actor = await withAllUnitsOrg(base);
  const dto = await getHub(prismaDashboardRepository(prisma), actor);
  return NextResponse.json(dto);
});
