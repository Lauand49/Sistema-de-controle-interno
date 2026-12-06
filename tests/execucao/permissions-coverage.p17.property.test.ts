import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import {
  DEPARTMENT_CODES,
  SECTOR_CODES,
  canActOnStage,
  canApproveUserInto,
  canAssignLeads,
  canDeactivate,
  canDeleteRequest,
  canManageSectorMembers,
  canViewAudit,
  progressScope,
  type Person,
} from '../../lib/permissions';
import { arbPersonWithOrg, makeOrg, makePerson } from './support/arb-person-org';

// Feature: execucao-projetos, Property 17: A cobertura chega a todas as funções de gerência
// **Validates: Requirements 4.6, 4.10, 4.16, 11.10**

type Fn = (actor: Person, unit: string) => unknown;

const target = (unit: string): Person =>
  makePerson({
    id: 'target',
    departmentCode: DEPARTMENT_CODES.includes(unit as never) ? unit : null,
    sectors: SECTOR_CODES.includes(unit as never) ? [{ code: unit, name: unit, role: 'MEMBRO' }] : [],
  } as Partial<Person>);

/** Funções de gerência, cada uma com as unidades a que se aplica. */
const FUNCTIONS: { name: string; units: readonly string[]; fn: Fn; global?: boolean }[] = [
  { name: 'canApproveUserInto', units: DEPARTMENT_CODES, fn: (a, u) => canApproveUserInto(a, u as never) },
  { name: 'canManageSectorMembers', units: SECTOR_CODES, fn: (a, u) => canManageSectorMembers(a, u as never) },
  { name: 'canDeactivate', units: DEPARTMENT_CODES, fn: (a, u) => canDeactivate(a, target(u)) },
  { name: 'canViewAudit', units: [...DEPARTMENT_CODES, ...SECTOR_CODES], fn: (a) => canViewAudit(a), global: true },
  {
    name: 'progressScope',
    units: [...DEPARTMENT_CODES, ...SECTOR_CODES],
    fn: (a, u) => progressScope(a, target(u)),
  },
  { name: 'canAssignLeads', units: ['NEGOCIOS'], fn: (a) => canAssignLeads(a), global: true },
  {
    name: 'canDeleteRequest',
    units: DEPARTMENT_CODES,
    fn: (a, u) => canDeleteRequest(a, { requesterId: 'x', handlerId: null, fromDept: 'NEGOCIOS', toDept: u } as never),
  },
  { name: 'canActOnStage', units: [...DEPARTMENT_CODES, ...SECTOR_CODES], fn: (a, u) => canActOnStage(a, u) },
];

describe('Property 17: a cobertura chega a todas as funções de gerência', () => {
  it('unidade coberta/delegada = gerente oficial; fora dos conjuntos = não gerente', () => {
    fc.assert(
      fc.property(arbPersonWithOrg(), (p) => {
        const org = p.org!;
        for (const { name, units, fn, global } of FUNCTIONS) {
          for (const u of units) {
            const inCovDel = org.coveredUnits.includes(u) || org.delegatedUnits.includes(u);
            const inAny = inCovDel || org.managedUnits.includes(u);
            if (!inAny) {
              // funções sem parâmetro de unidade dependem de todos os conjuntos; só se avalia o ator restrito
              if (global) continue;
              // fora de qualquer conjunto: igual a quem não é gerente
              expect(fn(p, u), `${name}(${u}) fora`).toEqual(fn({ ...p, org: makeOrg() }, u));
            } else if (inCovDel) {
              // restrito a U, para isolar o efeito desta unidade nas funções sem parâmetro de unidade
              const via = org.coveredUnits.includes(u) ? { coveredUnits: [u] } : { delegatedUnits: [u] };
              const restricted = { ...p, org: makeOrg(via) };
              const official = { ...p, org: makeOrg({ managedUnits: [u] }) };
              expect(fn(restricted, u), `${name}(${u}) coberta/delegada`).toEqual(fn(official, u));
            }
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
