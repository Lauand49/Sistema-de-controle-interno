/**
 * Prazos de projeto: pausas por pendência do cliente, Prazo_Efetivo e atraso (puro, sem Prisma).
 *
 * Todas as contas são por dia civil em America/Sao_Paulo, reaproveitando `lib/dashboards/period.ts`
 * (`dueDayKey`, `saoPauloDayKey`, `addDays`); nada de fuso é reimplementado aqui.
 *
 * Regras (D-13, R3.8 a R3.11):
 * - Uma pendência aberta na etapa de ordem p afeta o prazo geral, o da própria etapa e os das etapas
 *   futuras (ordem >= p) ainda não concluídas. Etapas concluídas nunca mudam.
 * - Prazo_Efetivo = Prazo_Vigente + dias civis pausados. O Prazo_Original e o Prazo_Vigente nunca são
 *   alterados por este módulo (as funções só devolvem valores derivados).
 * - Pendências sobrepostas contam a união dos dias, não a soma.
 * - Enquanto houver pausa aberta afetando o prazo, ele não é considerado atrasado.
 *
 * Limitação conhecida (P-10): uma pausa menor que um dia civil (início e fim no mesmo dia em
 * São Paulo) conta zero dias. Cada pausa conta os dias [dia do início, dia do fim).
 */

import { addDays, dueDayKey, saoPauloDayKey } from '@/lib/dashboards/period';

export interface PauseInterval {
  startedAt: Date;
  /** null = pausa ainda aberta (usa `now` como fim provisório). */
  endedAt: Date | null;
  /** Ordem da etapa em que a pendência foi aberta. */
  stageOrder: number;
}

export type DeadlineTarget =
  | { kind: 'GENERAL' }
  | { kind: 'STAGE'; order: number; completed: boolean };

/**
 * Pausas que afetam um prazo: o geral é afetado por todas; uma etapa não concluída é afetada pelas
 * pendências abertas em etapa de ordem <= à sua; etapa concluída não é afetada por nenhuma.
 */
export function pausesAffecting(
  target: DeadlineTarget,
  pendencies: readonly PauseInterval[],
): PauseInterval[] {
  if (target.kind === 'GENERAL') return [...pendencies];
  if (target.completed) return [];
  return pendencies.filter((p) => p.stageOrder <= target.order);
}

/** 'AAAA-MM-DD' → número de dias desde a época (aritmética em UTC, sem fuso). */
function dayNumber(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/**
 * Dias civis pausados: união dos intervalos [dia do início, dia do fim) em America/Sao_Paulo, de modo
 * que pendências sobrepostas não contem o mesmo dia duas vezes. Pausa aberta usa `now` como fim.
 */
export function pausedDays(pauses: readonly PauseInterval[], now: Date): number {
  const ranges: Array<[number, number]> = [];
  for (const p of pauses) {
    const start = dayNumber(saoPauloDayKey(p.startedAt));
    const end = dayNumber(saoPauloDayKey(p.endedAt ?? now));
    if (end > start) ranges.push([start, end]);
  }
  ranges.sort((a, b) => a[0] - b[0]);

  let total = 0;
  let curStart = 0;
  let curEnd = 0;
  let open = false;
  for (const [s, e] of ranges) {
    if (!open) {
      curStart = s;
      curEnd = e;
      open = true;
    } else if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  if (open) total += curEnd - curStart;
  return total;
}

/** Prazo_Efetivo = Prazo_Vigente + dias pausados (chave 'AAAA-MM-DD'). Não altera nenhum prazo gravado. */
export function effectiveDayKey(
  currentDue: Date,
  pauses: readonly PauseInterval[],
  now: Date,
): string {
  return addDays(dueDayKey(currentDue), pausedDays(pauses, now));
}

/** Atrasado: não há pausa aberta afetando o prazo e Prazo_Efetivo < hoje (R3.9). */
export function isLate(effectiveKey: string, hasOpenPause: boolean, todayKey: string): boolean {
  if (hasOpenPause) return false;
  return effectiveKey < todayKey;
}
