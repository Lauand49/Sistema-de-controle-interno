// Feature: fluxo-comercial-funil-dashboard, Property 9: Idempotência da Movimentação
/**
 * **Validates: Requirements 3.6, 11.2**
 *
 * Repetir a mesma Movimentação (mesmo destino, Card já nele) nunca cria evento nem muda o estado, e nenhum marco
 * (Fechamento, perda, conclusão da RP) se repete sem que o Card tenha saído e voltado. A ausência do segundo `PHASE_CHANGE`
 * na rota real está em `move-route-gaps.test.ts` ("repetir o mesmo destino é sucesso sem efeito").
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { arbActions, arbStartStage, newSim, run, step } from './support/arb-commercial';

describe('Property 9: Idempotência da Movimentação', () => {
  it('repetir o mesmo destino é sucesso sem evento e sem mudança de estado', () => {
    fc.assert(
      fc.property(arbStartStage, arbActions, (start, actions) => {
        const { trace } = run(newSim(start), actions);
        for (const { action, result } of trace) {
          if (!result.ok || !result.changed || action.kind !== 'move') continue;
          const again = step(result.sim, action);
          expect(again.ok).toBe(true);
          expect(again.changed).toBe(false);
          expect(again.events).toEqual([]);
          expect(again.sim.log).toEqual(result.sim.log);
          expect(again.sim.snapshot).toEqual({ ...result.sim.snapshot });
        }
      }),
      { numRuns: 100 },
    );
  });

  it('nenhum marco se repete sem sair e voltar: dois CLOSED_WON têm um REOPENED no meio; cada LOST sai de fora de PERDIDO; só um RP_CONCLUDED', () => {
    fc.assert(
      fc.property(arbStartStage, arbActions, (start, actions) => {
        const { final, trace } = run(newSim(start), actions);
        const kinds = final.log.map((item) => item.type);
        expect(kinds.filter((type) => type === 'RP_CONCLUDED').length).toBeLessThanOrEqual(1);
        let closed = false;
        for (const type of kinds) {
          if (type === 'CLOSED_WON') { expect(closed).toBe(false); closed = true; }
          if (type === 'REOPENED') closed = false;
        }
        for (const { result, before } of trace) {
          if (result.events.some((item) => item.type === 'LOST')) expect(before.snapshot.stageType).not.toBe('PERDIDO');
          // A cada passo aceito, no máximo um evento de cada marco.
          const marks = result.events.map((item) => item.type);
          expect(new Set(marks).size).toBe(marks.length);
        }
      }),
      { numRuns: 100 },
    );
  });
});
