import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { moveCardSchema } from '@/lib/commercial/validations';
import { computeTransition, transitionMessage } from '@/lib/funnel-gate';
import { withAuth, withUnitOrg, assert, notFound, badRequest } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
import { moveCommercialCard, CommercialRepositoryError } from '@/lib/commercial/repository';
import { cardFullInclude, upsertCardFieldValues } from '@/lib/cards';

type Params = { id: string };

export const PATCH = withAuth<Params>(async (request, { params, actor }) => {
  const input = moveCardSchema.parse(await request.json());
  const card = await prisma.card.findUnique({
    where: { id: params.id },
    include: {
      phase: { include: { fields: { orderBy: { order: 'asc' } }, pipe: { select: { unit: { select: { code: true } } } } } },
      values: { include: { field: true } },
      meetings: { where: { hiddenAt: null }, include: { document: { select: { id: true } } } },
      documentAttachments: { where: { purpose: 'PROPOSTA' }, select: { id: true, version: true }, orderBy: { version: 'desc' }, take: 1 },
      projectPlan: { select: { confirmed: true } },
      commercialEvents: { where: { type: 'CLOSED_WON' }, select: { id: true }, take: 1 },
      projects: { where: { status: { not: 'CANCELADO' } }, orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
    },
  });
  if (!card) throw notFound('Card não encontrado.');
  // A compatibilidade dos funis ainda não classificados preserva o gate antigo.
  // PDF legado de teste nunca satisfaz o gate explícito do fluxo comercial.
  const legacyAttachment = !card.phase.stageType || card.phase.stageType === 'NAO_CLASSIFICADA'
    ? await prisma.cardAttachment.findUnique({ where: { cardId: card.id }, select: { id: true } })
    : null;
  const unitCode = card.phase.pipe.unit.code;
  assert(canEditUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não participa da unidade deste funil.');

  const target = await prisma.phase.findUnique({ where: { id: input.targetPhaseId }, select: { id: true, name: true, order: true, isFinal: true, stageType: true, pipeId: true } });
  if (!target) throw notFound('Etapa destino não encontrada.');
  if (target.pipeId !== card.phase.pipeId) throw badRequest('A etapa destino pertence a outro funil.');
  const phases = await prisma.phase.findMany({
    where: { pipeId: card.phase.pipeId },
    select: { id: true, name: true, order: true, isFinal: true, stageType: true, fields: { select: { id: true, name: true, label: true, type: true, options: true, required: true }, orderBy: { order: 'asc' } } },
  });
  const values = new Map<string, string | null | undefined>();
  for (const item of card.values) values.set(item.fieldId, item.value);
  for (const [fieldId, value] of Object.entries(input.fieldValues ?? {})) if (value !== undefined && value !== null) values.set(fieldId, String(value));
  const currentEvents = await prisma.commercialEvent.findMany({ where: { cardId: card.id }, orderBy: { occurredAt: 'asc' }, select: { type: true, occurredAt: true, valueAfter: true } });
  const requirements = computeTransition({
    phases,
    source: phases.find((phase) => phase.id === card.phaseId)!,
    target: phases.find((phase) => phase.id === target.id)!,
    values,
    hasAttachment: !!legacyAttachment,
    originalProposalValue: input.originalProposalValue,
    facts: {
      fieldValues: Object.fromEntries(values),
      hasProposalPdf: card.documentAttachments.length > 0,
      confirmedPlan: card.projectPlan?.confirmed ?? false,
      originalProposalValue: card.originalProposalValue?.toFixed(2) ?? null,
      finalNegotiatedValue: card.finalNegotiatedValue?.toFixed(2) ?? null,
      createdDirectlyInRp: card.createdDirectlyInRp,
      meetings: card.meetings.map((meeting) => ({ type: meeting.type as 'RD' | 'RP', scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null, hasDocument: !!meeting.document })),
      gainCurrent: currentEvents.some((event) => event.type === 'CLOSED_WON'),
      legacyWon: card.phase.stageType === 'GANHO' && !card.commercialEvents.length,
    },
  });
  const payload = {
    message: requirements.ready ? 'Requisitos atendidos.' : transitionMessage(requirements, target.name),
    ready: requirements.ready,
    isConclusion: requirements.isConclusion,
    missingFields: requirements.missingFields,
    transitionRequiredFields: requirements.requiredFields,
    requiredFields: requirements.requiredFields,
    optionalFields: requirements.optionalFields,
    attachment: requirements.attachment,
    sourcePhaseName: card.phase.name,
    targetPhaseId: target.id,
    targetPhaseName: target.name,
    currentPhaseId: card.phaseId,
    diagnosticProgress: requirements.diagnostic.applies ? {
      phaseId: requirements.diagnostic.phase?.id,
      phaseName: requirements.diagnostic.phase?.name,
      satisfied: requirements.diagnostic.satisfied,
      reason: requirements.diagnostic.reason,
      fields: requirements.diagnostic.progressFields,
    } : null,
  };
  if (input.dryRun) return NextResponse.json({ dryRun: true, ...payload });
  if (!requirements.ready) return NextResponse.json({ error: 'PHASE_GATE_VALIDATION_FAILED', ...payload }, { status: 422 });

  // Funis ainda não classificados preservam exatamente o fluxo legado até alguém classificar as etapas.
  if (!card.phase.stageType || card.phase.stageType === 'NAO_CLASSIFICADA' || !target.stageType || target.stageType === 'NAO_CLASSIFICADA') {
    await upsertCardFieldValues(card.id, card.phase.pipeId, input.fieldValues);
    await prisma.card.update({ where: { id: card.id }, data: { phaseId: target.id, order: input.newOrder ?? card.order } });
    if (card.phaseId !== target.id) await prisma.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'PHASE_CHANGE', description: `Card movido de "${card.phase.name}" para "${target.name}".` } });
    const legacyUpdated = await prisma.card.findUnique({ where: { id: card.id }, include: cardFullInclude });
    return NextResponse.json(legacyUpdated);
  }

  try {
    await moveCommercialCard({ cardId: card.id, targetPhaseId: target.id, fieldValues: input.fieldValues, originalProposalValue: input.originalProposalValue, finalNegotiatedValue: input.finalNegotiatedValue, lossReason: input.lossReason, justification: input.justification, actor, now: new Date() });
  } catch (error) {
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    throw error;
  }
  const updated = await prisma.card.findUnique({ where: { id: card.id }, include: cardFullInclude });
  return NextResponse.json(updated);
});
