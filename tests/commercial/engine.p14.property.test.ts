// Feature: fluxo-comercial-funil-dashboard, Property 14: Ajuste de valor nunca altera o valor original
/**
 * **Validates: Requirements 10.10**
 *
 * Partindo de um Card fechado (original 1000.00, final 900.00), qualquer sequência de Ajustes, Reaberturas, Cancelamentos,
 * idas e vindas e novos Fechamentos mantém o valor original congelado; cada Ajuste aceito grava anterior e novo e só muda o
 * valor final.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { arbActions, closedSim, run } from './support/arb-commercial';

describe('Property 14: Ajuste de valor nunca altera o valor original', () => {
  it('o valor original permanece o congelado na Conclusão da RP depois de qualquer sequência', () => {
    fc.assert(
      fc.property(arbActions, (actions) => {
        const initial = closedSim();
        const frozen = initial.snapshot.originalProposalValue;
        expect(frozen).toBe('1000.00');
        const { final, trace } = run(initial, actions);
        expect(final.snapshot.originalProposalValue).toBe(frozen);
        for (const { action, before, result } of trace) {
          expect(result.sim.snapshot.originalProposalValue).toBe(frozen);
          if (action.kind === 'adjust' && result.ok) {
            expect(result.events).toHaveLength(1);
            expect(result.events[0]).toMatchObject({ type: 'VALUE_ADJUSTED', valueBefore: before.snapshot.finalNegotiatedValue, valueAfter: action.value });
            expect(result.sim.snapshot.finalNegotiatedValue).toBe(action.value);
            expect(action.value).not.toBe(before.snapshot.finalNegotiatedValue);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
