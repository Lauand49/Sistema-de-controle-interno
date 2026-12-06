/**
 * Banco simulado em memória para `lib/org/manager-service.ts` e `lib/org/load.ts` (Spec
 * execucao-projetos). Implementa só as consultas usadas por esses módulos, com o mesmo formato de
 * `where`/`select` do Prisma (o `select` é ignorado: devolve a linha completa com as relações).
 *
 * Uso:
 *   const f = createFakeOrgDb();            // unidades, papel "DIRETORIA" e pessoas-padrão
 *   await appointManager(f.db, 'DEPT_A', 'u-a1', await f.personFor('pres'));
 *   f.state.assignments / f.state.auditLogs  // inspeção direta
 *
 * Pessoas-padrão: `pres` (Presidente), `vice` (Vice), `dir1`/`dir2` (titulares do papel DIRETORIA,
 * que é o superior de todas as unidades), `a1`/`a2` (assessores de DEPT_A), `b1` (assessor de
 * DEPT_B), `x1`/`x2` (assessores do setor SET_X), `off` (inativo, de DEPT_A).
 * Unidades: DEPT_A, DEPT_B (departamentos) e SET_X (setor).
 */
import type { Person } from '@/lib/permissions';
import { loadPersonOrg } from '@/lib/org/load';
import type { ManagerDb } from '@/lib/org/manager-service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export interface FakeUser {
  id: string;
  name: string;
  status: 'PENDENTE' | 'ATIVO' | 'INATIVO';
  globalRole: 'PRESIDENTE' | 'VICE_PRESIDENTE' | null;
  departmentId: string | null;
  departmentRole: 'GERENTE' | 'ASSESSOR' | null;
}
export interface FakeUnit {
  id: string;
  code: string;
  type: 'DEPARTAMENTO' | 'SETOR';
  reportsToCode: string | null;
}
export interface FakeAssignment {
  unitId: string;
  userId: string;
  appointedById: string | null;
  appointedAt: Date;
}
export interface FakeDelegation {
  id: string;
  unitId: string;
  delegateId: string;
  grantedById: string;
  reason: string | null;
  revokedAt: Date | null;
  revokedById: string | null;
  createdAt: Date;
}
export interface FakeSectorMember {
  userId: string;
  unitId: string;
  role: 'GERENTE' | 'MEMBRO';
}
export interface FakeAuditLog {
  id: string;
  actorId: string | null;
  action: string;
  targetUserId: string | null;
  unitId: string | null;
  before?: unknown;
  after?: unknown;
}

export interface FakeOrgState {
  users: FakeUser[];
  units: FakeUnit[];
  sectorMembers: FakeSectorMember[];
  assignments: FakeAssignment[];
  delegations: FakeDelegation[];
  auditLogs: FakeAuditLog[];
  orgRoles: { id: string; code: string; globalRole: string | null; isProjectAuthority: boolean; reportsToCode: string | null }[];
  roleHolders: { userId: string; roleCode: string; revokedAt: Date | null }[];
}

function matches(e: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === 'userId_unitId') {
      if (!matches(e, v)) return false;
      continue;
    }
    const val = e[k];
    if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) {
        if (!(v.in as unknown[]).includes(val)) return false;
      } else if ('not' in v) {
        if (val === v.not) return false;
      } else {
        if (val == null || !matches(val, v)) return false;
      }
    } else if (val !== v) return false;
  }
  return true;
}

class Table<R extends Row> {
  constructor(
    public rows: R[],
    private enrich: (r: R) => Row = (r) => r,
    private build: (data: Row) => R = (d) => d as R,
  ) {}
  private find(where?: Row) {
    return this.rows.filter((r) => matches(this.enrich(r), where));
  }
  async findMany(args: { where?: Row } = {}) {
    return this.find(args.where).map((r) => this.enrich(r));
  }
  async findFirst(args: { where?: Row } = {}) {
    const r = this.find(args.where)[0];
    return r ? this.enrich(r) : null;
  }
  async findUnique(args: { where: Row }) {
    return this.findFirst(args);
  }
  async count(args: { where?: Row } = {}) {
    return this.find(args.where).length;
  }
  async create(args: { data: Row }) {
    const r = this.build(args.data);
    this.rows.push(r);
    return this.enrich(r);
  }
  async update(args: { where: Row; data: Row }) {
    const r = this.find(args.where)[0];
    if (!r) throw new Error('Registro não encontrado (update)');
    Object.assign(r, args.data);
    return this.enrich(r);
  }
  async updateMany(args: { where?: Row; data: Row }) {
    const hit = this.find(args.where);
    for (const r of hit) Object.assign(r, args.data);
    return { count: hit.length };
  }
  async delete(args: { where: Row }) {
    const r = this.find(args.where)[0];
    if (!r) throw new Error('Registro não encontrado (delete)');
    this.rows.splice(this.rows.indexOf(r), 1);
    return this.enrich(r);
  }
  async upsert(args: { where: Row; create: Row; update: Row }) {
    const r = this.find(args.where)[0];
    if (r) {
      Object.assign(r, args.update);
      return this.enrich(r);
    }
    return this.create({ data: args.create });
  }
}

export interface FakeOrgDb {
  /** Passe como `db`/`tx` aos serviços. */
  db: ManagerDb;
  state: FakeOrgState;
  /** `Person` com `org` calculado pelo mesmo `loadPersonOrg` das rotas, sobre este banco. */
  personFor(userId: string): Promise<Person>;
  addUser(u: Partial<FakeUser> & { id: string }): FakeUser;
  addSectorMember(userId: string, unitCode: string, role?: 'GERENTE' | 'MEMBRO'): void;
}

export function createFakeOrgDb(opts: { seed?: boolean } = {}): FakeOrgDb {
  const seed = opts.seed !== false;
  let seq = 0;
  const nextId = (p: string) => `${p}-${++seq}`;

  const state: FakeOrgState = {
    users: [],
    units: [],
    sectorMembers: [],
    assignments: [],
    delegations: [],
    auditLogs: [],
    orgRoles: [],
    roleHolders: [],
  };

  const unitById = (id: string) => state.units.find((u) => u.id === id)!;
  const userById = (id: string) => state.users.find((u) => u.id === id);

  const tUser = new Table<FakeUser>(state.users);
  const tUnit = new Table<FakeUnit>(state.units, (u) => ({
    ...u,
    reportsToRole: u.reportsToCode ? { code: u.reportsToCode } : null,
  }));
  const tSector = new Table<FakeSectorMember>(state.sectorMembers);
  const tAssign = new Table<FakeAssignment>(
    state.assignments,
    (a) => ({ ...a, unit: unitById(a.unitId), user: userById(a.userId) }),
    (d) => ({ appointedById: null, appointedAt: new Date(), ...d }) as FakeAssignment,
  );
  const tDeleg = new Table<FakeDelegation>(
    state.delegations,
    (d) => ({ ...d, unit: unitById(d.unitId), delegate: userById(d.delegateId) }),
    (d) =>
      ({ id: nextId('dlg'), reason: null, revokedAt: null, revokedById: null, createdAt: new Date(), ...d }) as FakeDelegation,
  );
  const tAudit = new Table<FakeAuditLog>(state.auditLogs, (r) => r, (d) => ({ id: nextId('aud'), ...d }) as FakeAuditLog);
  const tRole = new Table(state.orgRoles, (r) => ({
    ...r,
    reportsTo: r.reportsToCode ? { code: r.reportsToCode } : null,
  }));
  const tHolder = new Table(state.roleHolders, (h) => ({
    ...h,
    role: { code: h.roleCode },
    user: userById(h.userId),
  }));

  const db = {
    user: tUser,
    unit: tUnit,
    sectorMember: tSector,
    unitManagerAssignment: tAssign,
    managerDelegation: tDeleg,
    auditLog: tAudit,
    orgRole: tRole,
    orgRoleHolder: tHolder,
  } as unknown as ManagerDb;

  function addUser(u: Partial<FakeUser> & { id: string }): FakeUser {
    const row: FakeUser = {
      name: u.id,
      status: 'ATIVO',
      globalRole: null,
      departmentId: null,
      departmentRole: null,
      ...u,
    };
    state.users.push(row);
    return row;
  }

  function addSectorMember(userId: string, unitCode: string, role: 'GERENTE' | 'MEMBRO' = 'MEMBRO') {
    const unit = state.units.find((x) => x.code === unitCode)!;
    state.sectorMembers.push({ userId, unitId: unit.id, role });
  }

  if (seed) {
    state.orgRoles.push({ id: 'role-dir', code: 'DIRETORIA', globalRole: null, isProjectAuthority: true, reportsToCode: null });
    state.units.push(
      { id: 'unit-a', code: 'DEPT_A', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' },
      { id: 'unit-b', code: 'DEPT_B', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' },
      { id: 'unit-x', code: 'SET_X', type: 'SETOR', reportsToCode: 'DIRETORIA' },
    );
    addUser({ id: 'pres', globalRole: 'PRESIDENTE' });
    addUser({ id: 'vice', globalRole: 'VICE_PRESIDENTE' });
    addUser({ id: 'dir1', departmentId: 'unit-a', departmentRole: 'ASSESSOR' });
    addUser({ id: 'dir2', departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
    state.roleHolders.push(
      { userId: 'dir1', roleCode: 'DIRETORIA', revokedAt: null },
      { userId: 'dir2', roleCode: 'DIRETORIA', revokedAt: null },
    );
    addUser({ id: 'a1', departmentId: 'unit-a', departmentRole: 'ASSESSOR' });
    addUser({ id: 'a2', departmentId: 'unit-a', departmentRole: 'ASSESSOR' });
    addUser({ id: 'b1', departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
    addUser({ id: 'x1', departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
    addUser({ id: 'x2', departmentId: 'unit-a', departmentRole: 'ASSESSOR' });
    addUser({ id: 'off', status: 'INATIVO', departmentId: 'unit-a', departmentRole: 'ASSESSOR' });
    addSectorMember('x1', 'SET_X');
    addSectorMember('x2', 'SET_X');
  }

  async function personFor(userId: string): Promise<Person> {
    const u = userById(userId);
    if (!u) throw new Error(`Usuário ${userId} inexistente no banco simulado`);
    const org = await loadPersonOrg(userId, db);
    return {
      id: u.id,
      status: u.status,
      globalRole: u.globalRole,
      departmentCode: (u.departmentId ? unitById(u.departmentId).code : null) as Person['departmentCode'],
      departmentRole: u.departmentRole,
      sectors: [],
      org,
    };
  }

  return { db, state, personFor, addUser, addSectorMember };
}
