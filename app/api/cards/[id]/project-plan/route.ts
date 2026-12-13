import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound } from '@/lib/api';
import { canConfirmProjectPlan, canViewProjectPlan } from '@/lib/permissions';
import { projectPlanSchema } from '@/lib/commercial/validations';
import { loadCommercialCard, saveProjectPlan, CommercialRepositoryError } from '@/lib/commercial/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

export const GET = withAuth<Params>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const actorOrg = await withUnitOrg(actor, [card.phase.pipe.unit.code], { projectAuthority: true });
  assert(canViewProjectPlan(actorOrg, card.phase.pipe.unit.code), 'Você não pode ver o plano deste Card.');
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
  assert(canConfirmProjectPlan(actorOrg), 'Somente a Diretoria de Projetos pode confirmar o plano.');
  try {
    const saved = await saveProjectPlan({ cardId: card.id, generalDueDate: input.generalDueDate, confirm: input.confirm ?? false, units: input.units, suggestionRef: input.suggestionRef, actorId: actor.id, actorName: actor.name });
    // D-72: `downgraded` só aparece quando algum rótulo `IA_SUGERIDO` não teve comprovação e foi gravado como `MANUAL`.
    const downgraded = saved.downgraded ?? [];
    return NextResponse.json({ confirmed: saved.projectPlan?.confirmed ?? false, units: saved.projectPlan?.units.length ?? 0, ...(downgraded.length > 0 ? { downgraded } : {}) });
  } catch (error) {
    // Prazo geral ausente na confirmação: a repetição das regras do esquema no repositório vira o mesmo contrato (400 INVALID_PROJECT_PLAN).
    if (error instanceof CommercialRepositoryError && error.code === 'PLAN_INCOMPLETE') return NextResponse.json({ error: error.message, code: 'INVALID_PROJECT_PLAN' }, { status: 400 });
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    throw error;
  }
});
