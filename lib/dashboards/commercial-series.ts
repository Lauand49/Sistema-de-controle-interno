/**
 * Série semanal de ganhos comerciais do painel de Negócios (R3.3 a R3.5). Puro e isomórfico.
 *
 * Usa as MESMAS linhas de `loadCommercialAggregates` que `calculateCommercialMetrics`: um ponto por Card em
 * Ganho_Vigente, no Primeiro_Fechamento (o `CLOSED_WON` mais antigo). Assim a soma das semanas é igual a `wins` do
 * mesmo período. As semanas começam no primeiro dia do período (dia civil em America/Sao_Paulo), têm 7 dias cada e
 * a última termina no Dia_Referencia (pode ser parcial). Período "tudo" não tem início e não há ganhos → `null`.
 */
import { addDays, inWindow, saoPauloDayKey, type PeriodWindow } from './period';
import type { CommercialClosingRow } from './commercial-metrics';

export interface WonWeek {
  /** Primeiro dia da semana, 'AAAA-MM-DD'. */
  weekStart: string;
  count: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dias entre duas chaves 'AAAA-MM-DD' (b − a). */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

export function buildWonSeries(
  rows: { closings: readonly CommercialClosingRow[] },
  period: PeriodWindow,
): WonWeek[] | null {
  if (period.from === null) return null;
  const firstDay = saoPauloDayKey(period.from);
  const lastDay = saoPauloDayKey(period.to);
  const totalDays = daysBetween(firstDay, lastDay) + 1;
  if (totalDays <= 0) return null;

  // Primeiro_Fechamento por Card (mesma regra de `countCardsByPick(..., 'earliest')`).
  const earliest = new Map<string, number>();
  for (const row of rows.closings) {
    const t = row.occurredAt.getTime();
    const current = earliest.get(row.cardId);
    if (current === undefined || t < current) earliest.set(row.cardId, t);
  }

  const weeks: WonWeek[] = Array.from({ length: Math.ceil(totalDays / 7) }, (_, i) => ({
    weekStart: addDays(firstDay, 7 * i),
    count: 0,
  }));
  let total = 0;
  for (const t of earliest.values()) {
    const instant = new Date(t);
    if (!inWindow(instant, period)) continue;
    const index = Math.floor(daysBetween(firstDay, saoPauloDayKey(instant)) / 7);
    weeks[Math.min(Math.max(index, 0), weeks.length - 1)].count += 1;
    total += 1;
  }
  return total === 0 ? null : weeks;
}
