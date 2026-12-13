/**
 * Próximas reuniões da Home (puro e isomórfico, Req. 2.1).
 *
 * Proxima_Reuniao: `CardMeeting` não oculta, sem `heldAt`, com `scheduledAt` entre agora e `days` dias depois
 * (limites inclusos). Ordem crescente de `scheduledAt` (empate pelo id, para ser estável), no máximo `limit`.
 */
export const UPCOMING_MEETING_DAYS = 14;
export const UPCOMING_MEETING_LIMIT = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface MeetingLike {
  id: string;
  scheduledAt: Date | null;
  heldAt: Date | null;
  hiddenAt: Date | null;
}

export function upcomingWindowEnd(now: Date, days: number = UPCOMING_MEETING_DAYS): Date {
  return new Date(now.getTime() + days * DAY_MS);
}

export function selectUpcomingMeetings<M extends MeetingLike>(
  meetings: readonly M[],
  now: Date,
  opts: { days?: number; limit?: number } = {},
): (M & { scheduledAt: Date })[] {
  const days = opts.days ?? UPCOMING_MEETING_DAYS;
  const limit = opts.limit ?? UPCOMING_MEETING_LIMIT;
  const from = now.getTime();
  const to = upcomingWindowEnd(now, days).getTime();
  return meetings
    .filter((m): m is M & { scheduledAt: Date } => {
      if (m.hiddenAt !== null || m.heldAt !== null || m.scheduledAt === null) return false;
      const t = m.scheduledAt.getTime();
      return t >= from && t <= to;
    })
    .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, Math.max(0, limit));
}
