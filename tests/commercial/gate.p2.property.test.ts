// Feature: fluxo-comercial-funil-dashboard, Property 2: stageType nunca é lido por nome fora da compatibilidade
/**
 * Property 2: para toda Etapa com `stageType ≠ NAO_CLASSIFICADA`, renomear a Etapa (qualquer string, inclusive
 * vazia ou em outro idioma) não altera `computeTransition` nem a decisão de anexo por Etapa. O nome só aparece
 * como rótulo de exibição (`diagnostic.phase.name`), que é normalizado antes de comparar.
 *
 * Escopo: gate e anexo. A decisão de extração por IA (`canExtractProposal`, D-70) é coberta em
 * `extraction-eligibility.p2.property.test.ts`.
 * **Validates: Requirements 1.5, 1.9**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { computeTransition, type TransitionRequirements } from '@/lib/funnel-gate';
import { canAttachProposal } from '@/lib/card-attachment';
import { CLASSIFIED_TYPES, arbClassifiedFunnelTypes, arbFactsOrSatisfied, arbMoneyText, arbPhaseName, buildPhases } from './support/arb-gate';

/** O nome da Etapa de diagnóstico é só rótulo de exibição: fora dele o resultado deve ser idêntico. */
const withoutDisplayNames = (result: TransitionRequirements) => ({
  ...result,
  diagnostic: { ...result.diagnostic, phase: result.diagnostic.phase ? { id: result.diagnostic.phase.id } : null },
});

describe('Property 2: stageType nunca é lido por nome fora da compatibilidade', () => {
  it('renomear Etapas classificadas (qualquer string) não altera computeTransition, para todo par origem/destino', () => {
    fc.assert(
      fc.property(
        arbClassifiedFunnelTypes,
        fc.array(arbPhaseName, { minLength: 9, maxLength: 9 }),
        fc.array(arbPhaseName, { minLength: 9, maxLength: 9 }),
        arbFactsOrSatisfied,
        fc.boolean(),
        fc.option(arbMoneyText, { nil: undefined }),
        (types, namesA, namesB, facts, hasAttachment, originalProposalValue) => {
          const phasesA = buildPhases(types, namesA);
          const phasesB = buildPhases(types, namesB);
          for (let from = 0; from < types.length; from += 1) {
            for (let to = 0; to < types.length; to += 1) {
              const run = (phases: typeof phasesA) =>
                computeTransition({ phases, source: phases[from], target: phases[to], values: {}, hasAttachment, facts, originalProposalValue });
              expect(withoutDisplayNames(run(phasesA))).toEqual(withoutDisplayNames(run(phasesB)));
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('nomes que o código antigo reconhecia ("Diagnóstico", "Proposta", "Perdido"...) em Etapa OUTRA não criam regra', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('Diagnóstico', 'Pré-diagnóstico', 'Proposta', 'Proposta revisada', 'Fechado/Ganho', 'Perdido', 'Reunião'),
        arbFactsOrSatisfied,
        (trapName, facts) => {
          // [Reunião marcada, OUTRA (nome-armadilha), RD, RP, Ganho, Perdido]: OUTRA não é RD, RP nem fim de funil.
          const types = ['REUNIAO_MARCADA', 'OUTRA', 'RD', 'RP', 'GANHO', 'PERDIDO'] as const;
          const plain = buildPhases(types, ['a', 'b', 'c', 'd', 'e', 'f']);
          const trapped = buildPhases(types, ['a', trapName, 'c', 'd', 'e', 'f']);
          for (let from = 0; from < types.length; from += 1) {
            for (let to = 0; to < types.length; to += 1) {
              const run = (phases: typeof plain) =>
                computeTransition({ phases, source: phases[from], target: phases[to], values: {}, hasAttachment: true, facts });
              expect(withoutDisplayNames(run(trapped))).toEqual(withoutDisplayNames(run(plain)));
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('a decisão de anexo da proposta por Etapa classificada só depende do tipo, não do nome', () => {
    fc.assert(
      fc.property(fc.constantFrom(...CLASSIFIED_TYPES), arbPhaseName, arbPhaseName, fc.boolean(), (stageType, nameA, nameB, gainCurrent) => {
        const expected = gainCurrent || stageType === 'RP';
        expect(canAttachProposal(stageType, nameA, gainCurrent)).toBe(expected);
        expect(canAttachProposal(stageType, nameB, gainCurrent)).toBe(expected);
      }),
      { numRuns: 100 },
    );
  });

  it('compatibilidade: só Etapa sem classificação continua decidida pelo nome', () => {
    expect(canAttachProposal(undefined, 'Proposta')).toBe(true);
    expect(canAttachProposal('NAO_CLASSIFICADA', 'Proposta comercial')).toBe(true);
    expect(canAttachProposal('NAO_CLASSIFICADA', 'Orçamento')).toBe(false);
    expect(canAttachProposal('OUTRA', 'Proposta')).toBe(false);
    expect(canAttachProposal('RD', 'Proposta')).toBe(false);
  });
});
