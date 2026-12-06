import type { OrgSnapshot, PersonOrg, UnitAuthority } from './types';

function uniq(ids: readonly string[] | undefined): string[] {
  return Array.from(new Set(ids ?? []));
}

/**
 * Cadeia_de_Cobertura: do Superior_da_Unidade até o topo, sem repetir papéis (seguro contra ciclos).
 * Papéis inexistentes no snapshot interrompem a cadeia.
 */
export function coverageChain(s: OrgSnapshot, unitCode: string): string[] {
  const byCode = new Map(s.roles.map((r) => [r.code, r]));
  const chain: string[] = [];
  const visited = new Set<string>();
  let current: string | null | undefined = s.unitSuperior[unitCode];
  while (current && !visited.has(current)) {
    const role = byCode.get(current);
    if (!role) break;
    visited.add(current);
    chain.push(current);
    current = role.reportsToCode;
  }
  return chain;
}

/**
 * Situação de uma Unidade no momento da ação: gerente oficial ativo -> MANAGED; senão, VACANT com o
 * Responsavel_Imediato (titulares ativos do primeiro papel da cadeia que tenha algum) e as delegações
 * eficazes (não revogadas, assessor ativo); sem nenhum dos dois -> UNMANAGED.
 */
export function unitAuthority(s: OrgSnapshot, unitCode: string): UnitAuthority {
  const manager = s.managers[unitCode];
  if (manager && manager.active) return { status: 'MANAGED', managerId: manager.userId };

  const chain = coverageChain(s, unitCode);
  let responsibleRole = s.unitSuperior[unitCode] ?? '';
  let responsibleIds: string[] = [];
  for (const code of chain) {
    const holders = uniq(s.roleHolders[code]);
    if (holders.length > 0) {
      responsibleRole = code;
      responsibleIds = holders;
      break;
    }
  }

  const delegateIds = uniq(
    s.delegations.filter((d) => d.unitCode === unitCode && d.delegateActive).map((d) => d.delegateId),
  );

  if (responsibleIds.length === 0 && delegateIds.length === 0) return { status: 'UNMANAGED' };
  return { status: 'VACANT', responsibleRole, responsibleIds, delegateIds };
}

/** Deriva o PersonOrg de uma pessoa a partir de um snapshot. */
export function derivePersonOrg(
  s: OrgSnapshot,
  userId: string,
  unitCodes: readonly string[],
): PersonOrg {
  const heldRoles = s.roles.filter((r) => (s.roleHolders[r.code] ?? []).includes(userId));
  const managedUnits: string[] = [];
  const coveredUnits: string[] = [];
  const delegatedUnits: string[] = [];
  const appointableUnits: string[] = [];

  for (const unit of uniq(unitCodes)) {
    const auth = unitAuthority(s, unit);
    if (auth.status === 'MANAGED' && auth.managerId === userId) managedUnits.push(unit);
    if (auth.status === 'VACANT') {
      if (auth.responsibleIds.includes(userId)) coveredUnits.push(unit);
      if (auth.delegateIds.includes(userId)) delegatedUnits.push(unit);
    }
    const superior = s.unitSuperior[unit];
    if (superior && (s.roleHolders[superior] ?? []).includes(userId)) appointableUnits.push(unit);
  }

  return {
    roles: heldRoles.map((r) => r.code),
    projectAuthority: heldRoles.some((r) => r.isProjectAuthority),
    managedUnits,
    coveredUnits,
    delegatedUnits,
    appointableUnits,
  };
}
