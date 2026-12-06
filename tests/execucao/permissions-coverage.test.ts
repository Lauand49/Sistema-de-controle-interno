import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  actingCapacity,
  canActOnStage,
  canApproveUserInto,
  canAssignLeads,
  canDeactivate,
  canDelegateManager,
  canDeleteRequest,
  canEditUnit,
  canHandleClientPendency,
  canHandleRequest,
  canManageManagers,
  canManageOrgRoles,
  canManageSectorMembers,
  canRevokeDelegation,
  canViewAudit,
  canViewPendingUsers,
  canViewProjectDetail,
  canViewProjectSummary,
  canUseNegociosTools,
  canViewRequest,
  canViewUnit,
  isDepartmentManager,
  isProjectDirector,
  isSectorManager,
  isUnitManager,
  managedSectors,
  managerUnitCodes,
  managesAnyDepartment,
  personActingLabels,
  personTitle,
  personType,
  progressScope,
  visibleUnitCodes,
  type Person,
} from '../../lib/permissions';
import { ACTING_BY_COVERAGE_LABEL, ACTING_BY_DELEGATION_LABEL, actingLabel } from '../../lib/org/labels';
import { arbPersonWithOrg, makeOrg, makePerson } from './support/arb-person-org';

/**
 * Matriz de permissões com cobertura e delegação (execucao-projetos, tarefa 2.8).
 * Cenário base: o ator é membro de MIDIAS, gerente oficial de MIDIAS e do setor DESIGN_CONCEPCAO,
 * cobre GENTE (vacância), tem delegação em TEC_SOFTWARE e não tem relação com NEGOCIOS.
 */

const MANAGED_DEPT = 'MIDIAS';
const MANAGED_SECTOR = 'DESIGN_CONCEPCAO';
const COVERED = 'GENTE';
const DELEGATED = 'TEC_SOFTWARE';
const OUTSIDE = 'NEGOCIOS';

function withOrg(overrides: Partial<Person> = {}): Person {
  return makePerson({
    id: 'actor',
    departmentCode: MANAGED_DEPT,
    departmentRole: 'GERENTE',
    sectors: [{ code: MANAGED_SECTOR, name: 'Design', role: 'GERENTE' }],
    org: makeOrg({
      managedUnits: [MANAGED_DEPT, MANAGED_SECTOR],
      coveredUnits: [COVERED],
      delegatedUnits: [DELEGATED],
    }),
    ...overrides,
  });
}

function target(overrides: Partial<Person> = {}): Person {
  return makePerson({ id: 'target', ...overrides });
}

/** Assessor sem nenhuma delegação, com `org` vazio. */
const assessorWithOrg = () =>
  makePerson({
    id: 'asr',
    departmentCode: MANAGED_DEPT,
    departmentRole: 'ASSESSOR',
    sectors: [{ code: MANAGED_SECTOR, name: 'Design', role: 'MEMBRO' }],
    org: makeOrg(),
  });

describe('managerUnitCodes / actingCapacity / isUnitManager', () => {
  it('com org: reúne gerência oficial, cobertura e delegação', () => {
    expect([...managerUnitCodes(withOrg())].sort()).toEqual(
      [COVERED, DELEGATED, MANAGED_DEPT, MANAGED_SECTOR].sort(),
    );
  });

  it('com org: a derivação legada (departmentRole/sectors) é ignorada', () => {
    const p = withOrg({ org: makeOrg() });
    expect(managerUnitCodes(p).size).toBe(0);
  });

  it('sem org: usa departmentRole e vínculos de setor', () => {
    const p = withOrg({ org: undefined });
    expect([...managerUnitCodes(p)].sort()).toEqual([MANAGED_DEPT, MANAGED_SECTOR].sort());
  });

  it('inativo não gerencia nada, com ou sem org', () => {
    expect(managerUnitCodes(withOrg({ status: 'INATIVO' })).size).toBe(0);
    expect(managerUnitCodes(withOrg({ status: 'PENDENTE', org: undefined })).size).toBe(0);
  });

  it('actingCapacity distingue oficial, cobertura, delegação e nenhuma', () => {
    const p = withOrg();
    expect(actingCapacity(p, MANAGED_DEPT)).toBe('OFFICIAL');
    expect(actingCapacity(p, COVERED)).toBe('COVERAGE');
    expect(actingCapacity(p, DELEGATED)).toBe('DELEGATION');
    expect(actingCapacity(p, OUTSIDE)).toBeNull();
    expect(actingCapacity(withOrg({ org: undefined }), MANAGED_DEPT)).toBe('OFFICIAL');
  });

  it('oficial tem precedência sobre cobertura e delegação na mesma unidade', () => {
    const p = withOrg({
      org: makeOrg({ managedUnits: [COVERED], coveredUnits: [COVERED], delegatedUnits: [COVERED] }),
    });
    expect(actingCapacity(p, COVERED)).toBe('OFFICIAL');
  });

  it('isUnitManager: gerida, coberta e delegada sim; fora de qualquer conjunto não', () => {
    const p = withOrg();
    expect(isUnitManager(p, MANAGED_DEPT)).toBe(true);
    expect(isUnitManager(p, COVERED)).toBe(true);
    expect(isUnitManager(p, DELEGATED)).toBe(true);
    expect(isUnitManager(p, OUTSIDE)).toBe(false);
  });

  it('assessor sem delegação não ganha nada', () => {
    const p = assessorWithOrg();
    for (const c of [MANAGED_DEPT, MANAGED_SECTOR, COVERED, DELEGATED, OUTSIDE]) {
      expect(isUnitManager(p, c)).toBe(false);
    }
  });

  it('propriedade: managerUnitCodes com org é exatamente a união dos três conjuntos', () => {
    fc.assert(
      fc.property(arbPersonWithOrg(), (p) => {
        const expected = new Set([
          ...p.org!.managedUnits,
          ...p.org!.coveredUnits,
          ...p.org!.delegatedUnits,
        ]);
        expect(managerUnitCodes(p)).toEqual(expected);
      }),
      { numRuns: 100 },
    );
  });
});

describe('funções de gerência derivadas', () => {
  it('isDepartmentManager vale só para o PRÓPRIO departamento', () => {
    expect(isDepartmentManager(withOrg())).toBe(true);
    // cobre GENTE, mas o departamento próprio é MIDIAS e não está em nenhum conjunto
    const covering = withOrg({
      org: makeOrg({ coveredUnits: [COVERED] }),
    });
    expect(isDepartmentManager(covering)).toBe(false);
    // cobre o próprio departamento
    const coversOwn = withOrg({ org: makeOrg({ coveredUnits: [MANAGED_DEPT] }) });
    expect(isDepartmentManager(coversOwn)).toBe(true);
    expect(isDepartmentManager(assessorWithOrg())).toBe(false);
    expect(isDepartmentManager(withOrg({ org: undefined }))).toBe(true);
  });

  it('managesAnyDepartment inclui cobertura de outro departamento, mas não setor delegado', () => {
    expect(managesAnyDepartment(withOrg({ org: makeOrg({ coveredUnits: [COVERED] }) }))).toBe(true);
    expect(managesAnyDepartment(withOrg({ org: makeOrg({ delegatedUnits: [DELEGATED] }) }))).toBe(false);
    expect(managesAnyDepartment(assessorWithOrg())).toBe(false);
    expect(managesAnyDepartment(withOrg({ org: undefined }))).toBe(true);
  });

  it('managedSectors / isSectorManager incluem setor coberto e delegado', () => {
    const p = withOrg();
    expect(managedSectors(p).sort()).toEqual([DELEGATED, MANAGED_SECTOR].sort());
    expect(isSectorManager(p)).toBe(true);
    expect(isSectorManager(assessorWithOrg())).toBe(false);
    expect(managedSectors(withOrg({ org: undefined }))).toEqual([MANAGED_SECTOR]);
  });
});

describe('unidades: ver e editar', () => {
  it('quem gerencia, cobre ou tem delegação vê e edita a unidade mesmo sem ser membro', () => {
    const p = withOrg();
    for (const c of [COVERED, DELEGATED]) {
      expect(canViewUnit(p, c)).toBe(true);
      expect(canEditUnit(p, c)).toBe(true);
    }
  });

  it('unidade fora de qualquer conjunto e sem vínculo: não vê', () => {
    expect(canViewUnit(withOrg(), OUTSIDE)).toBe(false);
    expect(canEditUnit(withOrg(), OUTSIDE)).toBe(false);
    expect(canViewUnit(assessorWithOrg(), COVERED)).toBe(false);
  });

  it('sem org: membro vê só o que já via', () => {
    const p = withOrg({ org: undefined });
    expect(canViewUnit(p, MANAGED_DEPT)).toBe(true);
    expect(canViewUnit(p, COVERED)).toBe(false);
  });
});

describe('gestão de pessoas', () => {
  it('canApproveUserInto: gerida e coberta sim; fora não; setor nunca', () => {
    const p = withOrg();
    expect(canApproveUserInto(p, MANAGED_DEPT)).toBe(true);
    expect(canApproveUserInto(p, COVERED)).toBe(true);
    expect(canApproveUserInto(p, OUTSIDE)).toBe(false);
    expect(canApproveUserInto(p, MANAGED_SECTOR)).toBe(false);
    expect(canApproveUserInto(assessorWithOrg(), MANAGED_DEPT)).toBe(false);
    expect(canApproveUserInto(withOrg({ org: undefined }), MANAGED_DEPT)).toBe(true);
  });

  it('canViewPendingUsers segue managesAnyDepartment', () => {
    expect(canViewPendingUsers(withOrg())).toBe(true);
    expect(canViewPendingUsers(assessorWithOrg())).toBe(false);
    expect(canViewPendingUsers(withOrg({ org: makeOrg({ delegatedUnits: [DELEGATED] }) }))).toBe(false);
  });

  it('canManageSectorMembers: setor gerido, coberto ou delegado sim; fora não; departamento nunca', () => {
    const p = withOrg();
    expect(canManageSectorMembers(p, MANAGED_SECTOR)).toBe(true);
    expect(canManageSectorMembers(p, DELEGATED)).toBe(true);
    expect(canManageSectorMembers(p, 'ENG_INOVACAO')).toBe(false);
    expect(canManageSectorMembers(p, MANAGED_DEPT)).toBe(false);
    expect(canManageSectorMembers(assessorWithOrg(), MANAGED_SECTOR)).toBe(false);
    const coversSector = withOrg({ org: makeOrg({ coveredUnits: ['ENG_INOVACAO'] }) });
    expect(canManageSectorMembers(coversSector, 'ENG_INOVACAO')).toBe(true);
  });

  it('canDeactivate: membro do departamento gerido ou coberto sim; de fora não', () => {
    const p = withOrg();
    expect(canDeactivate(p, target({ departmentCode: MANAGED_DEPT }))).toBe(true);
    expect(canDeactivate(p, target({ departmentCode: COVERED }))).toBe(true);
    expect(canDeactivate(p, target({ departmentCode: OUTSIDE }))).toBe(false);
    expect(canDeactivate(p, target({ departmentCode: null }))).toBe(false);
    expect(canDeactivate(assessorWithOrg(), target({ departmentCode: MANAGED_DEPT }))).toBe(false);
  });

  it('canDeactivate: ninguém desativa a si mesmo nem o Presidente; só o Presidente desativa o Vice', () => {
    const p = withOrg();
    expect(canDeactivate(p, { ...p })).toBe(false);
    expect(canDeactivate(p, target({ globalRole: 'PRESIDENTE' }))).toBe(false);
    expect(canDeactivate(p, target({ globalRole: 'VICE_PRESIDENTE' }))).toBe(false);
  });

  it('canViewAudit: qualquer unidade gerida, coberta ou delegada; assessor sem delegação não', () => {
    expect(canViewAudit(withOrg())).toBe(true);
    expect(canViewAudit(withOrg({ org: makeOrg({ coveredUnits: [COVERED] }) }))).toBe(true);
    expect(canViewAudit(withOrg({ org: makeOrg({ delegatedUnits: [DELEGATED] }) }))).toBe(true);
    expect(canViewAudit(assessorWithOrg())).toBe(false);
  });

  it('progressScope: ALL para departamento gerido/coberto; setores delegados; null fora', () => {
    const p = withOrg();
    expect(progressScope(p, target({ departmentCode: COVERED }))).toBe('ALL');
    expect(progressScope(p, target({ departmentCode: OUTSIDE, sectors: [] }))).toBeNull();
    const inDelegated = target({
      departmentCode: OUTSIDE,
      sectors: [{ code: DELEGATED, name: 'TEC', role: 'MEMBRO' }],
    });
    expect(progressScope(p, inDelegated)).toEqual([DELEGATED]);
    expect(progressScope(assessorWithOrg(), target({ departmentCode: MANAGED_DEPT }))).toBeNull();
    expect(progressScope(assessorWithOrg(), assessorWithOrg())).toBe('ALL'); // o próprio
  });

  it('canManageManagers: titular de outra diretoria não nomeia; assessor sem delegação não nomeia', () => {
    const titular = withOrg({ org: makeOrg({ appointableUnits: [MANAGED_DEPT, MANAGED_SECTOR] }) });
    expect(canManageManagers(titular, MANAGED_DEPT)).toBe(true);
    expect(canManageManagers(titular, OUTSIDE)).toBe(false);
    expect(canManageManagers(titular, COVERED)).toBe(false);
    expect(canManageManagers(assessorWithOrg(), MANAGED_DEPT)).toBe(false);
    // ser gerente (ou cobrir) não dá o direito de nomear
    expect(canManageManagers(withOrg(), MANAGED_DEPT)).toBe(false);
    expect(canManageManagers(withOrg({ org: undefined }), MANAGED_DEPT)).toBe(false);
    expect(canManageManagers(withOrg({ status: 'INATIVO', org: makeOrg({ appointableUnits: [OUTSIDE] }) }), OUTSIDE)).toBe(false);
  });
});

describe('Negócios e solicitações', () => {
  const req = (toDept: string) => ({ requesterId: 'x', handlerId: null, fromDept: OUTSIDE, toDept });

  it('canAssignLeads: gerência/cobertura de NEGOCIOS; fora não', () => {
    expect(canAssignLeads(withOrg({ org: makeOrg({ coveredUnits: [OUTSIDE] }) }))).toBe(true);
    expect(canAssignLeads(withOrg({ org: makeOrg({ managedUnits: [OUTSIDE] }) }))).toBe(true);
    expect(canAssignLeads(withOrg())).toBe(false);
    expect(canAssignLeads(assessorWithOrg())).toBe(false);
  });

  it('canDeleteRequest: gerência/cobertura do departamento de destino', () => {
    expect(canDeleteRequest(withOrg(), req(COVERED))).toBe(true);
    expect(canDeleteRequest(withOrg(), req(MANAGED_DEPT))).toBe(true);
    expect(canDeleteRequest(withOrg(), req(OUTSIDE))).toBe(false);
    expect(canDeleteRequest(assessorWithOrg(), req(MANAGED_DEPT))).toBe(false);
  });
});

describe('personType / personTitle', () => {
  it('com org: só a gerência oficial define o tipo; cobertura e delegação não', () => {
    expect(personType(withOrg())).toBe('GERENTE_DEPARTAMENTO');
    expect(personType(withOrg({ org: makeOrg({ managedUnits: [MANAGED_SECTOR] }) }))).toBe('GERENTE_SETOR');
    expect(
      personType(withOrg({ org: makeOrg({ coveredUnits: [COVERED], delegatedUnits: [DELEGATED] }) })),
    ).toBe('ASSESSOR');
    expect(personType(assessorWithOrg())).toBe('ASSESSOR');
  });

  it('sem org: mantém a derivação legada', () => {
    expect(personType(withOrg({ org: undefined }))).toBe('GERENTE_DEPARTAMENTO');
    expect(personType(makePerson({ sectors: [{ code: MANAGED_SECTOR, name: 'D', role: 'GERENTE' }] }))).toBe(
      'GERENTE_SETOR',
    );
  });

  it('personTitle usa as unidades oficialmente geridas', () => {
    expect(personTitle(withOrg({ org: makeOrg({ managedUnits: [MANAGED_DEPT] }) }))).toBe('Gerente de Mídias');
    expect(personTitle(withOrg({ org: makeOrg({ managedUnits: [MANAGED_SECTOR] }) }))).toBe(
      'Gerente de Design e Concepção',
    );
  });

  it('quem só cobre: cargo oficial puro e rótulo de cobertura separado', () => {
    const cobre = { ...assessorWithOrg(), org: makeOrg({ coveredUnits: [COVERED] }) };
    expect(personType(cobre)).toBe('ASSESSOR');
    expect(personTitle(cobre)).toBe('Assessor(a) de Mídias');
    expect(personActingLabels(cobre)).toEqual([ACTING_BY_COVERAGE_LABEL]);
  });

  it('quem só tem delegação: cargo oficial puro e rótulo de delegação separado', () => {
    const delega = { ...assessorWithOrg(), org: makeOrg({ delegatedUnits: [DELEGATED] }) };
    expect(personType(delega)).toBe('ASSESSOR');
    expect(personTitle(delega)).toBe('Assessor(a) de Mídias');
    expect(personActingLabels(delega)).toEqual([ACTING_BY_DELEGATION_LABEL]);
    const semDepto = { ...delega, departmentCode: null };
    expect(personTitle(semDepto)).toBe('Assessor(a)');
    expect(personActingLabels(semDepto)).toEqual([ACTING_BY_DELEGATION_LABEL]);
  });

  it('cobertura e delegação juntas somam os dois rótulos; sem exercício, vazio', () => {
    const ambos = { ...assessorWithOrg(), org: makeOrg({ coveredUnits: [COVERED], delegatedUnits: [DELEGATED] }) };
    expect(personTitle(ambos)).toBe('Assessor(a) de Mídias');
    expect(personActingLabels(ambos)).toEqual([ACTING_BY_COVERAGE_LABEL, ACTING_BY_DELEGATION_LABEL]);
    expect(personTitle(assessorWithOrg())).toBe('Assessor(a) de Mídias');
    expect(personActingLabels(assessorWithOrg())).toEqual([]);
  });

  it('gerente oficial e ninguém não têm rótulo de exercício, mesmo cobrindo outra unidade', () => {
    expect(personTitle(withOrg())).toBe('Gerente de Mídias');
    expect(personActingLabels(withOrg())).toEqual([]);
    expect(personActingLabels(null)).toEqual([]);
    expect(personActingLabels(undefined)).toEqual([]);
  });

  it('actingLabel: OFFICIAL e ausência não têm rótulo', () => {
    expect(actingLabel('OFFICIAL')).toBeNull();
    expect(actingLabel(null)).toBeNull();
    expect(actingLabel('COVERAGE')).toBe(ACTING_BY_COVERAGE_LABEL);
    expect(actingLabel('DELEGATION')).toBe(ACTING_BY_DELEGATION_LABEL);
  });
});

describe('Presidência e Vice mantêm as permissões atuais', () => {
  const globals: Person[] = [
    makePerson({ id: 'pres', globalRole: 'PRESIDENTE' }),
    makePerson({ id: 'vice', globalRole: 'VICE_PRESIDENTE' }),
  ];

  for (const withOrgData of [false, true]) {
    for (const g of globals) {
      const actor = withOrgData ? { ...g, org: makeOrg() } : g;
      const label = `${g.globalRole} ${withOrgData ? 'com' : 'sem'} org`;

      it(`${label}: vê/edita tudo, aprova, nomeia, gere setores e vê auditoria`, () => {
        for (const c of [MANAGED_DEPT, MANAGED_SECTOR, COVERED, OUTSIDE]) {
          expect(canViewUnit(actor, c)).toBe(true);
          expect(canEditUnit(actor, c)).toBe(true);
          expect(canManageManagers(actor, c)).toBe(true);
        }
        expect(canApproveUserInto(actor, OUTSIDE)).toBe(true);
        expect(canManageSectorMembers(actor, MANAGED_SECTOR)).toBe(true);
        expect(canViewPendingUsers(actor)).toBe(true);
        expect(canViewAudit(actor)).toBe(true);
        expect(canAssignLeads(actor)).toBe(true);
        expect(canManageOrgRoles(actor)).toBe(true);
        expect(canDeactivate(actor, target({ departmentCode: OUTSIDE }))).toBe(true);
        expect(progressScope(actor, target())).toBe('ALL');
        expect(canViewProjectSummary(actor)).toBe(true);
      });

      it(`${label}: tipo e título continuam os globais`, () => {
        expect(personType(actor)).toBe(g.globalRole);
      });
    }
  }

  it('Presidente sem org não ganha papel de gerente nem delegação por isso', () => {
    expect(isUnitManager(globals[0], OUTSIDE)).toBe(false);
    expect(canDelegateManager(globals[0], OUTSIDE)).toBe(false);
    expect(canActOnStage(globals[0], OUTSIDE)).toBe(false);
  });

  it('quem não é global não gerencia papéis da organização', () => {
    expect(canManageOrgRoles(withOrg())).toBe(false);
    expect(canManageOrgRoles(null)).toBe(false);
  });
});

describe('delegação e projetos', () => {
  it('canDelegateManager: só quem COBRE a unidade (não gerente oficial, não delegado)', () => {
    const p = withOrg();
    expect(canDelegateManager(p, COVERED)).toBe(true);
    expect(canDelegateManager(p, MANAGED_DEPT)).toBe(false);
    expect(canDelegateManager(p, DELEGATED)).toBe(false);
    expect(canDelegateManager(p, OUTSIDE)).toBe(false);
    expect(canDelegateManager(withOrg({ org: undefined }), COVERED)).toBe(false);
    expect(canDelegateManager(assessorWithOrg(), COVERED)).toBe(false);
  });

  it('canRevokeDelegation: quem concedeu, Presidência ou Vice; delegado e outros não', () => {
    const d = { grantedById: 'granter' };
    expect(canRevokeDelegation(makePerson({ id: 'granter' }), d)).toBe(true);
    expect(canRevokeDelegation(makePerson({ id: 'pres', globalRole: 'PRESIDENTE' }), d)).toBe(true);
    expect(canRevokeDelegation(makePerson({ id: 'vice', globalRole: 'VICE_PRESIDENTE' }), d)).toBe(true);
    expect(canRevokeDelegation(withOrg(), d)).toBe(false);
    expect(canRevokeDelegation(makePerson({ id: 'granter', status: 'INATIVO' }), d)).toBe(false);
  });

  it('canActOnStage / canHandleClientPendency: gerência (inclusive coberta/delegada) da unidade da etapa', () => {
    const p = withOrg();
    for (const c of [MANAGED_DEPT, COVERED, DELEGATED]) {
      expect(canActOnStage(p, c)).toBe(true);
      expect(canHandleClientPendency(p, c)).toBe(true);
    }
    expect(canActOnStage(p, OUTSIDE)).toBe(false);
    expect(canHandleClientPendency(p, OUTSIDE)).toBe(false);
    expect(canActOnStage(assessorWithOrg(), MANAGED_DEPT)).toBe(false);
  });

  it('Diretoria de Projetos trata pendência do cliente em qualquer unidade, mas não age na etapa', () => {
    const dir = makePerson({ org: makeOrg({ projectAuthority: true }) });
    expect(isProjectDirector(dir)).toBe(true);
    expect(canHandleClientPendency(dir, OUTSIDE)).toBe(true);
    expect(canActOnStage(dir, OUTSIDE)).toBe(false);
    expect(isProjectDirector(makePerson({ status: 'INATIVO', org: makeOrg({ projectAuthority: true }) }))).toBe(false);
  });

  describe('canViewProjectDetail', () => {
    const facts = (units: string[], team: string[] = []) => ({
      participatingUnitCodes: units,
      activeTeamMemberIds: team,
    });

    it('gerente oficial, coberto e delegado de unidade participante veem', () => {
      const p = withOrg();
      for (const c of [MANAGED_DEPT, COVERED, DELEGATED]) {
        expect(canViewProjectDetail(p, facts([c]))).toBe(true);
      }
    });

    it('membro da equipe ativa vê; assessor fora da equipe e de unidade não gerida não vê', () => {
      expect(canViewProjectDetail(assessorWithOrg(), facts([OUTSIDE], ['asr']))).toBe(true);
      expect(canViewProjectDetail(assessorWithOrg(), facts([OUTSIDE], ['other']))).toBe(false);
      expect(canViewProjectDetail(withOrg(), facts([OUTSIDE]))).toBe(false);
    });

    it('Diretoria de Projetos vê qualquer projeto; inativo nunca', () => {
      const dir = makePerson({ org: makeOrg({ projectAuthority: true }) });
      expect(canViewProjectDetail(dir, facts([OUTSIDE]))).toBe(true);
      expect(canViewProjectDetail(withOrg({ status: 'INATIVO' }), facts([MANAGED_DEPT]))).toBe(false);
      expect(canViewProjectDetail(null, facts([MANAGED_DEPT]))).toBe(false);
    });

    it('sem org: gerente legado de unidade participante vê', () => {
      expect(canViewProjectDetail(withOrg({ org: undefined }), facts([MANAGED_DEPT]))).toBe(true);
      expect(canViewProjectDetail(withOrg({ org: undefined }), facts([COVERED]))).toBe(false);
    });

    // DECISÃO CONFIRMADA (R8.3 / D-21): Presidente e Vice ativos veem o detalhe completo dos projetos,
    // sem exigir `org.projectAuthority`, equipe ou unidade participante.
    describe('DECISÃO CONFIRMADA R8.3/D-21: Presidente/Vice veem o detalhe de qualquer projeto', () => {
      const presidente = makePerson({ id: 'pres', globalRole: 'PRESIDENTE', org: makeOrg() });
      const vice = makePerson({ id: 'vice', globalRole: 'VICE_PRESIDENTE', org: makeOrg() });

      it('Presidente e Vice sem projectAuthority, fora da equipe e sem unidade, veem', () => {
        expect(canViewProjectDetail(presidente, facts([OUTSIDE]))).toBe(true);
        expect(canViewProjectDetail(vice, facts([OUTSIDE]))).toBe(true);
        expect(canViewProjectDetail({ ...presidente, org: undefined }, facts([]))).toBe(true);
      });

      it('Presidente/Vice inativo ou pendente não vê', () => {
        for (const status of ['INATIVO', 'PENDENTE'] as const) {
          expect(canViewProjectDetail({ ...presidente, status }, facts([OUTSIDE]))).toBe(false);
          expect(canViewProjectDetail({ ...vice, status }, facts([OUTSIDE]))).toBe(false);
        }
      });

      it('não ganha permissão de escrita de etapa por isso', () => {
        expect(canActOnStage(presidente, OUTSIDE)).toBe(false);
        expect(canHandleClientPendency(presidente, OUTSIDE)).toBe(false);
        expect(isProjectDirector(presidente)).toBe(false);
        expect(canViewProjectSummary(presidente)).toBe(true);
      });
    });
  });
});

describe('gerador arbPersonWithOrg', () => {
  it('propriedade: o ator nunca gerencia o que está fora dos seus conjuntos', () => {
    fc.assert(
      fc.property(arbPersonWithOrg(), fc.constantFrom('NEGOCIOS', 'GENTE', 'TEC_SOFTWARE', 'MIDIAS'), (p, unit) => {
        const inSets =
          p.org!.managedUnits.includes(unit) ||
          p.org!.coveredUnits.includes(unit) ||
          p.org!.delegatedUnits.includes(unit);
        expect(isUnitManager(p, unit)).toBe(inSets);
        expect(canActOnStage(p, unit)).toBe(inSets);
      }),
      { numRuns: 100 },
    );
  });

  it('propriedade: com org vazio nenhuma função de gerência concede acesso', () => {
    fc.assert(
      fc.property(arbPersonWithOrg(), (p) => {
        const empty = { ...p, org: makeOrg() };
        expect(managerUnitCodes(empty).size).toBe(0);
        expect(canViewAudit(empty)).toBe(false);
        expect(canViewPendingUsers(empty)).toBe(false);
      }),
      { numRuns: 100 },
    );
  });
});

describe('D-50: visibleUnitCodes, ferramentas de Negócios e solicitações com cobertura/delegação', () => {
  it('visibleUnitCodes inclui unidades cobertas e delegadas quando há org', () => {
    const codes = visibleUnitCodes(withOrg()) ?? [];
    expect(codes).toEqual(expect.arrayContaining([MANAGED_DEPT, MANAGED_SECTOR, COVERED, DELEGATED]));
    expect(codes).not.toContain(OUTSIDE);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('visibleUnitCodes sem org mantém só departamento e setores; Presidência continua null', () => {
    expect(visibleUnitCodes(withOrg({ org: undefined }))).toEqual([MANAGED_DEPT, MANAGED_SECTOR]);
    expect(visibleUnitCodes(withOrg({ org: undefined, orgUnavailable: true }))).toEqual([MANAGED_DEPT, MANAGED_SECTOR]);
    expect(visibleUnitCodes(withOrg({ globalRole: 'PRESIDENTE' }))).toBeNull();
  });

  it('assessor sem delegação não vê unidade vaga', () => {
    expect(visibleUnitCodes(assessorWithOrg())).toEqual([MANAGED_DEPT, MANAGED_SECTOR]);
  });

  it('canUseNegociosTools/canAssignLeads: delegado ou cobertura de NEGOCIOS sim; sem delegação não', () => {
    const del = withOrg({ org: makeOrg({ delegatedUnits: [OUTSIDE] }) });
    const cov = withOrg({ org: makeOrg({ coveredUnits: [OUTSIDE] }) });
    for (const p of [del, cov]) {
      expect(canUseNegociosTools(p)).toBe(true);
      expect(canAssignLeads(p)).toBe(true);
    }
    expect(canUseNegociosTools(withOrg())).toBe(false);
    expect(canAssignLeads(withOrg())).toBe(false);
  });

  it('solicitação: gerente por cobertura do departamento de destino vê e atende; os demais não', () => {
    const req = { requesterId: 'x', handlerId: null, fromDept: OUTSIDE, toDept: COVERED };
    expect(canViewRequest(withOrg(), req)).toBe(true);
    expect(canHandleRequest(withOrg(), req)).toBe(true);
    const other = { ...req, toDept: 'ADMJURFIN', fromDept: OUTSIDE };
    expect(canViewRequest(withOrg(), other)).toBe(false);
    expect(canHandleRequest(assessorWithOrg(), req)).toBe(false);
  });
});
