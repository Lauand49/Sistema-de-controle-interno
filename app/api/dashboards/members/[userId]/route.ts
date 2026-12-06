import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg } from '@/lib/api';
import { findUserDTO } from '@/lib/users';
import { isGlobal } from '@/lib/permissions';
import { prismaDashboardRepository } from '@/lib/dashboards/repository';
import { getMemberDashboard } from '@/lib/dashboards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Painel_Membro. Permissões decididas em `lib/dashboards/service.ts`. */
export const GET = withAuth<{ userId: string }>(async (req, { params, actor: base }) => {
  // O serviço é puro: o ator é enriquecido aqui, no ponto de entrada, só com as unidades do alvo
  // (departamento e setores), que definem o escopo de progresso. Alvo inexistente segue para o
  // serviço (404). Presidência/Vice não consultam a hierarquia.
  let actor = base;
  if (!isGlobal(base)) {
    const target = await findUserDTO(params.userId);
    if (target) {
      actor = await withUnitOrg(base, [
        ...(target.departmentCode ? [target.departmentCode] : []),
        ...target.sectors.map((s) => s.code),
      ]);
    }
  }
  const periodo = new URL(req.url).searchParams.get('periodo');
  const dto = await getMemberDashboard(
    prismaDashboardRepository(prisma),
    actor,
    params.userId,
    periodo,
    new Date()
  );
  return NextResponse.json(dto);
});
