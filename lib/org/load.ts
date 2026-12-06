import 'server-only';
/**
 * Leitura da estrutura organizacional no servidor.
 *
 * Regras desta camada (decisão de autorização do dono):
 *  - NÃO há carga por requisição autenticada. Cada ação protegida chama `loadActorOrgForUnits` com as
 *    unidades que ela toca e lê só as relações relevantes (escopada).
 *  - Dados lidos NA HORA, sem memoização nem cache entre requisições: uma delegação revogada deixa
 *    de valer na próxima leitura. Não guarde resultados destas funções em variáveis de módulo.
 *  - Qualquer erro de leitura lança `OrgUnavailableError` (503, ORG_UNAVAILABLE). Nunca devolve org
 *    vazio ou parcial em silêncio. Vale para todos, inclusive Presidência e Vice.
 *  - Nunca recebe permissões do cliente. As regras puras (`graph.ts`) não foram reescritas.
 * Requisitos 4.18 e 11.9.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { derivePersonOrg, unitAuthority } from './graph';
import { OrgUnavailableError } from './errors';
import type { OrgSnapshot, PersonOrg, UnitAuthority } from './types';

export { OrgUnavailableError } from './errors';

/** Aceita o cliente padrão ou o `tx` de uma transação (as ações de escrita leem dentro dela). */
export type OrgDb = Prisma.TransactionClient;

export interface LoadedOrg {
  snapshot: OrgSnapshot;
  /** Códigos de todas as unidades (departamentos e setores). */
  unitCodes: string[];
}

/** Registra só o tipo do erro (a mensagem pode conter dados de conexão) e devolve o erro 503. */
function unavailable(error: unknown): OrgUnavailableError {
  if (error instanceof OrgUnavailableError) return error;
  const e = error as { name?: string; code?: string };
  console.error('[org] falha ao ler a hierarquia:', e?.name ?? 'Error', e?.code ?? '');
  return new OrgUnavailableError();
}

/**
 * Snapshot da hierarquia INTEIRA. Carga ampla: use só onde a ação realmente precisa de tudo
 * (ex.: `/api/me`, orientação da interface). Para ações protegidas prefira `loadActorOrgForUnits`.
 */
export async function loadOrgSnapshot(db: OrgDb = prisma): Promise<LoadedOrg> {
  try {
    return await readFullSnapshot(db);
  } catch (error) {
    throw unavailable(error);
  }
}

async function readFullSnapshot(db: OrgDb): Promise<LoadedOrg> {
  const [roles, holders, globalUsers, assignments, delegations, units] = await Promise.all([
    db.orgRole.findMany({
      select: {
        id: true,
        code: true,
        globalRole: true,
        isProjectAuthority: true,
        reportsTo: { select: { code: true } },
      },
    }),
    db.orgRoleHolder.findMany({
      where: { revokedAt: null, user: { status: 'ATIVO' } },
      select: { userId: true, role: { select: { code: true } } },
    }),
    db.user.findMany({
      where: { status: 'ATIVO', globalRole: { not: null } },
      select: { id: true, globalRole: true },
    }),
    db.unitManagerAssignment.findMany({
      select: { userId: true, unit: { select: { code: true } }, user: { select: { status: true } } },
    }),
    db.managerDelegation.findMany({
      where: { revokedAt: null },
      select: {
        delegateId: true,
        unit: { select: { code: true } },
        delegate: { select: { status: true } },
      },
    }),
    db.unit.findMany({ select: { code: true, reportsToRole: { select: { code: true } } } }),
  ]);

  const roleHolders: Record<string, string[]> = {};
  const add = (roleCode: string, userId: string) => {
    const list = (roleHolders[roleCode] ??= []);
    if (!list.includes(userId)) list.push(userId);
  };
  // Papéis de fonte `globalRole`: titulares são os usuários ATIVOS com esse globalRole.
  for (const r of roles) {
    if (!r.globalRole) continue;
    for (const u of globalUsers) if (u.globalRole === r.globalRole) add(r.code, u.id);
  }
  for (const h of holders) add(h.role.code, h.userId);

  const unitSuperior: Record<string, string> = {};
  const managers: OrgSnapshot['managers'] = {};
  for (const u of units) {
    if (u.reportsToRole) unitSuperior[u.code] = u.reportsToRole.code;
    managers[u.code] = null;
  }
  for (const a of assignments) {
    managers[a.unit.code] = { userId: a.userId, active: a.user.status === 'ATIVO' };
  }

  return {
    unitCodes: units.map((u) => u.code),
    snapshot: {
      roles: roles.map((r) => ({
        code: r.code,
        reportsToCode: r.reportsTo?.code ?? null,
        isProjectAuthority: r.isProjectAuthority,
      })),
      unitSuperior,
      roleHolders,
      managers,
      delegations: delegations.map((d) => ({
        unitCode: d.unit.code,
        delegateId: d.delegateId,
        delegateActive: d.delegate.status === 'ATIVO',
      })),
    },
  };
}

/** `PersonOrg` de uma pessoa sobre a hierarquia inteira (carga ampla, fail-closed). */
export async function loadPersonOrg(userId: string, db: OrgDb = prisma): Promise<PersonOrg> {
  const { snapshot, unitCodes } = await loadOrgSnapshot(db);
  return derivePersonOrg(snapshot, userId, unitCodes);
}

// ───────────────────────────── Carga escopada por ação ─────────────────────────────

const MAX_CHAIN_DEPTH = 16;

interface ScopeOptions {
  /** Inclui os papéis `isProjectAuthority` (e seus titulares) na leitura. */
  projectAuthority?: boolean;
}

/**
 * Lê SÓ o que as unidades pedidas precisam: as unidades, `UnitManagerAssignment` e delegações
 * delas, a cadeia de cobertura (papéis e titulares apenas desses papéis) e os papéis da própria
 * pessoa (para `appointableUnits`, `roles` e, se pedido, `projectAuthority`).
 * Sem cache: cada chamada vai ao banco.
 */
async function readScopedSnapshot(
  db: OrgDb,
  unitCodes: readonly string[],
  person: { id: string; status: string; globalRole: string | null } | null,
  opts: ScopeOptions,
): Promise<OrgSnapshot> {
  const codes = Array.from(new Set(unitCodes));
  const personActive = !!person && person.status === 'ATIVO';

  type RoleRow = {
    code: string;
    globalRole: string | null;
    isProjectAuthority: boolean;
    reportsTo: { code: string } | null;
  };
  const roleSelect = {
    code: true,
    globalRole: true,
    isProjectAuthority: true,
    reportsTo: { select: { code: true } },
  } as const;

  const [units, assignments, delegations, ownHoldings, authorityRoles, ownGlobalRoles] = await Promise.all([
    codes.length
      ? db.unit.findMany({
          where: { code: { in: codes } },
          select: { code: true, reportsToRole: { select: { code: true } } },
        })
      : Promise.resolve([]),
    codes.length
      ? db.unitManagerAssignment.findMany({
          where: { unit: { code: { in: codes } } },
          select: { userId: true, unit: { select: { code: true } }, user: { select: { status: true } } },
        })
      : Promise.resolve([]),
    codes.length
      ? db.managerDelegation.findMany({
          where: { revokedAt: null, unit: { code: { in: codes } } },
          select: {
            delegateId: true,
            unit: { select: { code: true } },
            delegate: { select: { status: true } },
          },
        })
      : Promise.resolve([]),
    personActive
      ? db.orgRoleHolder.findMany({
          where: { userId: person!.id, revokedAt: null },
          select: { role: { select: { code: true } } },
        })
      : Promise.resolve([]),
    opts.projectAuthority
      ? db.orgRole.findMany({ where: { isProjectAuthority: true }, select: roleSelect })
      : Promise.resolve([]),
    personActive && person!.globalRole
      ? db.orgRole.findMany({ where: { globalRole: person!.globalRole as never }, select: roleSelect })
      : Promise.resolve([]),
  ]);

  // Papéis: cadeia de cobertura das unidades (um nível por consulta) + papéis da pessoa/autoridade.
  const roleByCode = new Map<string, RoleRow>();
  for (const r of [...authorityRoles, ...ownGlobalRoles] as RoleRow[]) roleByCode.set(r.code, r);
  const unitRoots = new Set<string>();
  for (const u of units) if (u.reportsToRole) unitRoots.add(u.reportsToRole.code);
  const fetchRoles = async (names: string[]) => {
    const rows = (await db.orgRole.findMany({ where: { code: { in: names } }, select: roleSelect })) as RoleRow[];
    for (const r of rows) roleByCode.set(r.code, r);
    return rows;
  };
  // Cadeia de cobertura: um nível por consulta, só a partir dos superiores das unidades pedidas.
  const visited = new Set<string>();
  let frontier = [...unitRoots];
  for (let depth = 0; frontier.length > 0 && depth < MAX_CHAIN_DEPTH; depth++) {
    const todo = frontier.filter((c) => !visited.has(c));
    todo.forEach((c) => visited.add(c));
    const unknown = todo.filter((c) => !roleByCode.has(c));
    if (unknown.length) await fetchRoles(unknown);
    frontier = [];
    for (const c of todo) {
      const up = roleByCode.get(c)?.reportsTo?.code;
      if (up && !visited.has(up) && !frontier.includes(up)) frontier.push(up);
    }
  }
  // Papéis da própria pessoa (só a definição; a cadeia deles não interessa a esta ação).
  const ownMissing = ownHoldings.map((h) => h.role.code).filter((c) => !roleByCode.has(c));
  if (ownMissing.length) await fetchRoles(Array.from(new Set(ownMissing)));

  // Titulares só dos papéis da cadeia das unidades pedidas (e dos papéis de autoridade, se pedidos).
  const chainCodes = new Set<string>();
  for (const root of unitRoots) {
    let cur: string | undefined = root;
    const seen = new Set<string>();
    while (cur && !seen.has(cur) && roleByCode.has(cur)) {
      seen.add(cur);
      chainCodes.add(cur);
      cur = roleByCode.get(cur)!.reportsTo?.code;
    }
  }
  for (const r of authorityRoles as RoleRow[]) chainCodes.add(r.code);
  const holderRoleCodes = Array.from(chainCodes);
  const holderGlobalRoles = Array.from(
    new Set(holderRoleCodes.map((c) => roleByCode.get(c)?.globalRole).filter((g): g is string => !!g)),
  );

  const [holders, globalUsers] = await Promise.all([
    holderRoleCodes.length
      ? db.orgRoleHolder.findMany({
          where: { revokedAt: null, user: { status: 'ATIVO' }, role: { code: { in: holderRoleCodes } } },
          select: { userId: true, role: { select: { code: true } } },
        })
      : Promise.resolve([]),
    holderGlobalRoles.length
      ? db.user.findMany({
          where: { status: 'ATIVO', globalRole: { in: holderGlobalRoles as never[] } },
          select: { id: true, globalRole: true },
        })
      : Promise.resolve([]),
  ]);

  const roleHolders: Record<string, string[]> = {};
  const add = (roleCode: string, userId: string) => {
    const list = (roleHolders[roleCode] ??= []);
    if (!list.includes(userId)) list.push(userId);
  };
  for (const code of holderRoleCodes) {
    const g = roleByCode.get(code)?.globalRole;
    if (!g) continue;
    for (const u of globalUsers) if (u.globalRole === g) add(code, u.id);
  }
  for (const h of holders) add(h.role.code, h.userId);
  if (personActive) {
    for (const h of ownHoldings) add(h.role.code, person!.id);
    for (const r of ownGlobalRoles as RoleRow[]) add(r.code, person!.id);
  }

  const unitSuperior: Record<string, string> = {};
  const managers: OrgSnapshot['managers'] = {};
  for (const code of codes) managers[code] = null;
  for (const u of units) if (u.reportsToRole) unitSuperior[u.code] = u.reportsToRole.code;
  for (const a of assignments) managers[a.unit.code] = { userId: a.userId, active: a.user.status === 'ATIVO' };

  return {
    roles: Array.from(roleByCode.values()).map((r) => ({
      code: r.code,
      reportsToCode: r.reportsTo?.code ?? null,
      isProjectAuthority: r.isProjectAuthority,
    })),
    unitSuperior,
    roleHolders,
    managers,
    delegations: delegations.map((d) => ({
      unitCode: d.unit.code,
      delegateId: d.delegateId,
      delegateActive: d.delegate.status === 'ATIVO',
    })),
  };
}

/**
 * Devolve `actor` com `org` calculado na hora e RESTRITO às unidades pedidas. Chame antes de
 * qualquer verificação de permissão que dependa de gerência, cobertura, delegação ou nomeação.
 * Falha de leitura -> `OrgUnavailableError` (503), para todos os perfis.
 *
 * `org.roles` lista os papéis da própria pessoa; `org.projectAuthority` só é confiável com
 * `opts.projectAuthority`.
 */
export async function loadActorOrgForUnits<A extends { id: string; status: string; globalRole: string | null }>(
  db: OrgDb,
  actor: A,
  unitCodes: readonly string[],
  opts: ScopeOptions = {},
): Promise<A & { org: PersonOrg }> {
  try {
    const snapshot = await readScopedSnapshot(db, unitCodes, actor, opts);
    const org = derivePersonOrg(snapshot, actor.id, unitCodes);
    const { orgUnavailable: _ignored, ...rest } = actor as A & { orgUnavailable?: boolean };
    void _ignored;
    return { ...(rest as unknown as A), org };
  } catch (error) {
    throw unavailable(error);
  }
}

/**
 * Situação atual da unidade, para as ações de escrita de projeto recarregarem no instante da
 * ação (R4.18). Passe o `tx` da transação para ler no mesmo ponto em que vai gravar.
 */
export async function loadUnitAuthority(unitCode: string, db: OrgDb = prisma): Promise<UnitAuthority> {
  return (await loadUnitAuthorities([unitCode], db))[unitCode];
}

/** Situação de várias unidades de uma vez, lendo só as relações dessas unidades (fail-closed). */
export async function loadUnitAuthorities(
  unitCodes: readonly string[],
  db: OrgDb = prisma,
): Promise<Record<string, UnitAuthority>> {
  try {
    const snapshot = await readScopedSnapshot(db, unitCodes, null, {});
    const out: Record<string, UnitAuthority> = {};
    for (const code of unitCodes) out[code] = unitAuthority(snapshot, code);
    return out;
  } catch (error) {
    throw unavailable(error);
  }
}
