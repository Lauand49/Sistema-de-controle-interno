// Feature: fluxo-comercial-funil-dashboard, Property 4: RD e RP nunca são puláveis
/**
 * Property 4: exceto a exceção documentada da precificação, para todo par origem/destino em que a origem é
 * anterior a uma Etapa RD (ou RP) existente e o destino é posterior a ela (e não é PERDIDO, que dispensa os
 * requisitos), e o Card não tem `createdDirectlyInRp`, `computeTransition` nunca devolve `ready: true`.
 * **Validates: Requirements 5.6, 7.3**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { computeTransition } from '@/lib/funnel-gate';
import type { StageType } from '@/lib/stage-type';
import { arbClassifiedFunnelTypes, arbFactsOrSatisfied, arbMoneyText, arbPhaseName, buildPhases, facts, satisfiedFacts } from './support/arb-gate';

/** Pares (origem, destino) que pulam a Etapa do tipo dado, escolhidos só pela ordem das Etapas. */
function skippingPairs(types: readonly StageType[], skipped: 'RD' | 'RP'): [number, number][] {
  const middle = types.indexOf(skipped);
  const pairs: [number, number][] = [];
  if (middle < 0) return pairs;
  for (let from = 0; from < middle; from += 1) {
    for (let to = middle + 1; to < types.length; to += 1) {
      if (types[to] !== 'PERDIDO') pairs.push([from, to]);
    }
  }
  return pairs;
}

function checkNeverReady(skipped: 'RD' | 'RP') {
  let examined = 0;
  fc.assert(
    fc.property(
      arbClassifiedFunnelTypes,
      fc.array(arbPhaseName, { minLength: 9, maxLength: 9 }),
      arbFactsOrSatisfied,
      fc.boolean(),
      fc.option(arbMoneyText, { nil: undefined }),
      (types, names, randomFacts, hasAttachment, originalProposalValue) => {
        const phases = buildPhases(types, names);
        const cardFacts = { ...randomFacts, createdDirectlyInRp: false };
        for (const [from, to] of skippingPairs(types, skipped)) {
          examined += 1;
          const result = computeTransition({
            phases, source: phases[from], target: phases[to], values: {}, hasAttachment, facts: cardFacts, originalProposalValue,
          });
          expect(result.ready, `${types[from]} → ${types[to]} pulando ${skipped}`).toBe(false);
          // O gate informa a primeira Etapa pulada; saltar RD e RP juntos cita a RD.
          const rdAlsoSkipped = skipped === 'RP' && skippingPairs(types, 'RD').some(([a, b]) => a === from && b === to);
          expect(result.missingFields.map((field) => field.name)).toContain(rdAlsoSkipped ? 'skipped-RD' : `skipped-${skipped}`);
        }
      },
    ),
    { numRuns: 100 },
  );
  // Evita uma prova vazia: pelo menos alguns funis gerados têm o par origem/destino que pula a Etapa.
  expect(examined).toBeGreaterThan(20);
}

describe('Property 4: RD e RP nunca são puláveis', () => {
  it('nenhum movimento que pule a RD fica pronto, com fatos aleatórios ou todos atendidos', () => {
    checkNeverReady('RD');
  });

  it('nenhum movimento que pule a RP fica pronto, com fatos aleatórios ou todos atendidos', () => {
    checkNeverReady('RP');
  });

  it('a mensagem de pendência é em português e cita a Etapa que faltou', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
    const rd = computeTransition({ phases, source: phases[0], target: phases[2], values: {}, hasAttachment: false, facts: satisfiedFacts() });
    expect(rd.missingFields.find((field) => field.name === 'skipped-RD')?.label).toBe('O Card precisa passar pela etapa RD');
    const rp = computeTransition({ phases, source: phases[1], target: phases[3], values: {}, hasAttachment: false, facts: satisfiedFacts() });
    expect(rp.missingFields.find((field) => field.name === 'skipped-RP')?.label).toBe('O Card precisa passar pela etapa RP');
  });

  it('exceção documentada: Card criado direto na RP não é barrado por não ter passado pela RD', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
    const direct = computeTransition({ phases, source: phases[0], target: phases[2], values: {}, hasAttachment: false, facts: facts({ createdDirectlyInRp: true }) });
    expect(direct.missingFields.map((field) => field.name)).not.toContain('skipped-RD');
    const regular = computeTransition({ phases, source: phases[0], target: phases[2], values: {}, hasAttachment: false, facts: facts({ createdDirectlyInRp: false }) });
    expect(regular.missingFields.map((field) => field.name)).toContain('skipped-RD');
  });

  it('a exceção vale só para a RD: pular a RP continua recusado mesmo com createdDirectlyInRp', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
    const result = computeTransition({
      phases, source: phases[1], target: phases[3], values: {}, hasAttachment: true, facts: satisfiedFacts({ createdDirectlyInRp: true }),
    });
    expect(result.ready).toBe(false);
    expect(result.missingFields.map((field) => field.name)).toContain('skipped-RP');
  });

  it('PERDIDO e movimento para trás dispensam a regra (R5.7, R7.4)', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
    expect(computeTransition({ phases, source: phases[0], target: phases[4], values: {}, hasAttachment: false, facts: facts() }).ready).toBe(true);
    expect(computeTransition({ phases, source: phases[2], target: phases[0], values: {}, hasAttachment: false, facts: facts() }).ready).toBe(true);
  });
});
