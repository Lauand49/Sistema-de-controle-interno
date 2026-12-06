import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { coverageChain } from '../../lib/org/graph';
import type { OrgSnapshot } from '../../lib/org/types';
import { arbOrgSnapshot, ROLE_CODES, UNIT_CODES } from './support/arb-org';

// Feature: execucao-projetos, Property 11: Cadeia de cobertura é finita e sem ciclos
// **Validates: Requirements 4.8, 4.18**

function checkChain(s: OrgSnapshot, unit: string): void {
  const chain = coverageChain(s, unit);
  // Sem repetição de papéis.
  expect(new Set(chain).size).toBe(chain.length);
  // Finita: no máximo um item por papel existente.
  expect(chain.length).toBeLessThanOrEqual(s.roles.length);
  // Todo item existe no snapshot.
  const codes = new Set(s.roles.map((r) => r.code));
  for (const c of chain) expect(codes.has(c)).toBe(true);
  // Unidade sem superior -> cadeia vazia; senão começa no superior (se existir).
  const sup = s.unitSuperior[unit];
  if (!sup || !codes.has(sup)) expect(chain).toEqual([]);
  else expect(chain[0]).toBe(sup);
}

/** Anel de 1 (auto-referência), 2 ou 3 papéis, com unidades apontando para ele. */
const arbCyclicSnapshot: fc.Arbitrary<OrgSnapshot> = fc
  .tuple(
    fc.shuffledSubarray([...ROLE_CODES], { minLength: 1, maxLength: 3 }),
    fc.option(fc.constantFrom(...UNIT_CODES), { nil: undefined }),
  )
  .map(([ring, unitWithoutSuperior]) => {
    const roles = ROLE_CODES.map((code) => {
      const i = ring.indexOf(code);
      return {
        code,
        reportsToCode: i >= 0 ? ring[(i + 1) % ring.length] : null,
        isProjectAuthority: false,
      };
    });
    const unitSuperior: Record<string, string> = {};
    UNIT_CODES.forEach((u, k) => {
      if (u !== unitWithoutSuperior) unitSuperior[u] = ring[k % ring.length];
    });
    return {
      roles,
      unitSuperior,
      roleHolders: {},
      managers: {},
      delegations: [],
    } as OrgSnapshot;
  });

describe('Property 11: cadeia de cobertura é finita e sem ciclos', () => {
  it('termina e nunca repete roleCode em qualquer grafo gerado', () => {
    fc.assert(
      fc.property(arbOrgSnapshot, (s) => {
        for (const u of UNIT_CODES) checkChain(s, u);
      }),
      { numRuns: 100 },
    );
  });

  it('termina e não repete em anéis de 1, 2 e 3 papéis e unidade sem superior', () => {
    fc.assert(
      fc.property(arbCyclicSnapshot, (s) => {
        for (const u of UNIT_CODES) checkChain(s, u);
      }),
      { numRuns: 100 },
    );
  });
});
