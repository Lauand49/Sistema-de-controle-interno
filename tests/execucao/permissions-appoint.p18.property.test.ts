import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { canManageManagers } from '../../lib/permissions';
import { ALL_UNIT_CODES, arbPersonWithOrg, arbUnitCodeReal, makeOrg, makePerson } from './support/arb-person-org';

// Feature: execucao-projetos, Property 18: A nomeação respeita a hierarquia
// **Validates: Requirements 11.6**

describe('Property 18: a nomeação respeita a hierarquia', () => {
  it('só Presidência/Vice ou titular do Superior_da_Unidade (ativos) nomeiam', () => {
    fc.assert(
      fc.property(
        arbPersonWithOrg({ globalRole: 'ANY' }),
        fc.constantFrom('ATIVO', 'ATIVO', 'PENDENTE', 'INATIVO'),
        arbUnitCodeReal,
        (base, status, unit) => {
          const p = { ...base, status } as typeof base;
          const active = status === 'ATIVO';
          const expected =
            active && (p.globalRole !== null || p.org!.appointableUnits.includes(unit));
          expect(canManageManagers(p, unit)).toBe(expected);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('gerentes, coberturas, delegações e assessores sem appointableUnits nunca nomeiam', () => {
    fc.assert(
      fc.property(arbPersonWithOrg(), arbUnitCodeReal, (base, unit) => {
        const p = { ...base, org: { ...base.org!, appointableUnits: [] } };
        expect(canManageManagers(p, unit)).toBe(false);
        expect(canManageManagers({ ...p, org: undefined }, unit)).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it('titular só nomeia nas unidades de que é Superior', () => {
    fc.assert(
      fc.property(arbUnitCodeReal, (unit) => {
        const p = makePerson({ org: makeOrg({ appointableUnits: [unit] }) });
        for (const u of ALL_UNIT_CODES) expect(canManageManagers(p, u)).toBe(u === unit);
        expect(canManageManagers(null, unit)).toBe(false);
      }),
      { numRuns: 100 },
    );
  });
});
