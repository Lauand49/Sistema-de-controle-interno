// Feature: fluxo-comercial-funil-dashboard, Property 17: O histórico do valor negociado é completo e ordenado
/**
 * **Validates: Requirements 10.5, 10.6, 10.7, 10.11**
 *
 * Para qualquer sequência de Fechamento, Ajustes, Reaberturas e novos Fechamentos aceitos pelo motor, `buildValueHistory`
 * devolve exatamente um registro por mudança de valor, em ordem cronológica (mesmo recebendo os eventos embaralhados), com
 * valor anterior, valor novo, autor, data e justificativa não vazia (exceto o Fechamento sem diferença), e o último valor novo
 * é o `finalNegotiatedValue` do Card.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildValueHistory, type ValueHistoryEvent } from '@/lib/commercial/engine';
import { arbActions, arbRpWalk, closedSim, newSim, run, type Sim } from './support/arb-commercial';

const toHistoryEvents = (sim: Sim): ValueHistoryEvent[] => sim.log.map((item) => ({
  type: item.type, occurredAt: item.occurredAt, actorName: item.actorNameSnapshot,
  valueBefore: item.valueBefore, valueAfter: item.valueAfter, justification: item.justification,
}));
const MOVES = ['RP_CONCLUDED', 'CLOSED_WON', 'VALUE_ADJUSTED'];

function check(final: Sim, shuffled: ValueHistoryEvent[]) {
  const history = buildValueHistory(shuffled, final.snapshot.finalNegotiatedValue);
  const changes = toHistoryEvents(final).filter((item) => MOVES.includes(item.type));
  // Um registro por mudança, nada a mais e nada a menos, na ordem em que ocorreram.
  expect(history.entries).toEqual(changes);
  const times = history.entries.map((item) => item.occurredAt.getTime());
  expect(times).toEqual([...times].sort((a, b) => a - b));
  for (const entry of history.entries) {
    expect(entry.actorName).toBe('Ana');
    expect(entry.occurredAt).toBeInstanceOf(Date);
    if (entry.type === 'VALUE_ADJUSTED') {
      expect(entry.valueBefore).not.toBeNull();
      expect(entry.valueAfter).not.toBeNull();
      expect(entry.justification?.trim()).toBeTruthy();
    }
    if (entry.type === 'CLOSED_WON' && entry.valueBefore !== null && entry.valueAfter !== entry.valueBefore) {
      expect(entry.justification?.trim()).toBeTruthy(); // Fechamento com diferença exige justificativa (R10.5)
    }
  }
  const negotiated = history.entries.filter((item) => item.type !== 'RP_CONCLUDED');
  if (negotiated.length) expect(negotiated[negotiated.length - 1].valueAfter).toBe(final.snapshot.finalNegotiatedValue);
  else expect(final.snapshot.finalNegotiatedValue).toBeNull();
  expect(history.current).toBe(final.snapshot.finalNegotiatedValue);
  expect(history.original?.value ?? null).toBe(final.snapshot.originalProposalValue);
  // Cada valor anterior de um Ajuste é o valor vigente imediatamente antes dele.
  let current: string | null = null;
  for (const entry of negotiated) {
    if (entry.type === 'VALUE_ADJUSTED') expect(entry.valueBefore).toBe(current);
    current = entry.valueAfter;
  }
}

describe('Property 17: O histórico do valor negociado é completo e ordenado', () => {
  it('a partir de um Card fechado, com Ajustes, Reaberturas e novos Fechamentos', () => {
    fc.assert(
      fc.property(arbActions, fc.nat(), (actions, salt) => {
        const { final } = run(closedSim(), actions);
        const events = toHistoryEvents(final);
        const shuffled = [...events].sort((a, b) => ((a.occurredAt.getTime() * 31 + salt) % 7) - ((b.occurredAt.getTime() * 31 + salt) % 7));
        check(final, shuffled);
      }),
      { numRuns: 100 },
    );
  });

  it('a partir da RP, em idas e vindas, incluindo Cards que nunca fecharam', () => {
    fc.assert(
      fc.property(arbRpWalk, (actions) => {
        const { final } = run(newSim('rp', { planConfirmed: true }), actions);
        check(final, toHistoryEvents(final).reverse());
      }),
      { numRuns: 100 },
    );
  });
});
