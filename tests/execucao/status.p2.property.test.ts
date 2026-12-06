import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { allowedTransitions, type ProjectStatus } from '@/lib/execucao/status';

// Feature: execucao-projetos, Property 2: Transição de estado é um DAG
// **Validates: Requirements 1.1, 1.8, 1.9, 6.4, 6.5, 7.1**

const ALL: ProjectStatus[] = ['AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO', 'CONCLUIDO', 'CANCELADO'];
const EDGES = new Set([
  'AGUARDANDO_ALOCACAO>EM_ANDAMENTO',
  'EM_ANDAMENTO>CONCLUIDO',
  'AGUARDANDO_ALOCACAO>CANCELADO',
  'EM_ANDAMENTO>CANCELADO',
]);

describe('Property 2: Transição de estado é um DAG', () => {
  it('só devolve as arestas permitidas e nunca revisita um estado', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ALL), fc.integer({ min: 1, max: 20 }), fc.infiniteStream(fc.nat()), (start, steps, picks) => {
        const visited = new Set<ProjectStatus>([start]);
        let current = start;
        const it = picks[Symbol.iterator]();
        for (let i = 0; i < steps; i++) {
          const next = allowedTransitions(current);
          for (const n of next) expect(EDGES.has(`${current}>${n}`)).toBe(true);
          if (next.length === 0) break;
          const chosen = next[it.next().value! % next.length];
          expect(visited.has(chosen)).toBe(false);
          visited.add(chosen);
          current = chosen;
        }
      }),
      { numRuns: 100 },
    );
  });

  it('estados terminais não têm saída', () => {
    expect(allowedTransitions('CONCLUIDO')).toEqual([]);
    expect(allowedTransitions('CANCELADO')).toEqual([]);
  });
});
