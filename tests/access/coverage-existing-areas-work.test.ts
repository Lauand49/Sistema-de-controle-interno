/**
 * D-50 (passo 2): cobertura hierárquica e delegação também valem em tarefas, solicitações, leads e
 * minerador. As rotas enriquecem o ator com `withUnitOrg` escopado à unidade da ação (sem cache,
 * 503 se a hierarquia não puder ser lida). Offline: Prisma simulado, hierarquia no banco em memória.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOrgDb } from '../execucao/support/fake-org-db';

const world = vi.hoisted(() => ({
  session: null as string | null,
  fake: null as any,
  orgDown: false,
  deptOf: {} as Record<string, string | null>,
  calls: [] as string[],
  taskWheres: [] as any[],
  requestWheres: [] as any[],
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
vi.mock('@/lib/prisma', () => {
  const ORG = ['user', 'unit', 'unitManagerAssignment', 'managerDelegation', 'orgRole', 'orgRoleHolder'];
  const task = { assigneeId: 'someone', status: 'TODO', unit: { code: 'DEPT_A' } };
  const request = {
    id: 'rq1',
    requesterId: 'someone',
    handlerId: null,
    fromDept: 'MIDIAS',
    toDept: 'DEPT_A',
    linkedCardId: null,
    title: 't',
  };
  const own: Record<string, (args: any) => unknown> = {
    'task.findUnique': () => task,
    'task.delete': () => {
      world.calls.push('task.delete');
      return task;
    },
    'task.findMany': ({ where }) => {
      world.taskWheres.push(where);
      return [];
    },
    'crossDeptRequest.findUnique': () => request,
    'crossDeptRequest.update': () => {
      world.calls.push('request.update');
      return { ...request, requester: null, handler: null };
    },
    'crossDeptRequest.findMany': ({ where }) => {
      world.requestWheres.push(where);
      return [];
    },
    'company.findMany': () => [{ id: '0b0d1c8e-6a52-4f0e-9d3a-6f1c2a9e7b11', assignedTo: null }],
    'company.updateMany': () => {
      world.calls.push('company.updateMany');
      return { count: 1 };
    },
    'prospectLead.updateMany': () => ({ count: 1 }),
    'prospectLead.delete': () => {
      world.calls.push('lead.delete');
      return {};
    },
    'auditLog.create': () => ({}),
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
      get: (_t, p: string) =>
        p === '$transaction' ? async (fn: (tx: unknown) => unknown) => fn(prisma) : model(p),
    },
  );
  return { prisma };
});

const call = async (loader: () => Promise<any>, method: string, user: string, url: string, body?: unknown, params: any = {}) => {
  world.session = user;
  const mod = await loader();
  return mod[method](
    new Request(url, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params },
  );
};

const CID = '0b0d1c8e-6a52-4f0e-9d3a-6f1c2a9e7b11';
const TASK = () => import('@/app/api/tasks/[id]/route');
const TASKS = () => import('@/app/api/tasks/route');
const REQ = () => import('@/app/api/requests/[id]/route');
const ASSIGN = () => import('@/app/api/tools/lead-miner/companies/assign/route');
const LEAD = () => import('@/app/api/tools/leads/[id]/route');

const deleteTask = (u: string) => call(TASK, 'DELETE', u, 'http://x/api/tasks/t1', undefined, { id: 't1' });
const patchRequest = (u: string) =>
  call(REQ, 'PATCH', u, 'http://x/api/requests/rq1', { status: 'IN_PROGRESS' }, { id: 'rq1' });
const assignLead = (u: string) =>
  call(ASSIGN, 'POST', u, 'http://x/api/tools/lead-miner/companies/assign', { ids: [CID], assigneeId: 'negAss' });
const deleteLead = (u: string) => call(LEAD, 'DELETE', u, 'http://x/api/tools/leads/l1', undefined, { id: 'l1' });

beforeEach(() => {
  const f = createFakeOrgDb();
  // DEPT_A e NEGOCIOS ficam vagas; 'cov' é o único titular da Diretoria (cobertura).
  f.state.units.push({ id: 'unit-neg', code: 'NEGOCIOS', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' });
  f.state.roleHolders.length = 0;
  f.state.roleHolders.push({ userId: 'cov', roleCode: 'DIRETORIA', revokedAt: null });
  for (const id of ['cov', 'del', 'plain', 'negAss']) f.addUser({ id, departmentId: 'unit-b', departmentRole: 'ASSESSOR' });
  world.deptOf = { cov: 'MIDIAS', del: 'MIDIAS', plain: 'MIDIAS', negAss: 'NEGOCIOS' };
  world.fake = f;
  world.session = null;
  world.orgDown = false;
  world.calls = [];
  world.taskWheres = [];
  world.requestWheres = [];
});

const grant = (unitId: string, delegateId: string) =>
  world.fake.state.delegations.push({
    id: `dlg-${unitId}-${delegateId}`,
    unitId,
    delegateId,
    grantedById: 'cov',
    reason: null,
    revokedAt: null,
    revokedById: null,
    createdAt: new Date(),
  });

describe('tarefas de unidade vaga (D-50)', () => {
  it('delegado e responsável por cobertura excluem a tarefa; assessor comum e sem delegação não', async () => {
    expect((await deleteTask('plain')).status).toBe(403);
    expect((await deleteTask('del')).status).toBe(403);
    grant('unit-a', 'del');
    expect((await deleteTask('del')).status).toBe(200);
    expect((await deleteTask('cov')).status).toBe(200);
    expect((await deleteTask('plain')).status).toBe(403);
    expect(world.calls).toEqual(['task.delete', 'task.delete']);
  });

  it('delegação revogada deixa de valer na requisição seguinte (sem cache)', async () => {
    grant('unit-a', 'del');
    expect((await deleteTask('del')).status).toBe(200);
    world.fake.state.delegations[0].revokedAt = new Date();
    expect((await deleteTask('del')).status).toBe(403);
  });

  it('hierarquia indisponível: 503 e nada é gravado', async () => {
    grant('unit-a', 'del');
    world.orgDown = true;
    const res = await deleteTask('del');
    expect(res.status).toBe(503);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(world.calls).toEqual([]);
  });

  it('a listagem inclui a unidade vaga só para quem a cobre ou recebeu delegação', async () => {
    grant('unit-a', 'del');
    expect((await call(TASKS, 'GET', 'del', 'http://x/api/tasks')).status).toBe(200);
    expect(JSON.stringify(world.taskWheres.at(-1))).toContain('DEPT_A');
    await call(TASKS, 'GET', 'plain', 'http://x/api/tasks');
    expect(JSON.stringify(world.taskWheres.at(-1))).not.toContain('DEPT_A');
    world.orgDown = true;
    expect((await call(TASKS, 'GET', 'del', 'http://x/api/tasks')).status).toBe(503);
  });
});

describe('solicitações para departamento vago (D-50)', () => {
  it('delegado atende a solicitação do departamento de destino; sem delegação, não', async () => {
    expect((await patchRequest('del')).status).toBe(403);
    grant('unit-a', 'del');
    expect((await patchRequest('del')).status).toBe(200);
    expect((await patchRequest('cov')).status).toBe(200);
    world.fake.state.delegations[0].revokedAt = new Date();
    expect((await patchRequest('del')).status).toBe(403);
    world.fake.state.delegations[0].revokedAt = null;
    world.orgDown = true;
    expect((await patchRequest('del')).status).toBe(503);
  });
});

describe('leads e minerador de Negócios vago (D-50)', () => {
  it('delegado atribui lead e exclui lead em NEGOCIOS; quem não tem delegação não', async () => {
    expect((await assignLead('del')).status).toBe(403);
    expect((await deleteLead('del')).status).toBe(403);
    grant('unit-neg', 'del');
    expect((await assignLead('del')).status).toBe(200);
    expect((await deleteLead('del')).status).toBe(200);
    expect((await assignLead('cov')).status).toBe(200);
    expect((await assignLead('plain')).status).toBe(403);
    expect(world.calls).toEqual(['company.updateMany', 'lead.delete', 'company.updateMany']);
  });

  it('delegação revogada ou de outra unidade não vale; hierarquia fora vira 503 sem gravar', async () => {
    grant('unit-a', 'del'); // vaga diferente de NEGOCIOS
    expect((await assignLead('del')).status).toBe(403);
    grant('unit-neg', 'del');
    world.fake.state.delegations[1].revokedAt = new Date();
    expect((await assignLead('del')).status).toBe(403);
    world.fake.state.delegations[1].revokedAt = null;
    world.orgDown = true;
    expect((await assignLead('del')).status).toBe(503);
    expect(world.calls).toEqual([]);
  });

  it('Presidência não consulta a hierarquia (e continua atribuindo)', async () => {
    world.orgDown = true;
    expect((await assignLead('pres')).status).toBe(200);
  });
});
