/**
 * D-50 (passo 3): cobertura hierárquica e delegação valem também em auditoria, fila de pendentes e
 * painéis. As rotas enriquecem o ator com `withUnitOrg` escopado (sem cache, 503 se a hierarquia não
 * puder ser lida). Offline: Prisma simulado, hierarquia no banco em memória (`createFakeOrgDb`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOrgDb } from '../execucao/support/fake-org-db';

const world = vi.hoisted(() => ({
  session: null as string | null,
  fake: null as any,
  orgDown: false,
  deptOf: {} as Record<string, string | null>,
  auditWheres: [] as any[],
  userListWheres: [] as any[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return {
    ...real,
    findUserDTO: async (id: string) => {
      const u = world.fake.state.users.find((x: any) => x.id === id);
      if (!u) return null;
      return {
        id: u.id,
        status: u.status,
        globalRole: u.globalRole,
        departmentCode: world.deptOf[id] ?? null,
        departmentRole: null,
        sectors: [],
        name: u.id,
        email: `${u.id}@scitecjr.com`,
        avatar: null,
        cargo: null,
      };
    },
  };
});

vi.mock('@/lib/dashboards/repository', () => {
  const noRows = { open: [], overdue: [], doneInPeriod: [] };
  const repo = {
    findUnit: async (code: string) => ({ id: `u-${code}`, code, name: code, type: 'DEPARTAMENTO' }),
    unitTaskRows: async () => noRows,
    overdueTasks: async () => [],
    unitPipes: async () => [],
    cardRowsByPhase: async () => [],
    activeUnitMembers: async () => [],
    requestRows: async () => ({ received: [], sent: [], overdueReceived: 0 }),
    sectorManager: async () => null,
    leadRows: async () => ({ byAssigneeStatus: [], cohort: [] }),
    usersBrief: async () => [],
    activePeople: async () => [],
    findPerson: async (id: string) => ({
      id,
      status: 'ATIVO',
      globalRole: null,
      departmentCode: 'NEGOCIOS',
      departmentRole: 'ASSESSOR',
      sectors: [],
      name: id,
      avatar: null,
      title: 'Assessor(a)',
    }),
    scopedTaskCounts: async () => ({ open: 0, overdue: 0, doneInPeriod: 0 }),
    memberCardPhases: async () => [],
    handlerRequestCounts: async () => ({ open: 0, overdue: 0 }),
    memberLeadRows: async () => [],
  };
  return { prismaDashboardRepository: () => repo };
});

vi.mock('@/lib/prisma', () => {
  const ORG = ['user', 'unit', 'unitManagerAssignment', 'managerDelegation', 'orgRole', 'orgRoleHolder'];
  const own: Record<string, (args: any) => unknown> = {
    'auditLog.findMany': ({ where }) => {
      world.auditWheres.push(where);
      return [];
    },
    // A lista de usuários usa `where.OR`; as leituras da hierarquia (tabela simulada) não.
    'user.findMany': ({ where }) => {
      if (where?.OR) {
        world.userListWheres.push(where);
        return [];
      }
      return undefined;
    },
  };
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method: string) => async (args: any) => {
          const f = own[`${name}.${method}`];
          const custom = f ? f(args) : undefined;
          if (custom !== undefined) return custom;
          if (ORG.includes(name)) {
            if (world.orgDown) throw new Error('db down');
            return world.fake.db[name][method](args);
          }
          return method === 'findMany' ? [] : null;
        },
      },
    );
  const prisma: any = new Proxy(
    {},
    { get: (_t, p: string) => (p === '$transaction' ? async (fn: (tx: unknown) => unknown) => fn(prisma) : model(p)) },
  );
  return { prisma };
});

const call = async (loader: () => Promise<any>, user: string, url: string, params: any = {}) => {
  world.session = user;
  const mod = await loader();
  return mod.GET(new Request(url), { params });
};

const AUDIT = () => import('@/app/api/audit/route');
const USERS = () => import('@/app/api/users/route');
const USER = () => import('@/app/api/users/[id]/route');
const HUB = () => import('@/app/api/dashboards/route');
const UNIT_DASH = () => import('@/app/api/dashboards/units/[code]/route');
const MEMBER_DASH = () => import('@/app/api/dashboards/members/[userId]/route');

const audit = (u: string) => call(AUDIT, u, 'http://x/api/audit');
const pending = (u: string) => call(USERS, u, 'http://x/api/users?status=PENDENTE');
const unitDash = (u: string) => call(UNIT_DASH, u, 'http://x/api/dashboards/units/NEGOCIOS', { code: 'NEGOCIOS' });
const memberDash = (u: string) => call(MEMBER_DASH, u, 'http://x/api/dashboards/members/tgt', { userId: 'tgt' });
const hub = (u: string) => call(HUB, u, 'http://x/api/dashboards');

beforeEach(() => {
  const f = createFakeOrgDb();
  // NEGOCIOS fica vago; 'cov' é o único titular da Diretoria (cobertura).
  f.state.units.push({ id: 'unit-neg', code: 'NEGOCIOS', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' });
  f.state.roleHolders.length = 0;
  f.state.roleHolders.push({ userId: 'cov', roleCode: 'DIRETORIA', revokedAt: null });
  for (const id of ['cov', 'del', 'plain']) f.addUser({ id, departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'tgt', departmentId: 'unit-neg', departmentRole: 'ASSESSOR' });
  world.deptOf = { cov: 'MIDIAS', del: 'MIDIAS', plain: 'MIDIAS', tgt: 'NEGOCIOS' };
  world.fake = f;
  world.session = null;
  world.orgDown = false;
  world.auditWheres = [];
  world.userListWheres = [];
});

const grant = (delegateId: string) =>
  world.fake.state.delegations.push({
    id: `dlg-${delegateId}`,
    unitId: 'unit-neg',
    delegateId,
    grantedById: 'cov',
    reason: null,
    revokedAt: null,
    revokedById: null,
    createdAt: new Date(),
  });
const revokeAll = () => world.fake.state.delegations.forEach((d: any) => (d.revokedAt = new Date()));

describe('auditoria de unidade vaga (D-50)', () => {
  it('delegado e responsável por cobertura veem a auditoria da unidade; sem delegação não', async () => {
    expect((await audit('del')).status).toBe(403);
    grant('del');
    expect((await audit('del')).status).toBe(200);
    expect(JSON.stringify(world.auditWheres.at(-1))).toContain('NEGOCIOS');
    expect((await audit('cov')).status).toBe(200);
    expect((await audit('plain')).status).toBe(403);
  });

  it('delegação revogada deixa de valer; hierarquia fora vira 503; Presidência não consulta', async () => {
    grant('del');
    expect((await audit('del')).status).toBe(200);
    revokeAll();
    expect((await audit('del')).status).toBe(403);
    grant('plain');
    world.orgDown = true;
    const res = await audit('plain');
    expect(res.status).toBe(503);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect((await audit('pres')).status).toBe(200);
  });
});

describe('fila de pendentes com departamento vago (D-50)', () => {
  it('delegado e cobertura listam pendentes; sem delegação ou revogada não; 503 com hierarquia fora', async () => {
    expect((await pending('del')).status).toBe(403);
    grant('del');
    expect((await pending('del')).status).toBe(200);
    expect((await pending('cov')).status).toBe(200);
    expect((await pending('plain')).status).toBe(403);
    revokeAll();
    expect((await pending('del')).status).toBe(403);
    grant('plain');
    world.orgDown = true;
    expect((await pending('plain')).status).toBe(503);
    expect((await pending('pres')).status).toBe(200);
  });

  it('GET /api/users/[id] de um pendente exige gerência (inclusive delegada)', async () => {
    world.fake.addUser({ id: 'pend', status: 'PENDENTE' });
    const get = (u: string) => call(USER, u, 'http://x/api/users/pend', { id: 'pend' });
    expect((await get('del')).status).toBe(403);
    grant('del');
    expect((await get('del')).status).toBe(200);
    world.orgDown = true;
    expect((await get('del')).status).toBe(503);
  });
});

describe('painéis de unidade vaga (D-50)', () => {
  it('painel da unidade: delegado e cobertura veem; sem delegação ou revogada não', async () => {
    expect((await unitDash('del')).status).toBe(403);
    grant('del');
    expect((await unitDash('del')).status).toBe(200);
    expect((await unitDash('cov')).status).toBe(200);
    expect((await unitDash('plain')).status).toBe(403);
    revokeAll();
    expect((await unitDash('del')).status).toBe(403);
  });

  it('painel do membro da unidade vaga: gerência por delegação enxerga o escopo completo', async () => {
    expect((await memberDash('del')).status).toBe(403);
    grant('del');
    const res = await memberDash('del');
    expect(res.status).toBe(200);
    expect((await res.json()).scope).toEqual({ kind: 'ALL' });
    revokeAll();
    expect((await memberDash('del')).status).toBe(403);
  });

  it('hub lista a unidade vaga só para quem a cobre ou recebeu delegação', async () => {
    const depts = async (u: string) => (await (await hub(u)).json()).departments.map((d: any) => d.code);
    expect(await depts('del')).not.toContain('NEGOCIOS');
    grant('del');
    expect(await depts('del')).toContain('NEGOCIOS');
    expect(await depts('cov')).toContain('NEGOCIOS');
    expect(await depts('plain')).not.toContain('NEGOCIOS');
  });

  it('hierarquia indisponível: 503 nos três painéis, exceto Presidência (sem consulta)', async () => {
    grant('del');
    world.orgDown = true;
    for (const f of [unitDash, memberDash, hub]) {
      const res = await f('del');
      expect(res.status).toBe(503);
      expect(Object.keys(await res.json())).toEqual(['error']);
    }
    expect((await unitDash('pres')).status).toBe(200);
    expect((await memberDash('pres')).status).toBe(200);
    expect((await hub('pres')).status).toBe(200);
  });
});
