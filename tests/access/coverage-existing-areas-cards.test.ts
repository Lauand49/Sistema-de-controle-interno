/**
 * D-38 (passo 1): cobertura hierárquica e delegação valem também nas áreas existentes (cards, funis,
 * campos). As rotas enriquecem o ator com `withUnitOrg` só para a unidade da ação, sem cache e fechando
 * em 503 se a hierarquia não puder ser lida. Offline: Prisma simulado (hierarquia no banco em memória).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOrgDb } from '../execucao/support/fake-org-db';

const world = vi.hoisted(() => ({
  session: null as string | null,
  fake: null as any,
  orgDown: false,
  deleted: [] as string[],
  pipeWheres: [] as any[],
  queries: [] as string[],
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
vi.mock('@/lib/prisma', () => {
  const ORG = ['user', 'unit', 'unitManagerAssignment', 'managerDelegation', 'orgRole', 'orgRoleHolder'];
  const cardRow = {
    id: 'card-a',
    phaseId: 'ph1',
    phase: { pipeId: 'pipe-a', pipe: { unit: { code: 'DEPT_A' } } },
  };
  const own: Record<string, (args: any) => unknown> = {
    'card.findUnique': () => cardRow,
    'card.delete': ({ where }) => {
      world.deleted.push(where.id);
      return cardRow;
    },
    'pipe.findMany': ({ where }) => {
      world.pipeWheres.push(where);
      return [];
    },
  };
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method: string) => async (args: any) => {
          if (ORG.includes(name)) {
            world.queries.push(`${name}.${method}`);
            if (world.orgDown) throw new Error('db down');
            return world.fake.db[name][method](args);
          }
          const f = own[`${name}.${method}`];
          if (f) return f(args);
          return method === 'findMany' ? [] : null;
        },
      },
    );
  const prisma: any = new Proxy({}, { get: (_t, p: string) => model(p) });
  return { prisma };
});

const DELETE_CARD = () => import('@/app/api/cards/[id]/route');
const LIST_PIPES = () => import('@/app/api/pipes/route');

async function deleteCard(user: string) {
  world.session = user;
  const { DELETE } = await DELETE_CARD();
  return DELETE(new Request('http://x/api/cards/card-a', { method: 'DELETE' }), { params: { id: 'card-a' } });
}

beforeEach(() => {
  const f = createFakeOrgDb();
  // DEPT_A fica vaga; 'cov' é o único titular da Diretoria (Responsavel_Imediato). DEPT_B tem gerente.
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
  world.deleted = [];
  world.pipeWheres = [];
  world.queries = [];
});

const grant = (delegateId: string) =>
  world.fake.state.delegations.push({
    id: `dlg-${delegateId}`,
    unitId: 'unit-a',
    delegateId,
    grantedById: 'cov',
    reason: null,
    revokedAt: null,
    revokedById: null,
    createdAt: new Date(),
  });

describe('cards da unidade vaga (D-38)', () => {
  it('assessor com delegação ativa edita o card; responsável por cobertura também', async () => {
    grant('del');
    expect((await deleteCard('del')).status).toBe(200);
    expect((await deleteCard('cov')).status).toBe(200);
    expect(world.deleted).toEqual(['card-a', 'card-a']);
  });

  it('sem delegação, ou depois de revogada, não edita (sem cache entre requisições)', async () => {
    expect((await deleteCard('del')).status).toBe(403);
    grant('del');
    expect((await deleteCard('del')).status).toBe(200);
    world.fake.state.delegations[0].revokedAt = new Date();
    expect((await deleteCard('del')).status).toBe(403);
    expect(world.deleted).toEqual(['card-a']);
  });

  it('gerente de outra unidade e assessor comum não editam', async () => {
    expect((await deleteCard('gerB')).status).toBe(403);
    expect((await deleteCard('plain')).status).toBe(403);
    expect(world.deleted).toEqual([]);
  });

  it('hierarquia indisponível: 503 sem detalhe técnico e nada é gravado', async () => {
    grant('del');
    world.orgDown = true;
    const res = await deleteCard('del');
    expect(res.status).toBe(503);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(world.deleted).toEqual([]);
  });
});

describe('lista de funis (D-38)', () => {
  async function list(user: string, url = 'http://x/api/pipes') {
    world.session = user;
    const { GET } = await LIST_PIPES();
    return GET(new Request(url), { params: {} });
  }

  it('delegado vê a unidade vaga na lista; comum não', async () => {
    grant('del');
    expect((await list('del')).status).toBe(200);
    expect(world.pipeWheres.at(-1).unit.code.in).toContain('DEPT_A');
    expect((await list('plain')).status).toBe(200);
    expect(world.pipeWheres.at(-1).unit.code.in).not.toContain('DEPT_A');
  });

  it('?department= da unidade vaga: delegado 200, comum 403, hierarquia fora 503', async () => {
    grant('del');
    expect((await list('del', 'http://x/api/pipes?department=DEPT_A')).status).toBe(200);
    expect((await list('plain', 'http://x/api/pipes?department=DEPT_A')).status).toBe(403);
    world.orgDown = true;
    expect((await list('del', 'http://x/api/pipes?department=DEPT_A')).status).toBe(503);
  });
});
