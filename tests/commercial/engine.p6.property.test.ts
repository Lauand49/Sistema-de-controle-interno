// Feature: fluxo-comercial-funil-dashboard, Property 6: Valor original é congelado uma única vez
/**
 * **Validates: Requirements 10.1, 10.10**
 *
 * Sequências aleatórias de idas e vindas por RP (para frente, para trás, por PERDIDO, por GANHO e Reabertura): o
 * `originalProposalValue` só é gravado na primeira saída da RP para uma Etapa posterior diferente de PERDIDO (ou, ainda
 * vazio, no Fechamento PERDIDO → GANHO), com um único
 * `RP_CONCLUDED` com o mesmo valor, e nunca mais muda.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { arbActions, arbRpWalk, arbStartStage, newSim, run, type Action, type Sim } from './support/arb-commercial';

function checkFreeze(initial: Sim, actions: Action[]) {
  const { final, trace } = run(initial, actions);
  let frozen: string | null = null;
  for (const { action, before, result } of trace) {
    const previous = before.snapshot.originalProposalValue;
    const next = result.sim.snapshot.originalProposalValue;
    if (previous !== null) {
      expect(next).toBe(previous); // nunca sobrescrito, nem por Ajuste, Reabertura ou nova saída da RP
    } else if (next !== null) {
      // Só na saída para frente da RP, para Etapa diferente de PERDIDO, com o valor informado na ação.
      expect(action.kind).toBe('move');
      if (action.kind !== 'move') return null;
      // Decisão aprovada: PERDIDO → GANHO é um Fechamento e congela o valor original ainda vazio (única outra entrada).
      const lostToWon = before.snapshot.stageType === 'PERDIDO' && result.sim.snapshot.stageType === 'GANHO';
      if (!lostToWon) {
        expect(before.snapshot.stageType).toBe('RP');
        expect(result.sim.snapshot.stageType).not.toBe('PERDIDO');
        expect(result.sim.snapshot.phaseOrder).toBeGreaterThan(before.snapshot.phaseOrder);
      }
      expect(next).toBe(action.original);
      expect(result.events.filter((item) => item.type === 'RP_CONCLUDED')).toHaveLength(1);
      frozen = next;
    } else {
      expect(result.events.some((item) => item.type === 'RP_CONCLUDED')).toBe(false);
    }
  }
  const concluded = final.log.filter((item) => item.type === 'RP_CONCLUDED');
  expect(concluded.length).toBeLessThanOrEqual(1);
  expect(final.snapshot.originalProposalValue).toBe(frozen);
  if (frozen !== null) expect(concluded[0].valueAfter).toBe(frozen);
  return frozen;
}

describe('Property 6: Valor original é congelado uma única vez', () => {
  it('sequências gerais: só congela na primeira saída da RP para frente (exceto PERDIDO), uma vez, e nunca é sobrescrito', () => {
    fc.assert(fc.property(arbStartStage, arbActions, (start, actions) => { checkFreeze(newSim(start), actions); }), { numRuns: 100 });
  });

  it('idas e vindas por RP (com plano confirmado): congela na primeira conclusão e nenhuma saída seguinte altera o valor', () => {
    let congelados = 0;
    fc.assert(
      fc.property(arbRpWalk, (actions) => { if (checkFreeze(newSim('rp', { planConfirmed: true }), actions) !== null) congelados++; }),
      { numRuns: 100 },
    );
    expect(congelados).toBeGreaterThan(10); // o gerador realmente exercita o congelamento
  });
});
