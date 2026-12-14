import type { HiddenMeetingSnapshotDTO, MeetingType } from '@/lib/commercial/types';
import type { StageType } from '@/lib/stage-type';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { isValidCalendarDate, isValidTime, validateJustification } from '@/lib/commercial/validators';

const TIME_ZONE = 'America/Sao_Paulo';

const dateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function partsFor(value: Date): Record<string, string> {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(value).filter((part) => part.type !== 'literal').map(({ type, value: partValue }) => [type, partValue]));
}

/** Converts a local calendar date and time in São Paulo to an instant. */
export function localMeetingDateTimeToInstant(date: string, time: string): Date | null {
  if (!isValidCalendarDate(date) || !isValidTime(time)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  let instant = desired;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = partsFor(new Date(instant));
    const represented = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second),
    );
    instant += desired - represented;
  }

  const result = new Date(instant);
  const parts = partsFor(result);
  if (`${parts.year}-${parts.month}-${parts.day}` !== date || `${parts.hour}:${parts.minute}` !== time) return null;
  return result;
}

export function instantToLocalMeetingDateTime(value: Date): { date: string; time: string } {
  const dateParts = Object.fromEntries(dateTimeFormatter.formatToParts(value).map(({ type, value: partValue }) => [type, partValue]));
  const timeParts = Object.fromEntries(timeFormatter.formatToParts(value).map(({ type, value: partValue }) => [type, partValue]));
  return {
    date: `${dateParts.year}-${dateParts.month}-${dateParts.day}`,
    time: `${timeParts.hour}:${timeParts.minute}`,
  };
}

export interface MeetingFact {
  type: MeetingType;
  scheduledAt: string | Date | null;
  heldAt: string | Date | null;
  hasDocument: boolean;
  hiddenAt?: string | Date | null;
}

function isVisible(meeting: MeetingFact): boolean {
  return !meeting.hiddenAt;
}

export function hasHeldMeeting(meetings: readonly MeetingFact[], type: MeetingType): boolean {
  return meetings.some((meeting) => isVisible(meeting) && meeting.type === type && Boolean(meeting.heldAt));
}

export function hasScheduledMeeting(meetings: readonly MeetingFact[], type: MeetingType): boolean {
  return meetings.some((meeting) => isVisible(meeting) && meeting.type === type && Boolean(meeting.scheduledAt));
}

export function hasDiagnosticDocument(meetings: readonly MeetingFact[]): boolean {
  return meetings.some((meeting) => isVisible(meeting) && meeting.type === 'RD' && meeting.hasDocument);
}

/** Falha de janela: a rota responde 422 com `code`; a mensagem cita as Etapas aceitas. */
export type MeetingWindowResult = { ok: true } | { ok: false; error: string; code: 'MEETING_OUT_OF_WINDOW' };
const stageNames = (stages: readonly StageType[]) => stages.map((stage) => `"${COMMERCIAL_CONFIG.stageLabels[stage]}"`).join(', ');

export function meetingWindow(
  stageType: StageType,
  createdDirectlyInRp: boolean,
  type: MeetingType,
  state: { scheduled: boolean; held: boolean },
): MeetingWindowResult {
  const schedulingStages: Record<MeetingType, readonly StageType[]> = {
    RD: createdDirectlyInRp ? ['REUNIAO_MARCADA', 'RD', 'RP'] : ['REUNIAO_MARCADA', 'RD'],
    RP: ['REUNIAO_MARCADA', 'RD', 'RP'],
  };
  const heldStages: Record<MeetingType, readonly StageType[]> = {
    RD: createdDirectlyInRp ? ['RD', 'RP'] : ['RD'],
    RP: ['RP'],
  };

  if (state.held && !heldStages[type].includes(stageType)) {
    return { ok: false, code: 'MEETING_OUT_OF_WINDOW', error: `A reunião ${type} só pode ser marcada como realizada na etapa: ${stageNames(heldStages[type])}.` };
  }
  if (state.scheduled && !schedulingStages[type].includes(stageType)) {
    return { ok: false, code: 'MEETING_OUT_OF_WINDOW', error: `A reunião ${type} só pode ser agendada nas etapas: ${stageNames(schedulingStages[type])}.` };
  }
  return { ok: true };
}

/**
 * Lê o `metadata` gravado no evento MEETING_HIDDEN (objeto ou texto JSON) e devolve só o resumo seguro da reunião
 * (tipo, marcada, realizada, se tinha documento). Metadado ausente ou malformado devolve `null`; nada além desses campos sai.
 */
export function parseHiddenMeetingSnapshot(metadata: unknown): HiddenMeetingSnapshotDTO | null {
  let value = metadata;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const nullableText = (item: unknown): string | null | undefined => (item === null || item === undefined ? null : typeof item === 'string' ? item : undefined);
  const scheduledAt = nullableText(raw.scheduledAt);
  const heldAt = nullableText(raw.heldAt);
  if ((raw.type !== 'RD' && raw.type !== 'RP') || scheduledAt === undefined || heldAt === undefined) return null;
  return {
    meetingId: typeof raw.meetingId === 'string' ? raw.meetingId : '',
    type: raw.type,
    scheduledAt,
    heldAt,
    hadDocument: raw.hadDocument === true,
  };
}

export type HideMeetingDecision =
  | { ok: true; alreadyHidden: true }
  | { ok: true; alreadyHidden: false; hiddenReason: string; snapshot: HiddenMeetingSnapshotDTO }
  | { ok: false; error: string; status: 400 | 422; code?: 'MEETING_HIDE_NOT_ALLOWED' | 'BLANK_REQUIRED_TEXT' };

export function decideHideMeeting(
  meeting: MeetingFact & { id: string },
  cardHasClosing: boolean,
  justification: string,
): HideMeetingDecision {
  if (meeting.hiddenAt) return { ok: true, alreadyHidden: true };
  if (!cardHasClosing) return { ok: false, code: 'MEETING_HIDE_NOT_ALLOWED', status: 422, error: 'A reunião só pode ser ocultada após o fechamento do Card. Antes do fechamento, exclua a reunião.' };
  const justificationError = validateJustification(justification);
  if (justificationError) return { ok: false, status: 400, error: justificationError, ...(justification.trim().length === 0 ? { code: 'BLANK_REQUIRED_TEXT' as const } : {}) };
  return {
    ok: true,
    alreadyHidden: false,
    hiddenReason: justification.trim(),
    snapshot: {
      meetingId: meeting.id,
      type: meeting.type,
      scheduledAt: meeting.scheduledAt instanceof Date ? meeting.scheduledAt.toISOString() : meeting.scheduledAt,
      heldAt: meeting.heldAt instanceof Date ? meeting.heldAt.toISOString() : meeting.heldAt,
      hadDocument: meeting.hasDocument,
    },
  };
}

// ---------------------------------------------------------------------------
// Rodadas de negociação (D-71): reuniões depois de reabrir um Card
// ---------------------------------------------------------------------------

/** Evento comercial mínimo para separar as rodadas de um Card (`CommercialEvent.type` e `occurredAt`). */
export interface MeetingRoundEvent {
  type: string;
  occurredAt: string | Date;
}

/** Fatos do Card que decidem se uma reunião pode ser alterada. Sem I/O: a rota monta isto com `meetingCardState`. */
export interface MeetingCardState {
  stageType: string | null | undefined;
  cancelledAt?: string | Date | null;
  events: readonly MeetingRoundEvent[];
}

/** `ENDED`: a reunião pertence a uma negociação já fechada (preservada); `CURRENT`: negociação em curso. */
export type MeetingRound = 'CURRENT' | 'ENDED';

/** Eventos que encerram ou reiniciam uma rodada. */
const ROUND_BOUNDARY_TYPES: readonly string[] = ['CLOSED_WON', 'CANCELLED', 'REOPENED'];

const instantMs = (value: string | Date): number => (value instanceof Date ? value.getTime() : new Date(value).getTime());
const latestMs = (events: readonly MeetingRoundEvent[], types: readonly string[]): number | null => {
  const times = events.filter((event) => types.includes(event.type)).map((event) => instantMs(event.occurredAt));
  if (times.length === 0) return null;
  return times.some(Number.isNaN) ? Number.NaN : Math.max(...times);
};

/** Monta o estado de reuniões a partir da linha do Card carregada por `loadCommercialCard`. */
export function meetingCardState(card: {
  cancelledAt?: string | Date | null;
  phase: { stageType: string | null | undefined };
  commercialEvents: readonly MeetingRoundEvent[];
}): MeetingCardState {
  return { stageType: card.phase.stageType, cancelledAt: card.cancelledAt ?? null, events: card.commercialEvents };
}

/** O Card já teve um Fechamento (histórico). Define quando a ocultação com justificativa é aceita (D-58). */
export function hasMeetingClosing(events: readonly MeetingRoundEvent[]): boolean {
  return events.some((event) => event.type === 'CLOSED_WON');
}

/**
 * Card fechado para reuniões: ganho vigente ou cancelado. Nada pode ser criado, alterado ou excluído.
 * Fechado é: cancelado; em Etapa GANHO (inclusive Card legado sem `CLOSED_WON`); ou último `CLOSED_WON` sem
 * `REOPENED` estritamente posterior (um `CANCELLED` sem reabertura posterior também vale). Empate de horário entre fechamento e reabertura e data inválida contam como
 * fechado (na dúvida, bloqueia).
 */
export function isCardClosedForMeetings(state: MeetingCardState): boolean {
  if (state.cancelledAt || state.stageType === 'GANHO') return true;
  const lastClosing = latestMs(state.events, ['CLOSED_WON', 'CANCELLED']);
  if (lastClosing === null) return false;
  const lastReopen = latestMs(state.events, ['REOPENED']);
  if (lastReopen === null || Number.isNaN(lastClosing) || Number.isNaN(lastReopen)) return true;
  return lastReopen <= lastClosing;
}

/**
 * Rodada da reunião. Não há coluna de rodada: a reunião é de uma rodada ENCERRADA se foi criada até o instante do
 * evento de fronteira mais recente (`CLOSED_WON`, `CANCELLED` ou `REOPENED`); criada depois, é da rodada ATUAL.
 * Sem nenhum desses eventos o Card nunca fechou e toda reunião é da rodada atual. Empate de horário e data
 * inválida contam como ENCERRADA (na dúvida, preserva). Usar também a reabertura como fronteira protege reunião
 * gravada durante o próprio Fechamento ou com relógio atrasado: ela fica antes da reabertura e continua preservada.
 */
export function meetingRound(createdAt: string | Date, events: readonly MeetingRoundEvent[]): MeetingRound {
  const boundary = latestMs(events, ROUND_BOUNDARY_TYPES);
  if (boundary === null) return 'CURRENT';
  const created = instantMs(createdAt);
  if (Number.isNaN(created) || Number.isNaN(boundary)) return 'ENDED';
  return created <= boundary ? 'ENDED' : 'CURRENT';
}

export type MeetingMutation = 'CREATE' | 'UPDATE' | 'DELETE';

export type MeetingMutationDecision =
  | { ok: true }
  | { ok: false; status: 409; reason: 'CARD_CLOSED' | 'ROUND_ENDED'; error: string; code?: 'MEETING_USE_HIDE' | 'MEETING_CLOSED_ROUND' | 'MEETING_CARD_CLOSED' };

/**
 * Bloqueio do Card fechado. Alterar e excluir mantêm as mensagens e o `code` de antes da D-71; registrar é recusado
 * antes pela janela de Etapa (422) e este bloqueio só pega Card fechado em Etapa aberta (dado incoerente). Não depende da reunião.
 */
export function meetingCardLock(action: MeetingMutation, state: MeetingCardState): MeetingMutationDecision {
  if (!isCardClosedForMeetings(state)) return { ok: true };
  if (action === 'CREATE') return { ok: false, status: 409, reason: 'CARD_CLOSED', code: 'MEETING_CARD_CLOSED', error: 'Reuniões não podem ser registradas com o Card fechado. Reabra o Card para registrar novas reuniões.' };
  return action === 'DELETE'
    ? { ok: false, status: 409, reason: 'CARD_CLOSED', code: 'MEETING_USE_HIDE', error: 'Reuniões não podem ser excluídas depois do Fechamento. Oculte a reunião com uma justificativa.' }
    : { ok: false, status: 409, reason: 'CARD_CLOSED', error: 'Reuniões não podem ser alteradas depois do Fechamento; registre uma correção no histórico.' };
}

/**
 * Pode alterar ou excluir esta reunião? Card fechado bloqueia tudo; com o Card reaberto, só as reuniões da
 * negociação atual. Reunião de rodada encerrada responde 409: `MEETING_CLOSED_ROUND` (alterar) ou
 * `MEETING_USE_HIDE` (excluir), orientando ocultar com justificativa.
 */
export function canEditMeeting(action: 'UPDATE' | 'DELETE', state: MeetingCardState, createdAt: string | Date): MeetingMutationDecision {
  const locked = meetingCardLock(action, state);
  if (!locked.ok) return locked;
  if (meetingRound(createdAt, state.events) === 'CURRENT') return { ok: true };
  return action === 'DELETE'
    ? { ok: false, status: 409, reason: 'ROUND_ENDED', code: 'MEETING_USE_HIDE', error: 'Esta reunião é de uma negociação já encerrada e não pode ser excluída. Oculte a reunião com uma justificativa.' }
    : { ok: false, status: 409, reason: 'ROUND_ENDED', code: 'MEETING_CLOSED_ROUND', error: 'Esta reunião é de uma negociação já encerrada e não pode ser alterada. Oculte a reunião com uma justificativa, se for preciso retirá-la da lista.' };
}

// ---------------------------------------------------------------------------
// Documento do diagnóstico por rodada (D-73): anexar, substituir e remover
// ---------------------------------------------------------------------------

export type MeetingDocumentAction = 'REPLACE' | 'REMOVE';

export type MeetingDocumentDecision =
  | { ok: true }
  | { ok: false; status: 409; reason: 'CARD_CLOSED' | 'ROUND_ENDED' | 'MEETING_HIDDEN'; code: 'MEETING_DOCUMENT_LOCKED'; error: string };

const documentVerb = (action: MeetingDocumentAction) => (action === 'REPLACE' ? 'substituído' : 'removido');

/**
 * Bloqueio do Card fechado para documentos (ganho vigente, cancelado ou legado em GANHO). Não depende da reunião;
 * a rota o aplica antes de buscar a reunião (404/403 não mudam).
 */
export function meetingDocumentCardLock(action: MeetingDocumentAction, state: MeetingCardState): MeetingDocumentDecision {
  if (!isCardClosedForMeetings(state)) return { ok: true };
  return { ok: false, status: 409, reason: 'CARD_CLOSED', code: 'MEETING_DOCUMENT_LOCKED', error: `O documento não pode ser ${documentVerb(action)} com o Card fechado. Reabra o Card ou oculte a reunião com uma justificativa.` };
}

/**
 * Pode anexar, substituir ou remover o documento desta reunião? Card fechado bloqueia; com o Card reaberto, só a
 * reunião da rodada ATUAL e não oculta. Documento de rodada encerrada fica preservado (409 `MEETING_DOCUMENT_LOCKED`,
 * orientando ocultar a reunião). Na dúvida (empate de horário, data inválida), bloqueia, como `meetingRound`.
 */
export function canChangeMeetingDocument(
  action: MeetingDocumentAction,
  state: MeetingCardState,
  meeting: { createdAt: string | Date; hiddenAt?: string | Date | null },
): MeetingDocumentDecision {
  const locked = meetingDocumentCardLock(action, state);
  if (!locked.ok) return locked;
  if (meetingRound(meeting.createdAt, state.events) === 'ENDED') {
    return { ok: false, status: 409, reason: 'ROUND_ENDED', code: 'MEETING_DOCUMENT_LOCKED', error: `O documento desta reunião é de uma negociação já encerrada e não pode ser ${documentVerb(action)}. Oculte a reunião com uma justificativa, se for preciso retirá-la.` };
  }
  if (meeting.hiddenAt && action === 'REMOVE') {
    return { ok: false, status: 409, reason: 'MEETING_HIDDEN', code: 'MEETING_DOCUMENT_LOCKED', error: 'Esta reunião está oculta e o documento fica preservado.' };
  }
  return { ok: true };
}
