/**
 * Property 24: Autor comercial é gravado com a capacidade real (tarefa 6.14; R11.13, R12.17).
 * Caminho real: `moveCommercialCard` (Fechamento) e `reverseCommercialCard` (Reabertura/Cancelamento) passam ao módulo
 * de execução o ator montado por `buildCommercialEngineActor` (testado com o Prisma simulado em
 * `closing-writes.test.ts` e `reversal-writes.test.ts`; aqui a propriedade pura sobre o construtor).
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildCommercialEngineActor } from '@/lib/commercial/engine-actor';
const sessao = fc.record({
  id: fc.string({ minLength: 1, maxLength: 30 }),
  name: fc.string({ minLength: 1, maxLength: 60 }),
  // Perfis possíveis da pessoa; a função não pode depender deles.
  perfil: fc.constantFrom('sem-gerencia', 'gerente-oficial', 'cobertura', 'delegacao', 'presidente', 'vice'),
});
describe('Property 24: autor comercial com a capacidade real', () => {
  it('Feature: fluxo-comercial-funil-dashboard, Property 24 — id e name da sessão, COMMERCIAL_EDITOR, sem delegante', () => {
    // **Validates: Requirements 11.13, 12.17**
    fc.assert(
      fc.property(sessao, (pessoa) => {
        const ator = buildCommercialEngineActor(pessoa);
        expect(ator).toEqual({ id: pessoa.id, name: pessoa.name, capacity: 'COMMERCIAL_EDITOR', delegatedById: null });
        expect(['OFFICIAL', 'COVERAGE', 'DELEGATION']).not.toContain(ator.capacity);
      }),
      { numRuns: 100 },
    );
  });
  it('Feature: fluxo-comercial-funil-dashboard, Property 24 — ignora capacity e delegatedById forjados no objeto de entrada', () => {
    // **Validates: Requirements 11.13, 12.17**
    fc.assert(
      fc.property(
        sessao,
        fc.constantFrom('OFFICIAL', 'COVERAGE', 'DELEGATION', 'COMMERCIAL_EDITOR'),
        fc.string({ minLength: 1, maxLength: 20 }),
        (pessoa, capacity, delegatedById) => {
          const ator = buildCommercialEngineActor({ ...pessoa, capacity, delegatedById, role: 'GERENTE' } as { id: string; name: string });
          expect(ator).toEqual({ id: pessoa.id, name: pessoa.name, capacity: 'COMMERCIAL_EDITOR', delegatedById: null });
          expect(Object.keys(ator).sort()).toEqual(['capacity', 'delegatedById', 'id', 'name']);
        },
      ),
      { numRuns: 100 },
    );
  });
});
