/**
 * Feature: execucao-projetos, Property 9
 * Property 9: Valor concluído soma uma vez.
 * **Validates: Requirements 6.3, 6.4, 10.3**
 */
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { completeProject, type EngineProject, type EngineResult } from '@/lib/execucao/project-engine';
import { NOW, arbActor, arbNonBlank, makeProject, makeStage } from './support/arb-project';

/** Projeto EM_ANDAMENTO com as `n` etapas concluídas, pronto para a conclusão final. */
function readyProject(n: number): EngineProject {
  const stages = Array.from({ length: n }, (_, i) =>
    makeStage({
      id: `s${i + 1}`,
      order: i + 1,
      status: 'CONCLUIDA',
      releasedAt: NOW,
      team: ['m1'],
      actualSize: 1,
      startedAt: NOW,
      startedById: 'u-actor',
      completedAt: NOW,
      completedById: 'u-actor',
      completionNote: 'ok',
    }),
  );
  return makeProject(stages, { status: 'EM_ANDAMENTO' });
}

const arbValue = fc
  .tuple(fc.integer({ min: 0, max: 10_000_000 }), fc.integer({ min: 0, max: 99 }))
  .map(([i, c]) => `${i}.${String(c).padStart(2, '0')}`);

/** Indicador agregado do painel: soma o valor de cada conclusão que de fato mudou o estado. */
function aggregate(results: EngineResult[]): number {
  let total = 0;
  for (const r of results) {
    if (r.ok && r.changed && r.events.some((e) => e.type === 'PROJECT_COMPLETED')) {
      total += Number(r.project.completedValue ?? 0);
    }
  }
  return total;
}

describe('Property 9: Valor concluído soma uma vez', () => {
  it('repetir a conclusão não altera completedValue nem soma de novo ao agregado', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        arbValue,
        fc.option(arbValue, { nil: null }), // repetições chegam com qualquer valor, inclusive nulo
        arbNonBlank,
        arbNonBlank,
        arbActor,
        arbActor,
        fc.integer({ min: 1, max: 5 }),
        (n, value1, value2, note1, note2, actor1, actor2, repeats) => {
          // Sem valor final válido a conclusão é recusada e nada é agregado.
          const refused = completeProject(readyProject(n), note1, null, null, actor1, NOW);
          expect(refused.ok).toBe(false);
          if (!refused.ok) expect(refused.code).toBe('FINAL_VALUE_REQUIRED');
          expect(aggregate([refused])).toBe(0);

          const first = completeProject(readyProject(n), note1, null, value1, actor1, NOW);
          expect(first.ok).toBe(true);
          if (!first.ok) return;
          expect(first.changed).toBe(true);
          expect(first.project.completedValue).toBe(value1);

          const results: EngineResult[] = [first];
          let current = first.project;
          for (let i = 0; i < repeats; i++) {
            const later = new Date(NOW.getTime() + (i + 1) * 1000);
            const again = completeProject(current, note2, 'https://x.test', value2, actor2, later);
            expect(again.ok).toBe(true);
            if (!again.ok) return;
            expect(again.changed).toBe(false);
            expect(again.events).toEqual([]);
            expect(again.project.completedValue).toBe(value1);
            expect(again.project.completedAt).toEqual(first.project.completedAt);
            expect(again.project.completedById).toBe(actor1.id);
            expect(again.project.completionNote).toBe(first.project.completionNote);
            results.push(again);
            current = again.project;
          }

          expect(aggregate(results)).toBe(Number(value1));
        },
      ),
      { numRuns: 100 },
    );
  });
});
