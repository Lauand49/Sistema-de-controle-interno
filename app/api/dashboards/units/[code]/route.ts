import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg } from '@/lib/api';
import { allUnitCodes } from '@/lib/org/all-units';
import { isDepartmentCode, isGlobal } from '@/lib/permissions';
import { prismaDashboardRepository } from '@/lib/dashboards/repository';
import { getUnitDashboard } from '@/lib/dashboards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Painel_Departamento / Painel_Setor. Permissões decididas em `lib/dashboards/service.ts`. */
export const GET = withAuth<{ code: string }>(async (req, { params, actor: base }) => {
  // O serviço é puro: o ator é enriquecido aqui, no ponto de entrada. Painel de departamento: só a
  // própria unidade (os resumos de membro exigem escopo ALL sobre o departamento). Painel de setor
  // (ou código desconhecido): os membros vêm de vários departamentos e o escopo de cada um depende
  // do seu departamento, então a carga é de todas as unidades. Presidência/Vice não consultam.
  const code = String(params.code ?? '').toUpperCase();
  const actor = isGlobal(base)
    ? base
    : await withUnitOrg(base, isDepartmentCode(code) ? [code] : await allUnitCodes());
  const periodo = new URL(req.url).searchParams.get('periodo');
  const dto = await getUnitDashboard(
    prismaDashboardRepository(prisma),
    actor,
    params.code,
    periodo,
    new Date()
  );
  return NextResponse.json(dto);
});
