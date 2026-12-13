import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { isGainCurrent } from '@/lib/commercial/gain';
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
  // PERDIDO → GANHO é um Fechamento: o valor original ainda não congelado vem do corpo e é congelado agora (como na RP).
  const lostToWon = snapshot.stageType === 'PERDIDO' && target.stageType === 'GANHO';
  const freezesOriginal = lostToWon || (!movingBack && snapshot.stageType === 'RP' && target.stageType !== 'PERDIDO');
  if (freezesOriginal && !snapshot.events.some((item) => item.type === 'RP_CONCLUDED')) {
    // D-49 / R10.10: um valor já congelado nunca é substituído; só a primeira conclusão informa o valor.
    const frozen = snapshot.originalProposalValue;
    if (!frozen && !isPositiveMoney(input.originalProposalValue ?? '')) return reject('ORIGINAL_VALUE_REQUIRED', lostToWon ? 'Informe o valor original da proposta antes de fechar o Card.' : 'Informe o valor original da proposta antes de concluir a RP.');
    original = frozen ?? input.originalProposalValue!;
    emitted.push(event(input, 'RP_CONCLUDED', { valueAfter: original }));
  }
  // Entrar em GANHO é sempre um Fechamento, mesmo vindo de uma Etapa de ordem maior (ex.: PERDIDO): sem isso o Card
  // chegaria a GANHO sem `CLOSED_WON` e passaria a ser tratado como Card_Legado_em_Ganho (R11.1, R12.16).
  if (target.stageType === 'GANHO') {
    if (!snapshot.planConfirmed) return reject('PLAN_NOT_CONFIRMED', 'Confirme o plano do projeto antes de fechar o Card.');
    const candidate = input.finalNegotiatedValue ?? snapshot.finalNegotiatedValue;
    if (!candidate || !isPositiveMoney(candidate)) return reject('FINAL_VALUE_REQUIRED', 'Informe um valor final negociado maior que zero.');
    final = candidate;
    const closingReason = input.justification?.trim() || null;
    if (original && final !== original) {
      if (!closingReason || closingReason.length > 1_000) return reject('JUSTIFICATION_REQUIRED', 'Explique por que o valor final negociado difere do valor original da proposta.');
    }
    if (!hasCurrentClosing(snapshot.events)) {
      emitted.push(event(input, 'CLOSED_WON', { valueBefore: original, valueAfter: candidate, justification: original !== candidate ? closingReason : null }));
    }
  }
  // R11.5: toda entrada em PERDIDO exige o motivo e grava um `LOST` (o painel usa a perda mais recente, R15.4).
  if (target.stageType === 'PERDIDO') {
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
  if (snapshot.stageType !== 'GANHO') return reject('CARD_NOT_WON', 'O Card precisa ter um fechamento comercial vigente.');
  // R12.16: o Card antigo em Ganho (sem nenhum `CLOSED_WON`, inclusive sem evento algum) é recusado como legado.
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
  // Um Card fora de GANHO nunca é "legado em Ganho": a recusa certa é a de estado, não a de registro antigo.
  if (snapshot.stageType !== 'GANHO') return reject('CARD_NOT_WON', 'Só é possível reverter um Card em Ganho.');
  if (!snapshot.events.some((item) => item.type === 'CLOSED_WON')) return reject('LEGACY_WON_CARD', 'Card antigo em Ganho não pode ser reaberto nem cancelado.');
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

/**
 * Linha de anexo para as regras de versão do PDF da proposta. Só `CardDocumentAttachment` (`purpose = PROPOSTA`) tem
 * número de versão; o Anexo_Legado_de_Teste (`CardAttachment`) é ignorado em tudo: não é "atual", não conta no limite de
 * 20 e não recebe número (D-47, D-59). Uma linha é legada quando vem marcada `legacy` ou sem número de versão válido.
 */
export interface ProposalAttachmentRow {
  version?: number | null;
  legacy?: boolean;
}

function isNewProposalVersion(row: ProposalAttachmentRow): row is ProposalAttachmentRow & { version: number } {
  return !row.legacy && typeof row.version === 'number' && Number.isInteger(row.version) && row.version >= 1;
}

/** A versão atual é a nova de maior número; `null` quando só há anexo legado ou nenhum (a exigência do PDF não é atendida). */
export function currentProposalVersion<T extends ProposalAttachmentRow>(rows: readonly T[]): T | null {
  return rows.filter(isNewProposalVersion).reduce<T | null>(
    (latest, row) => (!latest || row.version! > latest.version! ? row : latest),
    null,
  );
}

export type ProposalVersionDecision =
  | { ok: true; version: number }
  | { ok: false; code: 'PROPOSAL_VERSION_LIMIT'; message: string };

/** Próximo número da versão nova (a partir de 1); a 21ª versão nova é recusada sem consumir número (R6.12). */
export function nextAttachmentVersion(rows: readonly ProposalAttachmentRow[]): ProposalVersionDecision {
  const limit = COMMERCIAL_CONFIG.attachments.maxProposalVersions;
  const versions = rows.filter(isNewProposalVersion);
  if (versions.length >= limit) {
    return { ok: false, code: 'PROPOSAL_VERSION_LIMIT', message: `O Card já atingiu o limite de ${limit} versões do PDF da proposta.` };
  }
  return { ok: true, version: versions.reduce((max, row) => Math.max(max, row.version), 0) + 1 };
}

export type ProposalDeletionDecision = { allowed: false; code: 'PROPOSAL_LOCKED'; message: string };

/**
 * Nenhuma versão do PDF da proposta é excluída: o histórico é preservado (R6.7) e, com Ganho_Vigente, a correção vai
 * como nova versão (R6.9). A rota `DELETE attachment/[purpose]` responde sempre 409 `PROPOSAL_LOCKED` (design); esta
 * decisão devolve a mesma recusa e só varia a orientação.
 */
export function canDeleteProposalVersion(card: { stageType: string | undefined; cancelledAt: Date | string | null | undefined; eventTypes: readonly string[] }): ProposalDeletionDecision {
  return {
    allowed: false,
    code: 'PROPOSAL_LOCKED',
    message: isGainCurrent(card)
      ? 'O ganho está vigente e as versões da proposta não podem ser excluídas. Anexe a correção como nova versão.'
      : 'Versões da proposta são preservadas no histórico. Anexe uma nova versão para corrigir o PDF.',
  };
}

export interface ValueHistoryEvent {
  type: CommercialEventType;
  occurredAt: Date;
  actorName: string;
  valueBefore: string | null;
  valueAfter: string | null;
  justification: string | null;
}

export interface ValueHistory<E extends ValueHistoryEvent> {
  /** Valor congelado na primeira conclusão da RP (autor e data da confirmação), ou `null` se ainda não houve. */
  original: { value: string; confirmedAt: Date; confirmedBy: string } | null;
  /** Valor_Final_Negociado vigente do Card. */
  current: string | null;
  /** Um registro por mudança de valor (conclusão da RP, Fechamento e Ajuste), em ordem cronológica. */
  entries: E[];
}

/** Ordem de desempate quando eventos da mesma transação (mesma data) chegam fora de ordem: conclusão da RP, Fechamento, Ajuste. */
const VALUE_HISTORY_RANK: Partial<Record<CommercialEventType, number>> = { RP_CONCLUDED: 0, CLOSED_WON: 1, VALUE_ADJUSTED: 2 };

/** Histórico de valores do Card (R10.5 a R10.7, R10.11). Ordena por data; empate usa o tipo e depois a ordem recebida. */
export function buildValueHistory<E extends ValueHistoryEvent>(events: readonly E[], finalNegotiatedValue: string | null): ValueHistory<E> {
  const entries = events
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => VALUE_HISTORY_RANK[item.type] !== undefined)
    .sort((a, b) => a.item.occurredAt.getTime() - b.item.occurredAt.getTime() || VALUE_HISTORY_RANK[a.item.type]! - VALUE_HISTORY_RANK[b.item.type]! || a.index - b.index)
    .map(({ item }) => item);
  const rp = entries.find((item) => item.type === 'RP_CONCLUDED' && item.valueAfter);
  return {
    original: rp ? { value: rp.valueAfter!, confirmedAt: rp.occurredAt, confirmedBy: rp.actorName } : null,
    current: finalNegotiatedValue,
    entries,
  };
}
