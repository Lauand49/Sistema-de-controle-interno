import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { moveCardSchema } from '@/lib/validations';
import { computeTransition, transitionMessage } from '@/lib/funnel-gate';
import { withAuth, withUnitOrg, assert, badRequest, notFound } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
import { cardFullInclude, upsertCardFieldValues } from '@/lib/cards';

export const PATCH = withAuth<{ id: string }>(async (request, { params, actor }) => {
  const validated = moveCardSchema.parse(await request.json());

  const card = await prisma.card.findUnique({
    where: { id: params.id },
    include: {
      phase: {
        include: {
          fields: { orderBy: { order: 'asc' } },
          pipe: { select: { unit: { select: { code: true } } } },
        },
      },
      values: { include: { field: true } },
    },
  });
  if (!card) throw notFound('Card não encontrado.');
  assert(canEditUnit(await withUnitOrg(actor, [card.phase.pipe.unit.code]), card.phase.pipe.unit.code), 'Você não participa da unidade deste funil.');

  const targetPhase = await prisma.phase.findUnique({
    where: { id: validated.targetPhaseId },
    include: { fields: { orderBy: { order: 'asc' } } },
  });
  if (!targetPhase) throw notFound('Fase destino não encontrada.');
  if (targetPhase.pipeId !== card.phase.pipeId) {
    throw badRequest('A fase destino pertence a outro funil.');
  }

  const sourcePhase = card.phase;

  // Valores atuais do card + valores enviados agora
  const currentValuesMap = new Map<string, string | null | undefined>();
  for (const valObj of card.values) {
    currentValuesMap.set(valObj.fieldId, valObj.value);
  }
  if (validated.fieldValues) {
    for (const [fId, value] of Object.entries(validated.fieldValues)) {
      if (value !== undefined && value !== null) currentValuesMap.set(fId, String(value));
    }
  }

  // Regras de movimentação (lib/funnel-gate.ts): fases de origem e puladas, conclusão (Ganho/Perdido),
  // progresso do Diagnóstico e PDF da proposta. Única rota que muda a fase de um card.
  const pipePhases = await prisma.phase.findMany({
    where: { pipeId: card.phase.pipeId },
    select: {
      id: true,
      name: true,
      order: true,
      isFinal: true,
      fields: { select: { id: true, name: true, label: true, type: true, options: true, required: true }, orderBy: { order: 'asc' } },
    },
  });
  const flowSource = pipePhases.find((p) => p.id === sourcePhase.id)!;
  const flowTarget = pipePhases.find((p) => p.id === targetPhase.id)!;
  const requirements = computeTransition({
    phases: pipePhases,
    source: flowSource,
    target: flowTarget,
    values: currentValuesMap,
    hasAttachment: !!(await prisma.cardAttachment.findUnique({ where: { cardId: card.id }, select: { id: true } })),
  });
  const message = requirements.ready
    ? 'Requisitos atendidos.'
    : transitionMessage(requirements, targetPhase.name);
  const payload = {
    message,
    ready: requirements.ready,
    isConclusion: requirements.isConclusion,
    missingFields: requirements.missingFields,
    transitionRequiredFields: requirements.requiredFields,
    requiredFields: requirements.requiredFields,
    optionalFields: requirements.optionalFields,
    attachment: requirements.attachment,
    sourcePhaseName: sourcePhase.name,
    targetPhaseId: targetPhase.id,
    targetPhaseName: targetPhase.name,
    currentPhaseId: card.phaseId,
    diagnosticProgress: requirements.diagnostic.applies
      ? {
          phaseId: requirements.diagnostic.phase!.id,
          phaseName: requirements.diagnostic.phase!.name,
          satisfied: requirements.diagnostic.satisfied,
          reason: requirements.diagnostic.reason,
          fields: requirements.diagnostic.progressFields,
        }
      : null,
  };
  // Simulação: devolve o que a movimentação exige agora, sem gravar nada (alimenta a janela de conclusão).
  if (validated.dryRun) return NextResponse.json({ dryRun: true, ...payload });
  if (!requirements.ready) {
    return NextResponse.json({ error: 'PHASE_GATE_VALIDATION_FAILED', ...payload }, { status: 422 });
  }

  await upsertCardFieldValues(card.id, card.phase.pipeId, validated.fieldValues);

  const isPhaseChanged = card.phaseId !== validated.targetPhaseId;

  await prisma.card.update({
    where: { id: params.id },
    data: {
      phaseId: validated.targetPhaseId,
      order: validated.newOrder !== undefined ? validated.newOrder : card.order,
    },
  });

  if (isPhaseChanged) {
    await prisma.cardActivity.create({
      data: {
        cardId: card.id,
        userId: actor.id,
        type: 'PHASE_CHANGE',
        description: `Card movido de "${sourcePhase.name}" para "${targetPhase.name}".`,
        metadata: JSON.stringify({
          fromPhaseId: card.phaseId,
          fromPhaseName: sourcePhase.name,
          toPhaseId: targetPhase.id,
          toPhaseName: targetPhase.name,
        }),
      },
    });
  }

  const full = await prisma.card.findUnique({ where: { id: card.id }, include: cardFullInclude });
  return NextResponse.json(full);
});
