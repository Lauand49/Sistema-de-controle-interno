import { isPositiveMoney } from '@/lib/commercial/money';
import type { CommercialEventType } from '@/lib/commercial/types';
import type { StageType } from '@/lib/stage-type';

export type CommercialProjectStatus = 'AGUARDANDO_ALOCACAO' | 'EM_ANDAMENTO' | 'CONCLUIDO' | 'CANCELADO' | null;

export interface CommercialSnapshot {
  cardId: string;
  phaseId: string;
  phaseOrder: number;
  stageType: StageType;
  createdDirectlyInRp: boolean;
  originalProposalValue: string | null;
  finalNegotiatedValue: string | null;
  cancelledAt: Date | null;
  planConfirmed: boolean;
  projectStatus: CommercialProjectStatus;
  events: readonly { type: CommercialEventType; occurredAt: Date; valueAfter?: string | null }[];
}

export interface CommercialActor {
  id: string;
  name: string;
}

export interface CommercialEventDraft {
  type: CommercialEventType;
  actorId: string;
  actorNameSnapshot: string;
  occurredAt: Date;
  fromPhaseId: string | null;
  toPhaseId: string | null;
  valueBefore: string | null;
  valueAfter: string | null;
  justification: string | null;
}

export type CommercialDecisionErrorCode =
  | 'LEGACY_WON_CARD'
  | 'PROJECT_NOT_REVERSIBLE'
  | 'PROJECT_ALREADY_COMPLETED'
  | 'CARD_NOT_WON'
  | 'CARD_CANCELLED'
  | 'PLAN_NOT_CONFIRMED'
  | 'FINAL_VALUE_REQUIRED'
  | 'ORIGINAL_VALUE_REQUIRED'
  | 'JUSTIFICATION_REQUIRED'
  | 'LOSS_REASON_REQUIRED'
  | 'VALUE_UNCHANGED';

export type CommercialDecision<T> = { ok: true; value: T } | { ok: false; code: CommercialDecisionErrorCode; message: string };
const reject = <T = never>(code: CommercialDecisionErrorCode, message: string): CommercialDecision<T> => ({ ok: false, code, message });

function latestEvent(events: CommercialSnapshot['events'], type: CommercialEventType) {
  return events.filter((item) => item.type === type).reduce<(typeof events)[number] | null>(
    (latest, item) => !latest || item.occurredAt > latest.occurredAt ? item : latest,
    null,
  );
}

function hasCurrentClosing(events: CommercialSnapshot['events']): boolean {
  const closed = latestEvent(events, 'CLOSED_WON');
  const reopened = latestEvent(events, 'REOPENED');
  const cancelled = latestEvent(events, 'CANCELLED');
  return !!closed && (!reopened || closed.occurredAt > reopened.occurredAt) && (!cancelled || closed.occurredAt > cancelled.occurredAt);
}

export interface MoveDecisionInput {
  snapshot: CommercialSnapshot;
  target: { id: string; order: number; stageType: StageType; isFinal: boolean };
  actor: CommercialActor;
  now: Date;
  originalProposalValue?: string | null;
  finalNegotiatedValue?: string | null;
  justification?: string | null;
  lossReason?: string | null;
}

export interface MoveDecision {
  changed: boolean;
  nextPhaseId: string;
  nextOriginalProposalValue: string | null;
  nextFinalNegotiatedValue: string | null;
  events: CommercialEventDraft[];
}

function event(input: MoveDecisionInput, type: CommercialEventType, values: Partial<Pick<CommercialEventDraft, 'valueBefore' | 'valueAfter' | 'justification'>> = {}): CommercialEventDraft {
  return {
    type,
    actorId: input.actor.id,
    actorNameSnapshot: input.actor.name,
    occurredAt: input.now,
    fromPhaseId: input.snapshot.phaseId,
    toPhaseId: input.target.id,
    valueBefore: values.valueBefore ?? null,
    valueAfter: values.valueAfter ?? null,
    justification: values.justification ?? null,
  };
}

export function decideCommercialMove(input: MoveDecisionInput): CommercialDecision<MoveDecision> {
  const { snapshot, target } = input;
  if (target.id === snapshot.phaseId) {
    return { ok: true, value: { changed: false, nextPhaseId: snapshot.phaseId, nextOriginalProposalValue: snapshot.originalProposalValue, nextFinalNegotiatedValue: snapshot.finalNegotiatedValue, events: [] } };
  }
  const movingBack = target.order <= snapshot.phaseOrder;
  if (snapshot.stageType === 'GANHO' && !snapshot.events.some((item) => item.type === 'CLOSED_WON')) {
    return reject('LEGACY_WON_CARD', 'Este Card antigo em Ganho não pode ser movimentado até que seja revisado.');
  }
  if (snapshot.stageType === 'GANHO' && snapshot.cancelledAt && target.stageType !== 'GANHO') {
    return reject('CARD_CANCELLED', 'Reabra o Card cancelado antes de movimentá-lo.');
  }
  if (snapshot.stageType === 'GANHO' && target.stageType !== 'GANHO') {
    return reject('CARD_CANCELLED', 'Use a ação de reabertura para retirar o Card de Ganho.');
  }

  const emitted: CommercialEventDraft[] = [];
  let original = snapshot.originalProposalValue;
  let final = snapshot.finalNegotiatedValue;
  if (!movingBack && snapshot.stageType === 'RP' && target.stageType !== 'PERDIDO' && !snapshot.events.some((item) => item.type === 'RP_CONCLUDED')) {
    if (!isPositiveMoney(input.originalProposalValue ?? '')) return reject('ORIGINAL_VALUE_REQUIRED', 'Informe o valor original da proposta antes de concluir a RP.');
    original = input.originalProposalValue!;
    emitted.push(event(input, 'RP_CONCLUDED', { valueAfter: original }));
  }
  if (!movingBack && target.stageType === 'GANHO') {
    if (!snapshot.planConfirmed) return reject('PLAN_NOT_CONFIRMED', 'Confirme o plano do projeto antes de fechar o Card.');
    const candidate = input.finalNegotiatedValue ?? snapshot.finalNegotiatedValue;
    if (!candidate || !isPositiveMoney(candidate)) return reject('FINAL_VALUE_REQUIRED', 'Informe um valor final negociado maior que zero.');
    final = candidate;
    if (original && final !== original) {
      const reason = input.justification?.trim();
      if (!reason || reason.length > 1_000) return reject('JUSTIFICATION_REQUIRED', 'Explique por que o valor final negociado difere do valor original da proposta.');
    }
    if (!hasCurrentClosing(snapshot.events)) {
      emitted.push(event(input, 'CLOSED_WON', { valueBefore: original, valueAfter: candidate, justification: original !== candidate ? input.justification : null }));
    }
  }
  const latestLost = latestEvent(snapshot.events, 'LOST');
  const latestReopen = latestEvent(snapshot.events, 'REOPENED');
  if (!movingBack && target.stageType === 'PERDIDO' && (!latestLost || (latestReopen && latestReopen.occurredAt > latestLost.occurredAt))) {
    const reason = input.lossReason?.trim();
    if (!reason) return reject('LOSS_REASON_REQUIRED', 'Informe o motivo da perda.');
    emitted.push(event(input, 'LOST', { justification: reason }));
  }
  return { ok: true, value: { changed: true, nextPhaseId: target.id, nextOriginalProposalValue: original, nextFinalNegotiatedValue: final, events: emitted } };
}

export function decideValueAdjustment(input: {
  snapshot: CommercialSnapshot;
  value: string;
  justification: string;
  actor: CommercialActor;
  now: Date;
}): CommercialDecision<{ value: string; event: CommercialEventDraft }> {
  const { snapshot } = input;
  if (snapshot.stageType !== 'GANHO' || snapshot.events.length === 0) return reject('CARD_NOT_WON', 'O Card precisa ter um fechamento comercial vigente.');
  if (!snapshot.events.some((item) => item.type === 'CLOSED_WON')) return reject('LEGACY_WON_CARD', 'Card antigo em Ganho não pode ter o valor ajustado.');
  if (snapshot.cancelledAt) return reject('CARD_CANCELLED', 'Reabra o fechamento cancelado antes de ajustar o valor.');
  if (snapshot.projectStatus === 'CONCLUIDO') return reject('PROJECT_ALREADY_COMPLETED', 'O valor não pode ser alterado depois da conclusão do Projeto.');
  if (snapshot.projectStatus === 'EM_ANDAMENTO') {
    const lastClose = [...snapshot.events].reverse().find((item) => item.type === 'CLOSED_WON');
    const lastReopen = [...snapshot.events].reverse().find((item) => item.type === 'REOPENED');
    if (lastReopen && (!lastClose || lastReopen.occurredAt > lastClose.occurredAt)) return reject('CARD_NOT_WON', 'O Card não tem um fechamento vigente.');
  }
  if (!isPositiveMoney(input.value)) return reject('FINAL_VALUE_REQUIRED', 'Informe um valor maior que zero com duas casas decimais.');
  const reason = input.justification.trim();
  if (!reason || reason.length > 1_000) return reject('JUSTIFICATION_REQUIRED', 'Informe uma justificativa de até 1.000 caracteres.');
  if (input.value === snapshot.finalNegotiatedValue) return reject('VALUE_UNCHANGED', 'O novo valor deve ser diferente do valor atual.');
  return {
    ok: true,
    value: {
      value: input.value,
      event: {
        type: 'VALUE_ADJUSTED', actorId: input.actor.id, actorNameSnapshot: input.actor.name, occurredAt: input.now,
        fromPhaseId: snapshot.phaseId, toPhaseId: snapshot.phaseId,
        valueBefore: snapshot.finalNegotiatedValue, valueAfter: input.value, justification: reason,
      },
    },
  };
}

export function decideCommercialReversal(input: {
  snapshot: CommercialSnapshot;
  action: 'REOPEN' | 'CANCEL';
  targetPhase?: { id: string; order: number; stageType: StageType };
  justification: string;
  actor: CommercialActor;
  now: Date;
}): CommercialDecision<{ changed: boolean; nextPhaseId: string; cancelProject: boolean; resetPlanToDraft: boolean; clearCancelledAt: boolean; cancelledAt: Date | null; event: CommercialEventDraft | null }> {
  const { snapshot } = input;
  if (!snapshot.events.some((item) => item.type === 'CLOSED_WON')) return reject('LEGACY_WON_CARD', 'Card antigo em Ganho não pode ser reaberto nem cancelado.');
  if (snapshot.stageType !== 'GANHO') return reject('CARD_NOT_WON', 'Só é possível reverter um Card em Ganho.');
  const reason = input.justification.trim();
  if (!reason || reason.length > 1_000) return reject('JUSTIFICATION_REQUIRED', 'Informe uma justificativa de até 1.000 caracteres.');
  if (snapshot.projectStatus === 'EM_ANDAMENTO' || snapshot.projectStatus === 'CONCLUIDO') {
    return reject('PROJECT_NOT_REVERSIBLE', 'O Projeto já começou ou foi concluído e não pode ser revertido pelo fluxo comercial.');
  }
  if (input.action === 'REOPEN' && !snapshot.cancelledAt && !hasCurrentClosing(snapshot.events)) {
    return reject('CARD_NOT_WON', 'O Card não tem um fechamento comercial vigente.');
  }
  if (input.action === 'CANCEL' && snapshot.cancelledAt) {
    return { ok: true, value: { changed: false, nextPhaseId: snapshot.phaseId, cancelProject: false, resetPlanToDraft: false, clearCancelledAt: false, cancelledAt: snapshot.cancelledAt, event: null } };
  }
  if (input.action === 'REOPEN' && !input.targetPhase) return reject('CARD_NOT_WON', 'Informe a etapa de destino para reabrir o Card.');
  const type: CommercialEventType = input.action === 'REOPEN' ? 'REOPENED' : 'CANCELLED';
  const moveInput: MoveDecisionInput = {
    snapshot,
    target: input.action === 'REOPEN'
      ? { ...input.targetPhase!, isFinal: false }
      : { id: snapshot.phaseId, order: snapshot.phaseOrder, stageType: 'GANHO', isFinal: true },
    actor: input.actor,
    now: input.now,
  };
  const draft = event(moveInput, type, { justification: reason });
  return {
    ok: true,
    value: {
      changed: true,
      nextPhaseId: moveInput.target.id,
      cancelProject: snapshot.projectStatus === 'AGUARDANDO_ALOCACAO',
      resetPlanToDraft: true,
      clearCancelledAt: input.action === 'REOPEN',
      cancelledAt: input.action === 'CANCEL' ? input.now : null,
      event: draft,
    },
  };
}
