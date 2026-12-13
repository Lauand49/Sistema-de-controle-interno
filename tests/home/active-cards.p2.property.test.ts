// Feature: home-paineis-demo, Property 2: Cards ativos só contam etapas abertas
/**
 * **Validates: Requirements 1.2, 1.3**
 *
 * Para qualquer funil gerado, `countActiveCards` é o número de Cards sem `cancelledAt` em Etapas não finais cujo
 * Tipo_Efetivo não é ganho nem perdido. Em Etapa NAO_CLASSIFICADA o tipo vem do oráculo legado
 * (`tests/funnel/support/legacy-funnel-gate.ts`, `phaseKind` por nome), independente do código de produção.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { countActiveCards, effectiveKind, isOpenPhase } from '@/lib/home/active-cards';
import { STAGE_TYPES, type StageType } from '@/lib/stage-type';
import { phaseKind as legacyPhaseKind } from '../funnel/support/legacy-funnel-gate';

const CLASSIFIED_KIND: Record<Exclude<StageType, 'NAO_CLASSIFICADA'>, string> = {
  REUNIAO_MARCADA: 'reuniao',
  RD: 'diagnostico',
  RP: 'proposta',
  GANHO: 'ganho',
  PERDIDO: 'perdido',
  OUTRA: 'other',
};

const arbName = fc.oneof(
  fc.constantFrom(
    'Reunião marcada',
    'Diagnóstico',
    'Proposta',
    'Fechado/Ganho',
    'Ganho',
    'Perdido',
    'Negócio fechado',
    'Contato inicial',
    'PROPOSTA ENVIADA',
    'Diagnostico técnico',
    'Backlog',
  ),
  fc.string({ maxLength: 12 }),
);
const arbStageType = fc.constantFrom(...STAGE_TYPES);
const arbCard = fc.record({ cancelledAt: fc.option(fc.constant(new Date('2026-10-01T12:00:00Z')), { nil: null }) });
const arbPhase = fc.record({
  name: arbName,
  stageType: arbStageType,
  isFinal: fc.boolean(),
  cards: fc.array(arbCard, { maxLength: 6 }),
});

function oracleKind(phase: { name: string; stageType: StageType }): string {
  return phase.stageType === 'NAO_CLASSIFICADA' ? legacyPhaseKind(phase.name) : CLASSIFIED_KIND[phase.stageType];
}

describe('Property 2: Cards ativos só contam etapas abertas', () => {
  it('conta só Cards não cancelados em Etapas abertas; NAO_CLASSIFICADA segue o nome (oráculo legado)', () => {
    fc.assert(
      fc.property(fc.array(arbPhase, { maxLength: 8 }), (phases) => {
        let expected = 0;
        for (const phase of phases) {
          const kind = oracleKind(phase);
          expect(effectiveKind(phase)).toBe(kind);
          const open = !phase.isFinal && kind !== 'ganho' && kind !== 'perdido';
          expect(isOpenPhase(phase)).toBe(open);
          if (open) expected += phase.cards.filter((c) => c.cancelledAt === null).length;
        }
        expect(countActiveCards(phases)).toBe(expected);
      }),
      { numRuns: 100 },
    );
  });
});
