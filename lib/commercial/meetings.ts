import type { HiddenMeetingSnapshotDTO, MeetingType } from '@/lib/commercial/types';
import type { StageType } from '@/lib/stage-type';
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

export type MeetingWindowResult = { ok: true } | { ok: false; error: string };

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
    return { ok: false, error: `A reunião ${type} só pode ser marcada como realizada na etapa correspondente.` };
  }
  if (state.scheduled && !schedulingStages[type].includes(stageType)) {
    return { ok: false, error: `A reunião ${type} só pode ser agendada antes ou durante a etapa correspondente.` };
  }
  return { ok: true };
}

export type HideMeetingDecision =
  | { ok: true; alreadyHidden: true }
  | { ok: true; alreadyHidden: false; hiddenReason: string; snapshot: HiddenMeetingSnapshotDTO }
  | { ok: false; error: string };

export function decideHideMeeting(
  meeting: MeetingFact & { id: string },
  cardHasClosing: boolean,
  justification: string,
): HideMeetingDecision {
  if (meeting.hiddenAt) return { ok: true, alreadyHidden: true };
  if (!cardHasClosing) return { ok: false, error: 'A reunião só pode ser ocultada após o fechamento do Card.' };
  const justificationError = validateJustification(justification);
  if (justificationError) return { ok: false, error: justificationError };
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
