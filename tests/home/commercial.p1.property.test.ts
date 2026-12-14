// Feature: home-paineis-demo, Property 1: Home e painel concordam
/**
 * **Validates: Requirements 1.1**
 *
 * Para quaisquer linhas agregadas e qualquer período, os números comerciais da Home são iguais aos de
 * `calculateCommercialMetrics`, a função do painel de Negócios.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { calculateCommercialMetrics, type CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';
import { periodWindow, PERIODS } from '@/lib/dashboards/period';
import { homeCommercial } from '@/lib/home/commercial';

const arbNow = fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2027, 0, 1) }).map((ms) => new Date(ms));
const arbDate = fc.integer({ min: Date.UTC(2025, 6, 1), max: Date.UTC(2027, 0, 1) }).map((ms) => new Date(ms));
const arbCard = fc.constantFrom('c1', 'c2', 'c3', 'c4', 'c5', 'c6');
const arbRow = fc.record({ cardId: arbCard, occurredAt: arbDate });
const arbRows: fc.Arbitrary<CommercialAggregateRows> = fc.record({
  closings: fc.array(arbRow, { maxLength: 10 }),
  losses: fc.array(arbRow, { maxLength: 10 }),
  proposals: fc.array(
    fc.record({ cardId: arbCard, occurredAt: arbDate, toStageType: fc.constantFrom('GANHO', 'OUTRA', 'PERDIDO', null) }),
    { maxLength: 10 },
  ),
  reversals: fc.array(
    fc.record({ type: fc.constantFrom('REOPENED' as const, 'CANCELLED' as const), occurredAt: arbDate, count: fc.integer({ min: 1, max: 3 }) }),
    { maxLength: 6 },
  ),
  proposalsOpenNow: fc.nat({ max: 50 }),
});

describe('Property 1: Home e painel concordam', () => {
  it('propostas em aberto, concluídas, ganhos e perdidos são os do painel', () => {
    fc.assert(
      fc.property(arbRows, fc.constantFrom(...PERIODS), arbNow, (rows, periodo, now) => {
        const period = periodWindow(periodo, now);
        const panel = calculateCommercialMetrics({ rows, period });
        expect(homeCommercial(rows, period)).toEqual({
          proposalsOpen: panel.proposalsOpenNow,
          proposalsConcluded: panel.proposalsCompleted,
          won: panel.wins,
          lost: panel.lost,
        });
      }),
      { numRuns: 100 },
    );
  });
});
