import 'server-only';

import { Prisma } from '@prisma/client';
import type { PlanReader } from '@/lib/execucao/ports';
import { prisma } from '@/lib/prisma';
import { createProjectFromCardPlan, cancelProjectByCommercialReversal } from '@/lib/execucao/repository';
import { buildCommercialEngineActor } from '@/lib/commercial/engine-actor';
import { decideCommercialMove, decideCommercialReversal, decideValueAdjustment, type CommercialSnapshot } from '@/lib/commercial/engine';
import { localMeetingDateTimeToInstant } from '@/lib/commercial/meetings';
import { isPositiveMoney, normalizeMoneyInput } from '@/lib/commercial/money';
import type { StageType } from '@/lib/stage-type';
import { computeTransition, transitionMessage } from '@/lib/funnel-gate';

export type CommercialTx = Prisma.TransactionClient;

export class CommercialRepositoryError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 422) {
    super(message);
    this.name = 'CommercialRepositoryError';
  }
}

const snapshotInclude = {
  phase: { include: { fields: { orderBy: { order: 'asc' as const } }, pipe: { include: { unit: true } } } },
  values: { include: { field: true } },
  meetings: { include: { document: { select: { id: true } } } },
  documentAttachments: { where: { purpose: 'PROPOSTA' }, select: { id: true, version: true, fileName: true, createdAt: true } },
  commercialEvents: { orderBy: { occurredAt: 'asc' as const } },
  projectPlan: { include: { units: { include: { unit: true }, orderBy: { order: 'asc' as const } } } },
  projects: { where: { status: { not: 'CANCELADO' as const } }, orderBy: { createdAt: 'desc' as const }, take: 1 },
} satisfies Prisma.CardInclude;

export type CommercialCardRow = Prisma.CardGetPayload<{ include: typeof snapshotInclude }>;

export async function loadCommercialCard(db: Pick<typeof prisma, 'card'> | CommercialTx, cardId: string): Promise<CommercialCardRow> {
  const card = await db.card.findUnique({ where: { id: cardId }, include: snapshotInclude });
  if (!card) throw new CommercialRepositoryError('CARD_NOT_FOUND', 'Card não encontrado.', 404);
  return card;
}

function toSnapshot(card: CommercialCardRow): CommercialSnapshot {
  const project = card.projects[0];
  return {
    cardId: card.id,
    phaseId: card.phaseId,
    phaseOrder: card.phase.order,
    stageType: card.phase.stageType as StageType,
    createdDirectlyInRp: card.createdDirectlyInRp,
    originalProposalValue: card.originalProposalValue?.toFixed(2) ?? null,
    finalNegotiatedValue: card.finalNegotiatedValue?.toFixed(2) ?? null,
    cancelledAt: card.cancelledAt,
    planConfirmed: card.projectPlan?.confirmed ?? false,
    projectStatus: project?.status ?? null,
    events: card.commercialEvents.map((item) => ({
      type: item.type as CommercialSnapshot['events'][number]['type'],
      occurredAt: item.occurredAt,
      valueAfter: item.valueAfter?.toFixed(2) ?? null,
    })),
  };
}

function decimal(value: string | null): Prisma.Decimal | null {
  return value === null ? null : new Prisma.Decimal(value);
}

export async function moveCommercialCard(input: {
  cardId: string;
  targetPhaseId: string;
  fieldValues?: Record<string, unknown>;
  originalProposalValue?: string | null;
  finalNegotiatedValue?: string | null;
  justification?: string | null;
  lossReason?: string | null;
  actor: { id: string; name: string };
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const card = await loadCommercialCard(tx, input.cardId);
    const target = await tx.phase.findUnique({ where: { id: input.targetPhaseId }, include: { fields: { orderBy: { order: 'asc' } } } });
    if (!target || target.pipeId !== card.phase.pipeId) throw new CommercialRepositoryError('TARGET_PHASE_INVALID', 'A etapa destino não pertence ao funil deste Card.', 400);
    const phases = await tx.phase.findMany({ where: { pipeId: card.phase.pipeId }, select: { id: true, name: true, order: true, isFinal: true, stageType: true, fields: { select: { id: true, name: true, label: true, type: true, options: true, required: true }, orderBy: { order: 'asc' } } } });
    const currentValues = new Map<string, string | null | undefined>();
    for (const item of card.values) currentValues.set(item.fieldId, item.value);
    for (const [fieldId, value] of Object.entries(input.fieldValues ?? {})) if (value !== undefined && value !== null) currentValues.set(fieldId, String(value));
    const configuredMoneyValue = (fieldName: string): string | null => {
      const field = phases.flatMap((phase) => phase.fields).find((candidate) => candidate.name === fieldName);
      const raw = field ? currentValues.get(field.id) : null;
      const normalized = typeof raw === 'string' ? normalizeMoneyInput(raw) : null;
      return normalized && isPositiveMoney(normalized) ? normalized : null;
    };
    const originalProposalValue = input.originalProposalValue ?? configuredMoneyValue('proposal_value');
    const finalNegotiatedValue = input.finalNegotiatedValue ?? configuredMoneyValue('final_value');
    const requirements = computeTransition({
      phases,
      source: phases.find((phase) => phase.id === card.phaseId)!,
      target: phases.find((phase) => phase.id === target.id)!,
      values: currentValues,
      hasAttachment: false,
      originalProposalValue,
      facts: {
        fieldValues: Object.fromEntries(currentValues),
        hasProposalPdf: card.documentAttachments.length > 0,
        confirmedPlan: card.projectPlan?.confirmed ?? false,
        originalProposalValue: card.originalProposalValue?.toFixed(2) ?? null,
        finalNegotiatedValue: finalNegotiatedValue ?? card.finalNegotiatedValue?.toFixed(2) ?? null,
        createdDirectlyInRp: card.createdDirectlyInRp,
        meetings: card.meetings.filter((meeting) => !meeting.hiddenAt).map((meeting) => ({ type: meeting.type as 'RD' | 'RP', scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null, hasDocument: !!meeting.document })),
        gainCurrent: card.commercialEvents.some((event) => event.type === 'CLOSED_WON'),
        legacyWon: card.phase.stageType === 'GANHO' && !card.commercialEvents.some((event) => event.type === 'CLOSED_WON'),
      },
    });
    if (!requirements.ready) throw new CommercialRepositoryError('PHASE_GATE_VALIDATION_FAILED', transitionMessage(requirements, target.name), 422);
    const engine = decideCommercialMove({
      snapshot: toSnapshot(card),
      target: { id: target.id, order: target.order, stageType: target.stageType as StageType, isFinal: target.isFinal },
      actor: input.actor,
      now,
      originalProposalValue,
      finalNegotiatedValue,
      justification: input.justification,
      lossReason: input.lossReason,
    });
    if (!engine.ok) throw new CommercialRepositoryError(engine.code, engine.message, engine.code === 'LEGACY_WON_CARD' ? 409 : 422);
    if (!engine.value.changed) return { changed: false, card };

    if (input.fieldValues) {
      const entries = Object.entries(input.fieldValues).filter(([, value]) => value !== undefined && value !== null);
      const fields = await tx.field.findMany({ where: { id: { in: entries.map(([id]) => id) }, phase: { pipeId: card.phase.pipeId } }, select: { id: true } });
      if (fields.length !== entries.length) throw new CommercialRepositoryError('FIELD_INVALID', 'Um ou mais campos não pertencem a este funil.', 400);
      for (const [fieldId, value] of entries) {
        await tx.cardFieldValue.upsert({ where: { cardId_fieldId: { cardId: card.id, fieldId } }, create: { cardId: card.id, fieldId, value: String(value) }, update: { value: String(value) } });
      }
    }

    const updated = await tx.card.updateMany({ where: { id: card.id, phaseId: card.phaseId, updatedAt: card.updatedAt }, data: {
      phaseId: target.id,
      ...(engine.value.nextOriginalProposalValue !== card.originalProposalValue?.toFixed(2) ? { originalProposalValue: decimal(engine.value.nextOriginalProposalValue) } : {}),
      ...(engine.value.nextFinalNegotiatedValue !== card.finalNegotiatedValue?.toFixed(2) ? { finalNegotiatedValue: decimal(engine.value.nextFinalNegotiatedValue) } : {}),
    } });
    if (updated.count !== 1) throw new CommercialRepositoryError('CONCURRENT_MODIFICATION', 'O Card foi alterado por outra pessoa. Atualize e tente novamente.', 409);

    for (const draft of engine.value.events) {
      await tx.commercialEvent.create({ data: {
        cardId: card.id, type: draft.type, actorId: draft.actorId, actorNameSnapshot: draft.actorNameSnapshot,
        occurredAt: draft.occurredAt, fromPhaseId: draft.fromPhaseId, toPhaseId: draft.toPhaseId,
        valueBefore: decimal(draft.valueBefore), valueAfter: decimal(draft.valueAfter), justification: draft.justification,
      } });
    }
    if (card.phaseId !== target.id) {
      await tx.cardActivity.create({ data: { cardId: card.id, userId: input.actor.id, type: 'PHASE_CHANGE', description: `Card movido de "${card.phase.name}" para "${target.name}".`, metadata: JSON.stringify({ fromPhaseId: card.phaseId, toPhaseId: target.id }) } });
    }
    if (target.stageType === 'GANHO' && card.phase.stageType !== 'GANHO') {
      const planReader: PlanReader = {
        async readConfirmedPlan(cardId: string) {
          const plan = await tx.cardProjectPlan.findUnique({ where: { cardId }, include: { units: { include: { unit: true }, orderBy: { order: 'asc' } } } });
          if (!plan?.confirmed || !plan.generalDueDate) return null;
          return { cardId, generalDueDate: plan.generalDueDate, units: plan.units.map((unit) => ({ unitCode: unit.unit.code, plannedSize: unit.plannedSize ?? 1, dueDate: unit.dueDate ?? plan.generalDueDate!, deliverable: null })) };
        },
      };
      await createProjectFromCardPlan(tx, { plans: planReader }, card.id, buildCommercialEngineActor(input.actor), now);
    }
    const result = await loadCommercialCard(tx, card.id);
    return { changed: true, card: result };
  }, { isolationLevel: 'Serializable' });
}

export async function adjustCommercialValue(input: { cardId: string; value: string; justification: string; actor: { id: string; name: string }; now?: Date }) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const card = await loadCommercialCard(tx, input.cardId);
    const decision = decideValueAdjustment({ snapshot: toSnapshot(card), value: input.value, justification: input.justification, actor: input.actor, now });
    if (!decision.ok) throw new CommercialRepositoryError(decision.code, decision.message, decision.code === 'CARD_NOT_WON' ? 409 : 422);
    const updated = await tx.card.updateMany({ where: { id: card.id, updatedAt: card.updatedAt }, data: { finalNegotiatedValue: new Prisma.Decimal(decision.value.value) } });
    if (updated.count !== 1) throw new CommercialRepositoryError('CONCURRENT_MODIFICATION', 'O Card foi alterado por outra pessoa. Atualize e tente novamente.', 409);
    const event = decision.value.event;
    await tx.commercialEvent.create({ data: { cardId: card.id, type: event.type, actorId: event.actorId, actorNameSnapshot: event.actorNameSnapshot, occurredAt: event.occurredAt, fromPhaseId: event.fromPhaseId, toPhaseId: event.toPhaseId, valueBefore: decimal(event.valueBefore), valueAfter: decimal(event.valueAfter), justification: event.justification } });
    return loadCommercialCard(tx, card.id);
  }, { isolationLevel: 'Serializable' });
}

export async function reverseCommercialCard(input: { cardId: string; action: 'REOPEN' | 'CANCEL'; targetPhaseId?: string; justification: string; actor: { id: string; name: string }; now?: Date }) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const card = await loadCommercialCard(tx, input.cardId);
    let target: { id: string; order: number; stageType: StageType } | undefined;
    if (input.action === 'REOPEN') {
      if (!input.targetPhaseId) throw new CommercialRepositoryError('TARGET_PHASE_REQUIRED', 'Escolha a etapa para reabrir o Card.', 400);
      const phase = await tx.phase.findUnique({ where: { id: input.targetPhaseId }, select: { id: true, order: true, stageType: true, pipeId: true } });
      if (!phase || phase.pipeId !== card.phase.pipeId || phase.stageType === 'GANHO' || phase.stageType === 'PERDIDO') throw new CommercialRepositoryError('TARGET_PHASE_INVALID', 'A etapa escolhida não é válida para reabertura.', 400);
      target = { id: phase.id, order: phase.order, stageType: phase.stageType as StageType };
    }
    const decision = decideCommercialReversal({ snapshot: toSnapshot(card), action: input.action, targetPhase: target, justification: input.justification, actor: input.actor, now });
    if (!decision.ok) throw new CommercialRepositoryError(decision.code, decision.message, 409);
    if (!decision.value.changed) return card;
    const updated = await tx.card.updateMany({ where: { id: card.id, phaseId: card.phaseId, updatedAt: card.updatedAt }, data: {
      phaseId: decision.value.nextPhaseId,
      cancelledAt: decision.value.cancelledAt,
      ...(decision.value.resetPlanToDraft && card.projectPlan ? { projectPlan: { update: { confirmed: false, confirmedAt: null, confirmedById: null } } } : {}),
    } });
    if (updated.count !== 1) throw new CommercialRepositoryError('CONCURRENT_MODIFICATION', 'O Card foi alterado por outra pessoa. Atualize e tente novamente.', 409);
    if (decision.value.event) {
      const event = decision.value.event;
      await tx.commercialEvent.create({ data: { cardId: card.id, type: event.type, actorId: event.actorId, actorNameSnapshot: event.actorNameSnapshot, occurredAt: event.occurredAt, fromPhaseId: event.fromPhaseId, toPhaseId: event.toPhaseId, valueBefore: null, valueAfter: null, justification: event.justification } });
    }
    if (decision.value.cancelProject) {
      const project = await tx.project.findFirst({ where: { cardId: card.id, status: 'AGUARDANDO_ALOCACAO' }, select: { id: true } });
      if (project) await cancelProjectByCommercialReversal(tx, project.id, buildCommercialEngineActor(input.actor), now);
    }
    return loadCommercialCard(tx, card.id);
  }, { isolationLevel: 'Serializable' });
}

export async function saveProjectPlan(input: { cardId: string; generalDueDate?: string | null; confirm: boolean; units: { unitCode: string; order: number; plannedSize?: number; dueDate?: string; source?: 'MANUAL' | 'IA_SUGERIDO'; deliverable?: string }[]; actorId: string; actorName: string; now?: Date }) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const card = await loadCommercialCard(tx, input.cardId);
    if (card.phase.stageType === 'GANHO' || card.phase.stageType === 'PERDIDO') throw new CommercialRepositoryError('PLAN_LOCKED', 'O plano só pode ser editado antes do fechamento.', 409);
    const units = await tx.unit.findMany({ where: { code: { in: input.units.map((unit) => unit.unitCode) } }, select: { id: true, code: true } });
    const unitIds = new Map(units.map((unit) => [unit.code, unit.id]));
    if (unitIds.size !== input.units.length) throw new CommercialRepositoryError('UNIT_NOT_FOUND', 'Uma ou mais unidades do plano não existem.', 400);
    const generalDueDate = input.generalDueDate ? new Date(`${input.generalDueDate}T12:00:00.000Z`) : null;
    const confirmed = input.confirm;
    if (confirmed && (!generalDueDate || input.units.length === 0 || input.units.some((unit) => !unit.plannedSize || !unit.dueDate))) throw new CommercialRepositoryError('PLAN_INCOMPLETE', 'Para confirmar, preencha o prazo geral, as unidades, o tamanho da equipe e o prazo de cada etapa.');
    const existing = card.projectPlan;
    if (!existing) {
      await tx.cardProjectPlan.create({ data: { cardId: card.id, generalDueDate, confirmed, confirmedAt: confirmed ? now : null, confirmedById: confirmed ? input.actorId : null, units: { create: input.units.map((unit) => ({ unitId: unitIds.get(unit.unitCode)!, order: unit.order, plannedSize: unit.plannedSize ?? null, dueDate: unit.dueDate ? new Date(`${unit.dueDate}T12:00:00.000Z`) : null, source: unit.source ?? 'MANUAL' })) } } });
    } else {
      await tx.cardProjectPlanUnit.deleteMany({ where: { planId: existing.id } });
      await tx.cardProjectPlan.update({ where: { id: existing.id }, data: { generalDueDate, confirmed, confirmedAt: confirmed ? now : null, confirmedById: confirmed ? input.actorId : null, units: { create: input.units.map((unit) => ({ unitId: unitIds.get(unit.unitCode)!, order: unit.order, plannedSize: unit.plannedSize ?? null, dueDate: unit.dueDate ? new Date(`${unit.dueDate}T12:00:00.000Z`) : null, source: unit.source ?? 'MANUAL' })) } } });
    }
    if (confirmed) await tx.commercialEvent.create({ data: { cardId: card.id, type: 'PLAN_CONFIRMED', actorId: input.actorId, actorNameSnapshot: input.actorName, occurredAt: now, fromPhaseId: card.phaseId, toPhaseId: card.phaseId } });
    return loadCommercialCard(tx, card.id);
  }, { isolationLevel: 'Serializable' });
}

export async function recordMeeting(input: { cardId: string; type: 'RD' | 'RP'; scheduled?: { date: string; time: string } | null; held?: { date: string; time: string } | null; notes?: string; actor: { id: string; name: string }; now?: Date }) {
  const now = input.now ?? new Date();
  const scheduledAt = input.scheduled ? localMeetingDateTimeToInstant(input.scheduled.date, input.scheduled.time) : null;
  const heldAt = input.held ? localMeetingDateTimeToInstant(input.held.date, input.held.time) : null;
  if (input.scheduled && !scheduledAt || input.held && !heldAt) throw new CommercialRepositoryError('MEETING_DATETIME_INVALID', 'Data ou horário de reunião inválido.', 400);
  const card = await loadCommercialCard(prisma, input.cardId);
  return prisma.cardMeeting.create({ data: { cardId: card.id, type: input.type, scheduledAt, heldAt, notes: input.notes ?? null, createdById: input.actor.id, createdByName: input.actor.name } });
}

export function toCommercialSnapshot(card: CommercialCardRow): CommercialSnapshot { return toSnapshot(card); }
