import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound } from '@/lib/api';
import { canEditUnit, isProjectDirector } from '@/lib/permissions';
import { projectPlanSchema } from '@/lib/commercial/validations';
import { loadCommercialCard, saveProjectPlan, CommercialRepositoryError } from '@/lib/commercial/repository';

type Params = { id: string };

export const GET = withAuth<Params>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const actorOrg = await withUnitOrg(actor, [card.phase.pipe.unit.code], { projectAuthority: true });
  assert(canEditUnit(actorOrg, card.phase.pipe.unit.code) || isProjectDirector(actorOrg), 'Você não pode ver o plano deste Card.');
  const plan = card.projectPlan;
  return NextResponse.json({ plan: plan ? {
    confirmed: plan.confirmed,
    confirmedAt: plan.confirmedAt?.toISOString() ?? null,
    generalDueDate: plan.generalDueDate?.toISOString().slice(0, 10) ?? null,
    units: plan.units.map((unit) => ({ unitCode: unit.unit.code, unitName: unit.unit.name, order: unit.order, plannedSize: unit.plannedSize, dueDate: unit.dueDate?.toISOString().slice(0, 10) ?? null, source: unit.source })),
  } : null });
});

export const PATCH = withAuth<Params>(async (request, { params, actor }) => {
  const input = projectPlanSchema.parse(await request.json());
  const card = await loadCommercialCard(prisma, params.id);
  const actorOrg = await withUnitOrg(actor, [card.phase.pipe.unit.code], { projectAuthority: true });
  assert(isProjectDirector(actorOrg), 'Somente a Diretoria de Projetos pode confirmar o plano.');
  try {
    const saved = await saveProjectPlan({ cardId: card.id, generalDueDate: input.generalDueDate, confirm: input.confirm ?? false, units: input.units, actorId: actor.id, actorName: actor.name });
    return NextResponse.json({ confirmed: saved.projectPlan?.confirmed ?? false, units: saved.projectPlan?.units.length ?? 0 });
  } catch (error) {
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    throw error;
  }
});
