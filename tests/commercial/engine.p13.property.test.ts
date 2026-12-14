// Feature: fluxo-comercial-funil-dashboard, Property 13: Reversão exige o estado certo do Projeto
/**
 * **Validates: Requirements 12.3**
 *
 * Em qualquer ordem de chamadas (Fechamento, avanço do Projeto pela execução, Reabertura, Cancelamento, Ajuste), a Reversão
 * só tem sucesso com o Projeto ligado ao Card ausente ou aguardando alocação (este cancelado na mesma decisão); com
 * `EM_ANDAMENTO` ou `CONCLUIDO` é sempre recusada com `PROJECT_NOT_REVERSIBLE`, sem alterar o Card.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { arbActions, closedSim, run } from './support/arb-commercial';

describe('Property 13: Reversão exige o estado certo do Projeto', () => {
  it('Reabertura e Cancelamento só passam com Projeto ausente ou aguardando alocação', () => {
    fc.assert(
      fc.property(arbActions, (actions) => {
        const { trace } = run(closedSim(), actions);
        for (const { action, before, result } of trace) {
          if (action.kind !== 'reopen' && action.kind !== 'cancel') continue;
          const project = before.snapshot.projectStatus;
          const blocking = project === 'EM_ANDAMENTO' || project === 'CONCLUIDO';
          const valid = action.justification.trim() !== '' && action.justification.length <= 1_000;
          if (result.ok && result.changed) {
            expect(blocking).toBe(false);
            expect((result.decision as { value: { cancelProject: boolean } }).value.cancelProject).toBe(project === 'AGUARDANDO_ALOCACAO');
          }
          if (blocking && before.snapshot.stageType === 'GANHO' && valid && result.code !== 'TARGET_PHASE_INVALID') {
            expect(result.ok).toBe(false);
            expect(result.code).toBe('PROJECT_NOT_REVERSIBLE');
            expect(result.events).toEqual([]);
            expect(result.sim.snapshot).toEqual(before.snapshot);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
