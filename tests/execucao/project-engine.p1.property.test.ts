import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  cancelProject,
  decideProjectCreation,
  type EngineProject,
} from '@/lib/execucao/project-engine';
import { NOW, arbActor, arbPlan } from './support/arb-project';

// Feature: execucao-projetos, Property 1: Idempotência da criação
// **Validates: Requirements 1.2, 1.3**

describe('Property 1: idempotência da criação', () => {
  it('a segunda chamada para o mesmo cardId reutiliza o Projeto e não cria outro', () => {
    fc.assert(
      fc.property(arbPlan, arbActor, fc.string({ minLength: 1, maxLength: 8 }), (plan0, actor, cardId) => {
        const plan = { ...plan0, cardId };
        const first = decideProjectCreation([], plan, actor, NOW);
        expect(first.ok).toBe(true);
        if (!first.ok || first.action !== 'CREATE') throw new Error('esperava CREATE');

        const second = decideProjectCreation([first.project], { ...plan, projectId: 'outro-id' }, actor, NOW);
        expect(second.ok).toBe(true);
        if (!second.ok) return;
        expect(second.action).toBe('REUSE');
        expect(second.project.id).toBe(first.project.id);
        expect(second.events).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it('em qualquer sequência de chamadas há no máximo um Projeto não cancelado por cardId', () => {
    const arbStep = fc.record({
      card: fc.constantFrom('c1', 'c2', 'c3'),
      cancelExisting: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(arbStep, { minLength: 1, maxLength: 20 }), arbPlan, arbActor, (steps, plan0, actor) => {
        let store: EngineProject[] = [];
        steps.forEach((step, i) => {
          const plan = { ...plan0, cardId: step.card, projectId: `p-${i}` };
          const before = store.filter((p) => p.cardId === step.card && p.status !== 'CANCELADO');
          const res = decideProjectCreation(store, plan, actor, NOW);
          if (!res.ok) throw new Error(res.message);
          if (before.length > 0) {
            expect(res.action).toBe('REUSE');
            expect(res.project.id).toBe(before[0].id);
          } else {
            expect(res.action).toBe('CREATE');
            store = [...store, res.project];
          }
          if (step.cancelExisting) {
            store = store.map((p) => {
              if (p.cardId !== step.card || p.status === 'CANCELADO') return p;
              const c = cancelProject(p, 'motivo', actor, NOW);
              return c.ok ? c.project : p;
            });
          }
          for (const card of ['c1', 'c2', 'c3']) {
            expect(store.filter((p) => p.cardId === card && p.status !== 'CANCELADO').length).toBeLessThanOrEqual(1);
          }
        });
      }),
      { numRuns: 100 },
    );
  });
});
