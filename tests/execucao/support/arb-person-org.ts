import fc from 'fast-check';
import {
  DEPARTMENT_CODES,
  SECTOR_CODES,
  type DepartmentCode,
  type Person,
  type SectorCode,
} from '../../../lib/permissions';
import type { PersonOrg } from '../../../lib/org/types';

/** Gerador de pessoas com `org` para os testes da matriz de permissões (execucao-projetos). */

export const ALL_UNIT_CODES: string[] = [...DEPARTMENT_CODES, ...SECTOR_CODES];

export const arbUnitCodeReal: fc.Arbitrary<string> = fc.constantFrom(...ALL_UNIT_CODES);

const arbUnitSubset = fc.uniqueArray(arbUnitCodeReal, { maxLength: 4 });

/** `PersonOrg` arbitrário; os conjuntos podem se sobrepor (a precedência é testada à parte). */
export const arbPersonOrg: fc.Arbitrary<PersonOrg> = fc
  .record({
    roles: fc.uniqueArray(fc.constantFrom('PRES', 'VICE', 'DIR_PROJ', 'DIR_COM'), { maxLength: 2 }),
    projectAuthority: fc.boolean(),
    managedUnits: arbUnitSubset,
    coveredUnits: arbUnitSubset,
    delegatedUnits: arbUnitSubset,
    appointableUnits: arbUnitSubset,
  })
  .map((o) => o as PersonOrg);

export function makePerson(overrides: Partial<Person> = {}): Person {
  return {
    id: 'p1',
    status: 'ATIVO',
    globalRole: null,
    departmentCode: null,
    departmentRole: null,
    sectors: [],
    ...overrides,
  };
}

export function makeOrg(overrides: Partial<PersonOrg> = {}): PersonOrg {
  return {
    roles: [],
    projectAuthority: false,
    managedUnits: [],
    coveredUnits: [],
    delegatedUnits: [],
    appointableUnits: [],
    ...overrides,
  };
}

interface Options {
  /** Força `org` presente. Padrão: sempre presente. */
  status?: Person['status'];
  globalRole?: Person['globalRole'] | 'ANY';
}

/**
 * Pessoa com `org`. Sem `globalRole` por padrão (Presidente/Vice não têm departamento);
 * use `globalRole: 'ANY'` para incluí-los (sem departamento nem setores).
 */
export function arbPersonWithOrg(opts: Options = {}): fc.Arbitrary<Person> {
  const arbGlobal: fc.Arbitrary<Person['globalRole']> =
    opts.globalRole === 'ANY'
      ? fc.constantFrom<Person['globalRole']>(null, null, 'PRESIDENTE', 'VICE_PRESIDENTE')
      : fc.constant(opts.globalRole ?? null);

  return fc
    .tuple(
      fc.constantFrom('a', 'b', 'c', 'd'),
      arbGlobal,
      fc.option(fc.constantFrom<DepartmentCode>(...DEPARTMENT_CODES), { nil: null }),
      fc.uniqueArray(fc.constantFrom<SectorCode>(...SECTOR_CODES), { maxLength: 3 }),
      arbPersonOrg,
    )
    .map(([id, globalRole, dept, sectors, org]) => {
      const isGlobalRole = globalRole !== null;
      return {
        id,
        status: opts.status ?? 'ATIVO',
        globalRole,
        departmentCode: isGlobalRole ? null : dept,
        departmentRole: null,
        sectors: isGlobalRole
          ? []
          : sectors.map((code) => ({ code, name: code, role: 'MEMBRO' as const })),
        org,
      } satisfies Person;
    });
}
