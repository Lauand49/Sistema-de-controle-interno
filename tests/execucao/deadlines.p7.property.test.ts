// Feature: execucao-projetos, Property 7: Pendência aberta nunca atrasa o que ela afeta
// **Validates: Requirements 3.9, 3.11**
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  effectiveDayKey,
  isLate,
  pausesAffecting,
  type DeadlineTarget,
  type PauseInterval,
} from '@/lib/execucao/deadlines';
import { saoPauloDayKey } from '@/lib/dashboards/period';
import { arbDue, arbInstant, arbNow, arbPauses, arbStageOrder } from './support/arb-deadlines';

/** Situação do prazo como o chamador a calcula: pausas afetantes → Prazo_Efetivo → atraso. */
function late(target: DeadlineTarget, due: Date, pauses: PauseInterval[], now: Date): boolean {
  const affecting = pausesAffecting(target, pauses);
  const hasOpen = affecting.some((p) => p.endedAt === null);
  return isLate(effectiveDayKey(due, affecting, now), hasOpen, saoPauloDayKey(now));
}

describe('Property 7: pendência aberta nunca atrasa o que ela afeta', () => {
  it('prazo geral e prazos de etapas não concluídas de ordem >= p nunca estão atrasados', () => {
    fc.assert(
      fc.property(
        arbStageOrder, // p
        arbInstant, // início da pendência aberta
        arbPauses, // outras pausas (abertas ou fechadas)
        arbDue,
        arbNow,
        fc.nat({ max: 8 }), // deslocamento da etapa futura
        (p, start, others, due, now, delta) => {
          const open: PauseInterval = { startedAt: start, endedAt: null, stageOrder: p };
          const pauses = [open, ...others];

          expect(late({ kind: 'GENERAL' }, due, pauses, now)).toBe(false);
          expect(late({ kind: 'STAGE', order: p, completed: false }, due, pauses, now)).toBe(false);
          expect(
            late({ kind: 'STAGE', order: p + delta, completed: false }, due, pauses, now),
          ).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('etapa concluída não é afetada pela pendência aberta (prazo inalterado)', () => {
    fc.assert(
      fc.property(
        arbStageOrder,
        arbInstant,
        arbPauses,
        arbDue,
        arbNow,
        fc.nat({ max: 8 }),
        (p, start, others, due, now, delta) => {
          const open: PauseInterval = { startedAt: start, endedAt: null, stageOrder: p };
          const target: DeadlineTarget = { kind: 'STAGE', order: p + delta, completed: true };

          expect(pausesAffecting(target, [open])).toEqual([]);
          // Sem a pendência aberta, o resultado é idêntico.
          expect(late(target, due, [open, ...others], now)).toBe(late(target, due, others, now));
        },
      ),
      { numRuns: 100 },
    );
  });
});
