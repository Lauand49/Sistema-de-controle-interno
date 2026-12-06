/**
 * D-50 (passo 4): cobertura hierárquica e delegação de NEGOCIOS valem nas rotas do minerador de leads.
 * As rotas enriquecem o ator com `withNegociosOrg` (só a unidade NEGOCIOS, sem cache, 503 se a
 * hierarquia não puder ser lida). Offline: Prisma e serviços externos simulados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOrgDb } from '../execucao/support/fake-org-db';

const world = vi.hoisted(() => ({
  session: null as string | null,
  fake: null as any,
  orgDown: false,
  created: [] as string[],
  discovered: 0,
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
        departmentCode: null,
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
vi.mock('@/lib/leads/deps', () => ({
  getServicesStatus: async () => ({}),
  isAiAvailable: () => false,
  getPipelineDeps: () => ({}),
}));
vi.mock('@/lib/leads/pipeline', async (orig) => {
  const real = await orig<typeof import('@/lib/leads/pipeline')>();
  return {
    ...real,
    createRun: async (authorId: string) => {
      world.created.push(authorId);
      return { id: 'run-1' };
    },
    discoverStep: async () => {
      world.discovered++;
      return { id: 'run-1' };
    },
  };
});
vi.mock('@/lib/prisma', () => {
  const ORG = ['user', 'unit', 'unitManagerAssignment', 'managerDelegation', 'orgRole', 'orgRoleHolder'];
  const own: Record<string, (args: any) => unknown> = {
    'miningRun.findUnique': () => ({ createdById: 'someone-else' }),
    'company.count': () => 0,
  };
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method: string) => async (args: any) => {
          if (ORG.includes(name)) {
            if (world.orgDown) throw new Error('db down');
            return world.fake.db[name][method](args);
          }
          const f = own[`${name}.${method}`];
          if (f) return f(args);
          return method === 'findMany' ? [] : null;
        },
      },
    );
  const prisma: any = new Proxy(
    {},
    {
      get: (_t, p: string) => (p === '$transaction' ? async () => [[], 0, 0, 0] : model(p)),
    },
  );
  return { prisma };
});

const ctx = { params: {} as any };
const CONFIG = () => import('@/app/api/tools/lead-miner/config/route');
const RUNS = () => import('@/app/api/tools/lead-miner/runs/route');
const RANKING = () => import('@/app/api/tools/lead-miner/companies/route');
const DISCOVER = () => import('@/app/api/tools/lead-miner/runs/[id]/discover/route');

async function ranking(user: string) {
  world.session = user;
  const { GET } = await RANKING();
  return GET(new Request('http://x/api/tools/lead-miner/companies'), ctx);
}
async function startRun(user: string) {
  world.session = user;
  const { POST } = await RUNS();
  return POST(
    new Request('http://x/api/tools/lead-miner/runs', { method: 'POST', body: JSON.stringify({}) }),
    ctx,
  );
}
async function config(user: string) {
  world.session = user;
  const { GET } = await CONFIG();
  return GET(new Request('http://x/api/tools/lead-miner/config'), ctx);
}

beforeEach(() => {
  const f = createFakeOrgDb();
  // NEGOCIOS fica vaga; 'cov' é o único titular da Diretoria (cobertura). DEPT_B tem gerente.
  f.state.units.push({ id: 'unit-n', code: 'NEGOCIOS', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' });
  f.state.roleHolders.length = 0;
  f.state.roleHolders.push({ userId: 'cov', roleCode: 'DIRETORIA', revokedAt: null });
  f.addUser({ id: 'cov', departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'del', departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'gerB', departmentId: 'unit-b', departmentRole: 'GERENTE' });
  f.addUser({ id: 'plain', departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
  f.state.assignments.push({ unitId: 'unit-b', userId: 'gerB', appointedById: null, appointedAt: new Date() });
  world.fake = f;
  world.session = null;
  world.orgDown = false;
  world.created = [];
  world.discovered = 0;
});

const grant = (delegateId: string) =>
  world.fake.state.delegations.push({
    id: `dlg-${delegateId}`,
    unitId: 'unit-n',
    delegateId,
    grantedById: 'cov',
    reason: null,
    revokedAt: null,
    revokedById: null,
    createdAt: new Date(),
  });

describe('minerador de leads com NEGOCIOS vaga (D-50)', () => {
  it('delegado e responsável por cobertura abrem o ranking e a configuração', async () => {
    grant('del');
    expect((await ranking('del')).status).toBe(200);
    expect((await ranking('cov')).status).toBe(200);
    expect((await config('del')).status).toBe(200);
  });

  it('delegado e cobertura iniciam mineração com a própria identidade como autor', async () => {
    grant('del');
    expect((await startRun('del')).status).toBe(201);
    expect((await startRun('cov')).status).toBe(201);
    expect(world.created).toEqual(['del', 'cov']);
  });

  it('sem delegação ou depois de revogada: 403 (sem cache entre requisições)', async () => {
    expect((await ranking('del')).status).toBe(403);
    grant('del');
    expect((await ranking('del')).status).toBe(200);
    world.fake.state.delegations[0].revokedAt = new Date();
    expect((await ranking('del')).status).toBe(403);
    expect((await startRun('del')).status).toBe(403);
    expect(world.created).toEqual([]);
  });

  it('gerente de outro departamento e assessor comum seguem sem acesso', async () => {
    expect((await ranking('gerB')).status).toBe(403);
    expect((await ranking('plain')).status).toBe(403);
    expect((await startRun('plain')).status).toBe(403);
  });

  it('continua restrito ao autor: delegado não executa mineração de outra pessoa', async () => {
    grant('del');
    world.session = 'del';
    const { POST } = await DISCOVER();
    const res = await POST(new Request('http://x/d', { method: 'POST' }), { params: { id: 'run-1' } });
    expect(res.status).toBe(403);
    expect(world.discovered).toBe(0);
  });

  it('hierarquia indisponível: 503 sem detalhe técnico e nada é criado', async () => {
    grant('del');
    world.orgDown = true;
    for (const res of [await ranking('del'), await startRun('del'), await config('del')]) {
      expect(res.status).toBe(503);
      expect(Object.keys(await res.json())).toEqual(['error']);
    }
    expect(world.created).toEqual([]);
  });
});
