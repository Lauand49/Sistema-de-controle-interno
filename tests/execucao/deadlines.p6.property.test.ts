// Feature: execucao-projetos, Property 6
// Prazo efetivo é monotônico e não conta pausas sobrepostas duas vezes.
// **Validates: Requirements 3.8, 3.10**
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dueDayKey } from '@/lib/dashboards/period';
import { effectiveDayKey, pausedDays } from '@/lib/execucao/deadlines';
import { arbDue, arbNow, arbPauseInterval, arbPauses } from './support/arb-deadlines';

describe('Feature: execucao-projetos, Property 6', () => {
  it('o prazo efetivo nunca é anterior ao prazo vigente', () => {
    fc.assert(
      fc.property(arbDue, arbPauses, arbNow, (due, pauses, now) => {
        expect(effectiveDayKey(due, pauses, now) >= dueDayKey(due)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('abrir uma nova pausa nunca reduz o prazo efetivo', () => {
    fc.assert(
      fc.property(arbDue, arbPauses, arbPauseInterval, arbNow, (due, pauses, extra, now) => {
        const before = effectiveDayKey(due, pauses, now);
        const after = effectiveDayKey(due, [...pauses, extra], now);
        expect(after >= before).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('aumentar a duração de uma pausa nunca reduz o prazo efetivo', () => {
    fc.assert(
      fc.property(
        arbDue,
        arbPauses,
        arbPauseInterval,
        fc.integer({ min: 0, max: 30 * 86_400_000 }),
        arbNow,
        (due, others, pause, growMs, now) => {
          const grown = {
            ...pause,
            endedAt: new Date((pause.endedAt ?? now).getTime() + growMs),
          };
          const before = effectiveDayKey(due, [...others, pause], now);
          const after = effectiveDayKey(due, [...others, grown], now);
          expect(after >= before).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('pausas sobrepostas contam a união dos dias, não a soma', () => {
    fc.assert(
      fc.property(arbPauses, arbNow, (pauses, now) => {
        const union = pausedDays(pauses, now);
        const sum = pauses.reduce((acc, p) => acc + pausedDays([p], now), 0);
        expect(union).toBeLessThanOrEqual(sum);
        // Duplicar as pausas (sobreposição total) não muda nada.
        expect(pausedDays([...pauses, ...pauses], now)).toBe(union);
        // A ordem das pausas é irrelevante.
        expect(pausedDays([...pauses].reverse(), now)).toBe(union);
      }),
      { numRuns: 100 },
    );
  });

  it('uma pausa contida em outra não acrescenta dias', () => {
    fc.assert(
      fc.property(arbPauseInterval, arbNow, fc.nat(100), fc.nat(100), (outer, now, a, b) => {
        const start = outer.startedAt.getTime();
        const end = (outer.endedAt ?? now).getTime();
        fc.pre(end > start);
        const lo = start + Math.floor(((end - start) * Math.min(a, b)) / 100);
        const hi = start + Math.floor(((end - start) * Math.max(a, b)) / 100);
        const inner = { ...outer, startedAt: new Date(lo), endedAt: new Date(hi) };
        expect(pausedDays([outer, inner], now)).toBe(pausedDays([outer], now));
      }),
      { numRuns: 100 },
    );
  });
});
