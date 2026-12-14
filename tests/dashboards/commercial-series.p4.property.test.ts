// Feature: home-paineis-demo, Property 4: Série semanal soma o total
/**
 * **Validates: Requirements 3.4**
 *
 * Para qualquer conjunto de eventos e período com início, a soma de `wonSeries` é igual a `wins` de
 * `calculateCommercialMetrics` no mesmo período, e as semanas são contíguas e sem sobreposição: a primeira começa
 * no primeiro dia do período, cada uma começa 7 dias depois da anterior e a última contém o Dia_Referencia.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { calculateCommercialMetrics, type CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';
import { buildWonSeries } from '@/lib/dashboards/commercial-series';
import { addDays, periodWindow, saoPauloDayKey } from '@/lib/dashboards/period';

const DAY = 24 * 60 * 60 * 1000;
const arbNow = fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2027, 11, 31) }).map((ms) => new Date(ms));
const arbPeriodo = fc.constantFrom('7d' as const, '30d' as const, '90d' as const);
/** Deslocamento em relação a `now`: maior parte dentro de 90 dias, alguns antes do período e alguns no futuro. */
const arbOffset = fc.integer({ min: -100 * DAY, max: 2 * DAY });
const arbClosings = fc.array(
  fc.record({ cardId: fc.constantFrom('c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'), offset: arbOffset }),
  { maxLength: 16 },
);

const rowsOf = (now: Date, closings: { cardId: string; offset: number }[]): CommercialAggregateRows => ({
  closings: closings.map((c) => ({ cardId: c.cardId, occurredAt: new Date(now.getTime() + c.offset) })),
  losses: [],
  proposals: [],
  reversals: [],
  proposalsOpenNow: 0,
});

describe('Property 4: Série semanal soma o total', () => {
  it('soma = wins; semanas contíguas, de 7 dias, do início do período ao Dia_Referencia', () => {
    fc.assert(
      fc.property(arbNow, arbPeriodo, arbClosings, (now, periodo, closings) => {
        const period = periodWindow(periodo, now);
        const rows = rowsOf(now, closings);
        const { wins } = calculateCommercialMetrics({ rows, period });
        const series = buildWonSeries(rows, period);
        if (wins === 0) {
          expect(series).toBeNull();
          return;
        }
        expect(series).not.toBeNull();
        const weeks = series!;
        expect(weeks.reduce((s, w) => s + w.count, 0)).toBe(wins);
        expect(weeks.every((w) => Number.isInteger(w.count) && w.count >= 0)).toBe(true);
        const firstDay = saoPauloDayKey(period.from!);
        const today = saoPauloDayKey(now);
        expect(weeks[0].weekStart).toBe(firstDay);
        for (let i = 1; i < weeks.length; i++) expect(weeks[i].weekStart).toBe(addDays(weeks[i - 1].weekStart, 7));
        const last = weeks[weeks.length - 1].weekStart;
        expect(last <= today && today < addDays(last, 7)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('período "tudo" omite a série', () => {
    fc.assert(
      fc.property(arbNow, arbClosings, (now, closings) => {
        expect(buildWonSeries(rowsOf(now, closings), periodWindow('tudo', now))).toBeNull();
      }),
      { numRuns: 100 },
    );
  });
});
