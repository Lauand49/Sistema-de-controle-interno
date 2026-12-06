/** Geradores fast-check para os testes de `lib/execucao/deadlines.ts`. */
import fc from 'fast-check';
import type { PauseInterval } from '@/lib/execucao/deadlines';

const MIN_MS = Date.UTC(2025, 0, 1);
const MAX_MS = Date.UTC(2027, 11, 31);

/** Instante qualquer (inteiro em ms), em 2025–2027. */
export const arbInstant = fc.integer({ min: MIN_MS, max: MAX_MS }).map((ms) => new Date(ms));

/** "Agora" da avaliação. */
export const arbNow: fc.Arbitrary<Date> = arbInstant;

/** Prazo gravado: meia-noite UTC de um dia (como a API grava 'AAAA-MM-DD'). */
export const arbDue: fc.Arbitrary<Date> = fc
  .integer({ min: Math.floor(MIN_MS / 86_400_000), max: Math.floor(MAX_MS / 86_400_000) })
  .map((days) => new Date(days * 86_400_000));

export const arbStageOrder: fc.Arbitrary<number> = fc.integer({ min: 1, max: 8 });

/** Pausa com início, fim opcional (aberta quando null) e ordem da etapa. */
export const arbPauseInterval: fc.Arbitrary<PauseInterval> = fc
  .tuple(
    fc.integer({ min: MIN_MS, max: MAX_MS }),
    fc.option(fc.integer({ min: 0, max: 60 * 86_400_000 }), { nil: null }),
    arbStageOrder,
  )
  .map(([start, duration, stageOrder]) => ({
    startedAt: new Date(start),
    endedAt: duration === null ? null : new Date(start + duration),
    stageOrder,
  }));

export const arbPauses: fc.Arbitrary<PauseInterval[]> = fc.array(arbPauseInterval, { maxLength: 8 });
