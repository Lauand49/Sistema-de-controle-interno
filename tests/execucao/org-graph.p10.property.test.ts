import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { coverageChain, derivePersonOrg, unitAuthority } from '../../lib/org/graph';
import { arbOrgSnapshot, UNIT_CODES, USER_IDS } from './support/arb-org';

// Feature: execucao-projetos, Property 10
// A autoridade de uma unidade é única, determinística e sem excesso.
// **Validates: Requirements 4.6, 4.8, 4.9, 4.16, 4.18**
describe('Property 10: autoridade de uma unidade', () => {
  it('devolve exatamente um resultado válido, determinístico e restrito à unidade avaliada', () => {
    fc.assert(
      fc.property(arbOrgSnapshot, (s) => {
        for (const unit of UNIT_CODES) {
          const a = unitAuthority(s, unit);
          // Determinismo (mesma entrada, mesma saída).
          expect(unitAuthority(s, unit)).toEqual(a);

          const manager = s.managers[unit];
          const chain = coverageChain(s, unit);
          const delegates = new Set(
            s.delegations
              .filter((d) => d.unitCode === unit && d.delegateActive)
              .map((d) => d.delegateId),
          );

          if (manager && manager.active) {
            expect(a).toEqual({ status: 'MANAGED', managerId: manager.userId });
            continue;
          }

          if (a.status === 'UNMANAGED') {
            // Sem titular em toda a cadeia e sem delegação eficaz.
            expect(delegates.size).toBe(0);
            for (const code of chain) expect(s.roleHolders[code] ?? []).toHaveLength(0);
            continue;
          }

          expect(a.status).toBe('VACANT');
          if (a.status !== 'VACANT') continue;
          // Nunca VACANT vazio.
          expect(a.responsibleIds.length + a.delegateIds.length).toBeGreaterThan(0);

          // Responsáveis: titulares do papel escolhido, que pertence à cadeia desta unidade
          // (ou, sem responsáveis, é apenas o rótulo do superior).
          if (a.responsibleIds.length > 0) {
            expect(chain).toContain(a.responsibleRole);
            for (const id of a.responsibleIds) {
              expect(s.roleHolders[a.responsibleRole] ?? []).toContain(id);
            }
            // É o primeiro papel da cadeia com titular.
            const first = chain.find((c) => (s.roleHolders[c] ?? []).length > 0);
            expect(a.responsibleRole).toBe(first);
          }

          // Delegados: só os de delegações desta unidade, ativas.
          for (const id of a.delegateIds) expect(delegates.has(id)).toBe(true);
          expect(new Set(a.delegateIds)).toEqual(delegates);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('derivePersonOrg não concede permissão sobre unidade diferente da avaliada', () => {
    fc.assert(
      fc.property(arbOrgSnapshot, fc.constantFrom(...USER_IDS), (s, userId) => {
        const org = derivePersonOrg(s, userId, UNIT_CODES);
        for (const unit of UNIT_CODES) {
          const a = unitAuthority(s, unit);
          const managed = a.status === 'MANAGED' && a.managerId === userId;
          const covered = a.status === 'VACANT' && a.responsibleIds.includes(userId);
          const delegated = a.status === 'VACANT' && a.delegateIds.includes(userId);
          expect(org.managedUnits.includes(unit)).toBe(managed);
          expect(org.coveredUnits.includes(unit)).toBe(covered);
          expect(org.delegatedUnits.includes(unit)).toBe(delegated);
        }
        // Unidades fora do conjunto consultado nunca aparecem.
        for (const u of [...org.managedUnits, ...org.coveredUnits, ...org.delegatedUnits]) {
          expect(UNIT_CODES).toContain(u);
        }
      }),
      { numRuns: 100 },
    );
  });
});
