// Feature: fluxo-comercial-funil-dashboard, Property 12: Contagens do painel não se sobrepõem
/**
 * **Validates: Requirements 15.2, 15.4, 15.5**
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { calculateCommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { periodWindow } from '@/lib/dashboards/period';

const NOW = new Date('2026-09-29T15:00:00.000Z');
const arbDate = fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2026, 11, 31) }).map((ms) => new Date(ms));
const arbCard = fc.constantFrom('c1', 'c2', 'c3', 'c4', 'c5');
const arbPeriod = fc.constantFrom(...(['7d', '30d', '90d', 'tudo'] as const));
const arbRow = fc.record({ cardId: arbCard, occurredAt: arbDate });
const arbProposal = fc.record({
  cardId: arbCard,
  occurredAt: arbDate,
  toStageType: fc.constantFrom('GANHO', 'OUTRA', 'PERDIDO', null),
});

describe('Property 12: Contagens do painel não se sobrepõem', () => {
  it('ganhos, perdidos e propostas contam cada Card no máximo uma vez, e nunca a saída para PERDIDO', () => {
    fc.assert(
      fc.property(fc.array(arbRow), fc.array(arbRow), fc.array(arbProposal), arbPeriod, (closings, losses, proposals, periodo) => {
        const period = periodWindow(periodo, NOW);
        const r = calculateCommercialMetrics({
          rows: { closings, losses, proposals, reversals: [], proposalsOpenNow: 0 },
          period,
        });
        const cards = (rows: readonly { cardId: string }[]) => new Set(rows.map((x) => x.cardId)).size;
        expect(r.wins).toBeLessThanOrEqual(cards(closings));
        expect(r.lost).toBeLessThanOrEqual(cards(losses));
        const eligible = proposals.filter((p) => p.toStageType !== 'PERDIDO');
        expect(r.proposalsCompleted).toBeLessThanOrEqual(cards(eligible));

        // Duplicar as linhas (mesmo Card, mesmas datas) não muda nenhum número.
        const again = calculateCommercialMetrics({
          rows: { closings: [...closings, ...closings], losses: [...losses, ...losses], proposals: [...proposals, ...proposals], reversals: [], proposalsOpenNow: 0 },
          period,
        });
        expect(again).toEqual(r);

        // Só saídas para PERDIDO: nenhuma proposta concluída.
        const onlyLost = calculateCommercialMetrics({
          rows: { closings: [], losses: [], proposals: proposals.map((p) => ({ ...p, toStageType: 'PERDIDO' })), reversals: [], proposalsOpenNow: 0 },
          period,
        });
        expect(onlyLost.proposalsCompleted).toBe(0);
      }),
      { numRuns: 100 },
    );
  });

  it('um Card fechado várias vezes conta uma vez só, pelo primeiro fechamento', () => {
    fc.assert(
      fc.property(fc.array(arbDate, { minLength: 1, maxLength: 6 }), arbPeriod, (dates, periodo) => {
        const period = periodWindow(periodo, NOW);
        const r = calculateCommercialMetrics({
          rows: { closings: dates.map((occurredAt) => ({ cardId: 'x', occurredAt })), losses: [], proposals: [], reversals: [], proposalsOpenNow: 0 },
          period,
        });
        const first = new Date(Math.min(...dates.map((x) => x.getTime())));
        const inside = (period.from === null || period.from <= first) && first <= period.to;
        expect(r.wins).toBe(inside ? 1 : 0);
      }),
      { numRuns: 100 },
    );
  });
});
