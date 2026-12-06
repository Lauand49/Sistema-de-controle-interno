import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  actingCapacity,
  canActOnStage,
  canApproveUserInto,
  canDelegateManager,
  canEditUnit,
  canHandleClientPendency,
  canManageManagers,
  canManageOrgRoles,
  canRevokeDelegation,
  canViewProjectDetail,
  canViewProjectSummary,
  canViewUnit,
  isProjectDirector,
  managerUnitCodes,
  personTitle,
  personType,
  type Person,
} from '../../lib/permissions';
import { arbPersonWithOrg, makeOrg, makePerson } from './support/arb-person-org';

/**
 * `orgUnavailable === true` (hierarquia não carregou). Interpretação confirmada pelo dono:
 *  - funções de projeto/organização que dependem do grafo retornam false, sem derivação legada e
 *    sem exceção para Presidência/Vice;
 *  - canViewProjectSummary/canViewProjectDetail seguem true para Presidência/Vice (não dependem do grafo);
 *  - as demais funções se comportam como sem `org` (derivação legada).
 */

const facts = (units: string[], team: string[] = []) => ({
  participatingUnitCodes: units,
  activeTeamMemberIds: team,
});

const richOrg = makeOrg({
  projectAuthority: true,
  managedUnits: ['MIDIAS'],
  coveredUnits: ['GENTE'],
  delegatedUnits: ['TEC_SOFTWARE'],
  appointableUnits: ['MIDIAS'],
});

const gerente = (extra: Partial<Person> = {}): Person =>
  makePerson({
    id: 'g',
    departmentCode: 'MIDIAS',
    departmentRole: 'GERENTE',
    org: richOrg,
    orgUnavailable: true,
    ...extra,
  });

describe('orgUnavailable: projeto e organização negam', () => {
  it('pessoa comum (mesmo com org residual): nenhuma função dependente do grafo concede', () => {
    const p = gerente();
    expect(isProjectDirector(p)).toBe(false);
    expect(canActOnStage(p, 'MIDIAS')).toBe(false); // gerente legado de MIDIAS, mas a etapa depende do grafo
    expect(canHandleClientPendency(p, 'MIDIAS')).toBe(false);
    expect(canDelegateManager(p, 'GENTE')).toBe(false);
    expect(canManageManagers(p, 'MIDIAS')).toBe(false);
    expect(canRevokeDelegation({ ...p, id: 'granter' }, { grantedById: 'granter' })).toBe(false);
    expect(canViewProjectSummary(p)).toBe(false);
    expect(canViewProjectDetail(p, facts(['MIDIAS'], ['g']))).toBe(false);
  });

  it('Presidente e Vice: ações de projeto/organização que dependem do grafo negam', () => {
    for (const globalRole of ['PRESIDENTE', 'VICE_PRESIDENTE'] as const) {
      const p = makePerson({ id: 'x', globalRole, orgUnavailable: true });
      expect(canManageManagers(p, 'MIDIAS')).toBe(false);
      expect(canManageOrgRoles(p)).toBe(false);
      expect(canRevokeDelegation(p, { grantedById: 'other' })).toBe(false);
      expect(canDelegateManager(p, 'MIDIAS')).toBe(false);
      expect(isProjectDirector(p)).toBe(false);
      expect(canActOnStage(p, 'MIDIAS')).toBe(false);
      expect(canHandleClientPendency(p, 'MIDIAS')).toBe(false);
    }
  });

  it('Presidente e Vice ativos mantêm resumo e detalhe; inativos não', () => {
    for (const globalRole of ['PRESIDENTE', 'VICE_PRESIDENTE'] as const) {
      const p = makePerson({ id: 'x', globalRole, orgUnavailable: true });
      expect(canViewProjectSummary(p)).toBe(true);
      expect(canViewProjectDetail(p, facts(['NEGOCIOS']))).toBe(true);
      const off = { ...p, status: 'INATIVO' as const };
      expect(canViewProjectSummary(off)).toBe(false);
      expect(canViewProjectDetail(off, facts(['NEGOCIOS']))).toBe(false);
    }
  });

  it('orgUnavailable false ou ausente não altera o comportamento', () => {
    const p = gerente({ orgUnavailable: false });
    expect(isProjectDirector(p)).toBe(true);
    expect(canActOnStage(p, 'GENTE')).toBe(true);
    expect(canViewProjectSummary(p)).toBe(true);
    const { orgUnavailable: _omit, ...semFlag } = p;
    expect(canDelegateManager(semFlag as Person, 'GENTE')).toBe(true);
  });
});

describe('orgUnavailable: demais áreas seguem a derivação legada', () => {
  it('ignora o `org` e usa departmentRole/sectors', () => {
    const p = gerente({ sectors: [{ code: 'DESIGN_CONCEPCAO', name: 'D', role: 'GERENTE' }] });
    expect([...managerUnitCodes(p)].sort()).toEqual(['DESIGN_CONCEPCAO', 'MIDIAS']);
    expect(actingCapacity(p, 'MIDIAS')).toBe('OFFICIAL');
    expect(actingCapacity(p, 'GENTE')).toBeNull(); // cobertura vinda do org é ignorada
    expect(canViewUnit(p, 'MIDIAS')).toBe(true);
    expect(canEditUnit(p, 'GENTE')).toBe(false);
    expect(canApproveUserInto(p, 'MIDIAS')).toBe(true);
    expect(personType(p)).toBe('GERENTE_DEPARTAMENTO');
    expect(personTitle(p)).toBe('Gerente de Mídias');
  });

  it('assessor legado não recebe rótulo de exercício vindo de um org ignorado', () => {
    const p = makePerson({
      departmentCode: 'MIDIAS',
      departmentRole: 'ASSESSOR',
      org: makeOrg({ coveredUnits: ['GENTE'] }),
      orgUnavailable: true,
    });
    expect(personTitle(p)).toBe('Assessor(a) de Mídias');
  });

  it('Presidência/Vice continuam vendo e editando qualquer unidade', () => {
    const p = makePerson({ globalRole: 'PRESIDENTE', orgUnavailable: true });
    expect(canViewUnit(p, 'NEGOCIOS')).toBe(true);
    expect(canEditUnit(p, 'NEGOCIOS')).toBe(true);
  });
});

describe('orgUnavailable: propriedade', () => {
  it('para qualquer pessoa, as funções dependentes do grafo negam, salvo resumo/detalhe de Presidência/Vice', () => {
    fc.assert(
      fc.property(
        arbPersonWithOrg({ globalRole: 'ANY' }),
        fc.constantFrom('NEGOCIOS', 'GENTE', 'TEC_SOFTWARE', 'MIDIAS'),
        (base, unit) => {
          const p = { ...base, orgUnavailable: true };
          expect(isProjectDirector(p)).toBe(false);
          expect(canActOnStage(p, unit)).toBe(false);
          expect(canHandleClientPendency(p, unit)).toBe(false);
          expect(canDelegateManager(p, unit)).toBe(false);
          expect(canManageManagers(p, unit)).toBe(false);
          expect(canManageOrgRoles(p)).toBe(false);
          expect(canRevokeDelegation(p, { grantedById: p.id })).toBe(false);
          const global = p.globalRole !== null;
          expect(canViewProjectSummary(p)).toBe(global);
          expect(canViewProjectDetail(p, facts([unit], [p.id]))).toBe(global);
        },
      ),
      { numRuns: 100 },
    );
  });
});
