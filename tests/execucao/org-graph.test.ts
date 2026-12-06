import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { coverageChain, derivePersonOrg, unitAuthority } from '../../lib/org/graph';
import type { OrgSnapshot } from '../../lib/org/types';
import { arbOrgSnapshot } from './support/arb-org';

/** Estrutura inicial D-16 (Req. 11.2). */
function d16(over: Partial<OrgSnapshot> = {}): OrgSnapshot {
  const unitSuperior: Record<string, string> = {
    ADMJURFIN: 'VICE_PRESIDENCIA',
    GENTE: 'VICE_PRESIDENCIA',
    NEGOCIOS: 'DIRETORIA_COMERCIAL',
    MIDIAS: 'DIRETORIA_COMERCIAL',
    DESIGN_CONCEPCAO: 'DIRETORIA_PROJETOS',
    TEC_SOFTWARE: 'DIRETORIA_PROJETOS',
    DADOS_INTELIGENCIA: 'DIRETORIA_PROJETOS',
    CIENCIA_CONSULTORIA: 'DIRETORIA_PROJETOS',
    ENG_INOVACAO: 'DIRETORIA_PROJETOS',
  };
  return {
    roles: [
      { code: 'PRESIDENCIA', reportsToCode: null, isProjectAuthority: false },
      { code: 'VICE_PRESIDENCIA', reportsToCode: 'PRESIDENCIA', isProjectAuthority: false },
      { code: 'DIRETORIA_PROJETOS', reportsToCode: 'PRESIDENCIA', isProjectAuthority: true },
      { code: 'DIRETORIA_COMERCIAL', reportsToCode: 'PRESIDENCIA', isProjectAuthority: false },
    ],
    unitSuperior,
    roleHolders: {
      PRESIDENCIA: ['pres'],
      VICE_PRESIDENCIA: ['vice'],
      DIRETORIA_PROJETOS: ['dirproj'],
      DIRETORIA_COMERCIAL: ['dircom'],
    },
    managers: {},
    delegations: [],
    ...over,
  };
}

describe('unitAuthority', () => {
  it('gerente oficial ativo -> MANAGED', () => {
    const s = d16({ managers: { NEGOCIOS: { userId: 'g1', active: true } } });
    expect(unitAuthority(s, 'NEGOCIOS')).toEqual({ status: 'MANAGED', managerId: 'g1' });
  });

  it('gerente oficial inativo -> vacância coberta pelo Superior_da_Unidade', () => {
    const s = d16({ managers: { NEGOCIOS: { userId: 'g1', active: false } } });
    expect(unitAuthority(s, 'NEGOCIOS')).toEqual({
      status: 'VACANT',
      responsibleRole: 'DIRETORIA_COMERCIAL',
      responsibleIds: ['dircom'],
      delegateIds: [],
    });
  });

  it('cobertura no 1º nível da cadeia', () => {
    const a = unitAuthority(d16(), 'TEC_SOFTWARE');
    expect(a).toMatchObject({ status: 'VACANT', responsibleRole: 'DIRETORIA_PROJETOS', responsibleIds: ['dirproj'] });
  });

  it('cobertura só no 2º nível quando o Superior_da_Unidade não tem titular', () => {
    const s = d16({
      roleHolders: { PRESIDENCIA: ['pres'], VICE_PRESIDENCIA: [], DIRETORIA_PROJETOS: ['dirproj'] },
    });
    expect(unitAuthority(s, 'GENTE')).toMatchObject({
      status: 'VACANT',
      responsibleRole: 'PRESIDENCIA',
      responsibleIds: ['pres'],
    });
  });

  it('sem titular em toda a cadeia e sem delegação -> UNMANAGED', () => {
    const s = d16({ roleHolders: {} });
    expect(unitAuthority(s, 'GENTE')).toEqual({ status: 'UNMANAGED' });
  });

  it('unidade sem Superior_da_Unidade e sem gerente -> UNMANAGED', () => {
    expect(unitAuthority(d16(), 'DESCONHECIDA')).toEqual({ status: 'UNMANAGED' });
  });

  it('delegação mantém a unidade operável sem titular na cadeia', () => {
    const s = d16({
      roleHolders: {},
      delegations: [{ unitCode: 'GENTE', delegateId: 'ass', delegateActive: true }],
    });
    expect(unitAuthority(s, 'GENTE')).toMatchObject({
      status: 'VACANT',
      responsibleIds: [],
      delegateIds: ['ass'],
    });
  });

  it('delegação de assessor inativo não conta', () => {
    const s = d16({
      roleHolders: {},
      delegations: [{ unitCode: 'GENTE', delegateId: 'ass', delegateActive: false }],
    });
    expect(unitAuthority(s, 'GENTE')).toEqual({ status: 'UNMANAGED' });
  });

  it('delegação deixa de ser eficaz quando entra gerente ativo', () => {
    const s = d16({
      managers: { GENTE: { userId: 'g2', active: true } },
      delegations: [{ unitCode: 'GENTE', delegateId: 'ass', delegateActive: true }],
    });
    expect(unitAuthority(s, 'GENTE')).toEqual({ status: 'MANAGED', managerId: 'g2' });
    const org = derivePersonOrg(s, 'ass', ['GENTE']);
    expect(org.delegatedUnits).toEqual([]);
  });
});

describe('coverageChain', () => {
  it('sobe do Superior_da_Unidade até o topo', () => {
    expect(coverageChain(d16(), 'GENTE')).toEqual(['VICE_PRESIDENCIA', 'PRESIDENCIA']);
  });

  it('não repete papéis em ciclo e ignora papel inexistente', () => {
    const s = d16({
      roles: [
        { code: 'A', reportsToCode: 'B', isProjectAuthority: false },
        { code: 'B', reportsToCode: 'A', isProjectAuthority: false },
      ],
      unitSuperior: { X: 'A', Y: 'Z' },
    });
    expect(coverageChain(s, 'X')).toEqual(['A', 'B']);
    expect(coverageChain(s, 'Y')).toEqual([]);
  });

  it('sempre termina sem repetir (grafos aleatórios)', () => {
    fc.assert(
      fc.property(fc.constantFrom('U0', 'U1', 'U2', 'U3', 'U4', 'U5'), arbOrgSnapshot, (u, s) => {
        const chain = coverageChain(s, u);
        expect(new Set(chain).size).toBe(chain.length);
      }),
      { numRuns: 100 },
    );
  });
});

describe('estrutura inicial D-16 (Req. 11.2)', () => {
  const s = d16();

  it.each([
    ['ADMJURFIN', 'VICE_PRESIDENCIA'],
    ['GENTE', 'VICE_PRESIDENCIA'],
    ['NEGOCIOS', 'DIRETORIA_COMERCIAL'],
    ['MIDIAS', 'DIRETORIA_COMERCIAL'],
    ['DESIGN_CONCEPCAO', 'DIRETORIA_PROJETOS'],
    ['TEC_SOFTWARE', 'DIRETORIA_PROJETOS'],
    ['DADOS_INTELIGENCIA', 'DIRETORIA_PROJETOS'],
    ['CIENCIA_CONSULTORIA', 'DIRETORIA_PROJETOS'],
    ['ENG_INOVACAO', 'DIRETORIA_PROJETOS'],
  ])('%s é coberta por %s e, depois, pela Presidência', (unit, role) => {
    expect(coverageChain(s, unit)).toEqual([role, 'PRESIDENCIA']);
    const a = unitAuthority(s, unit);
    expect(a).toMatchObject({ status: 'VACANT', responsibleRole: role });
  });

  it('PersonOrg: Diretoria de Projetos cobre os cinco setores e é projectAuthority', () => {
    const units = Object.keys(s.unitSuperior);
    const org = derivePersonOrg(s, 'dirproj', units);
    expect(org.projectAuthority).toBe(true);
    expect(org.roles).toEqual(['DIRETORIA_PROJETOS']);
    expect([...org.coveredUnits].sort()).toEqual(
      ['CIENCIA_CONSULTORIA', 'DADOS_INTELIGENCIA', 'DESIGN_CONCEPCAO', 'ENG_INOVACAO', 'TEC_SOFTWARE'],
    );
    expect([...org.appointableUnits].sort()).toEqual([...org.coveredUnits].sort());
  });

  it('PersonOrg: Vice cobre AdmJurFin e Gente; Diretoria Comercial cobre Negócios e Mídias', () => {
    const units = Object.keys(s.unitSuperior);
    expect([...derivePersonOrg(s, 'vice', units).coveredUnits].sort()).toEqual(['ADMJURFIN', 'GENTE']);
    expect([...derivePersonOrg(s, 'dircom', units).coveredUnits].sort()).toEqual(['MIDIAS', 'NEGOCIOS']);
  });

  it('PersonOrg: gerente oficial só gerencia; não cobre', () => {
    const withMgr = d16({ managers: { NEGOCIOS: { userId: 'g1', active: true } } });
    const org = derivePersonOrg(withMgr, 'g1', ['NEGOCIOS']);
    expect(org.managedUnits).toEqual(['NEGOCIOS']);
    expect(org.coveredUnits).toEqual([]);
    expect(derivePersonOrg(withMgr, 'dircom', ['NEGOCIOS']).coveredUnits).toEqual([]);
  });
});
