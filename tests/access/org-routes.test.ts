/**
 * Spec execucao-projetos, tarefa 4.9: matriz de acesso das rotas organizacionais.
 *
 * Rotas: POST /api/org/roles/[code]/grant e /revoke, POST/DELETE /api/units/[code]/delegation e
 * PUT/DELETE /api/units/[code]/manager. Offline: Prisma simulado sobre `createFakeOrgDb` (a
 * hierarquia real é lida pelas rotas via `loadActorOrgForUnits`, sem cache).
 *
 * Regras verificadas: sem sessão → 401; pendente/inativo → 403; persona fora da lista → 403, corpo
 * só `{ error }` e nenhuma escrita; hierarquia indisponível → 503 para todos (Presidente e Vice
 * incluídos), sem escrita.
 *
 * Requirements: 4.12, 11.4, 11.6, 11.13
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOrgDb } from '../execucao/support/fake-org-db';

const world = vi.hoisted(() => ({
  session: null as string | null,
  fake: null as any,
  orgDown: false,
  deptOf: {} as Record<string, string | null>,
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
        departmentRole: u.departmentRole,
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
  // Tabelas da hierarquia lidas pelo carregador escopado: fora do ar → 503. `unit` e `user`
  // continuam de pé (as rotas leem a unidade antes da transação).
  const DOWN_WHEN_ORG_DOWN = ['unitManagerAssignment', 'orgRole', 'orgRoleHolder'];
  const ORG = ['user', 'unit', 'unitManagerAssignment', 'managerDelegation', 'orgRole', 'orgRoleHolder', 'sectorMember', 'auditLog'];
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method: string) => async (args: any) => {
          if (!ORG.includes(name)) return method === 'findMany' ? [] : null;
          if (world.orgDown && DOWN_WHEN_ORG_DOWN.includes(name)) throw new Error('db down');
          return world.fake.db[name][method](args);
        },
      },
    );
  const prisma: any = new Proxy(
    {},
    { get: (_t, p: string) => (p === '$transaction' ? async (fn: (tx: unknown) => unknown) => fn(prisma) : model(p)) },
  );
  return { prisma };
});

const GRANT = () => import('@/app/api/org/roles/[code]/grant/route');
const REVOKE = () => import('@/app/api/org/roles/[code]/revoke/route');
const DELEGATION = () => import('@/app/api/units/[code]/delegation/route');
const MANAGER = () => import('@/app/api/units/[code]/manager/route');

interface Case {
  name: string;
  /** Pessoas autorizadas (as demais personas ativas recebem 403). */
  allowed: string[];
  expectedStatus: number;
  run: (user: string) => Promise<Response>;
}

const req = (method: string, body?: unknown) =>
  new Request('http://x/api', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const call = async (loader: () => Promise<any>, method: string, user: string | null, params: any, body?: unknown) => {
  world.session = user;
  const mod = await loader();
  return mod[method](req(method, body), { params });
};

const CASES: Case[] = [
  {
    name: 'POST /api/org/roles/[code]/grant',
    allowed: ['pres', 'vice'],
    expectedStatus: 201,
    run: (u) => call(GRANT, 'POST', u, { code: 'DIR_PROJ' }, { userId: 'cand' }),
  },
  {
    name: 'POST /api/org/roles/[code]/revoke',
    allowed: ['pres', 'vice'],
    expectedStatus: 200,
    run: (u) => call(REVOKE, 'POST', u, { code: 'DIR_PROJ' }, { userId: 'dirProj' }),
  },
  {
    name: 'POST /api/units/[code]/delegation',
    allowed: ['dirCom'],
    expectedStatus: 201,
    run: (u) => call(DELEGATION, 'POST', u, { code: 'MIDIAS' }, { userId: 'other' }),
  },
  {
    name: 'DELETE /api/units/[code]/delegation',
    allowed: ['pres', 'vice', 'dirCom'],
    expectedStatus: 200,
    run: (u) => call(DELEGATION, 'DELETE', u, { code: 'MIDIAS' }),
  },
  {
    name: 'PUT /api/units/[code]/manager',
    allowed: ['pres', 'vice', 'dirCom'],
    expectedStatus: 200,
    run: (u) => call(MANAGER, 'PUT', u, { code: 'NEGOCIOS' }, { userId: 'cand', confirmReplace: true }),
  },
  {
    name: 'DELETE /api/units/[code]/manager',
    allowed: ['pres', 'vice', 'dirCom'],
    expectedStatus: 200,
    run: (u) => call(MANAGER, 'DELETE', u, { code: 'NEGOCIOS' }),
  },
];

/** Presidente, Vice, titular da Diretoria de Projetos, titular da Diretoria Comercial, gerente oficial, assessores. */
const ACTIVE = ['pres', 'vice', 'dirProj', 'dirCom', 'mgr', 'ass', 'other'];

const snapshot = () => JSON.stringify(world.fake.state);

/** Monta um banco simulado novo com o estado inicial (chamado a cada persona testada). */
function seedWorld() {
  const f = createFakeOrgDb({ seed: false });
  const s = f.state;
  s.orgRoles.push(
    { id: 'role-dp', code: 'DIR_PROJ', globalRole: null, isProjectAuthority: true, reportsToCode: null },
    { id: 'role-dc', code: 'DIR_COM', globalRole: null, isProjectAuthority: false, reportsToCode: null },
  );
  s.units.push(
    { id: 'unit-neg', code: 'NEGOCIOS', type: 'DEPARTAMENTO', reportsToCode: 'DIR_COM' },
    { id: 'unit-mid', code: 'MIDIAS', type: 'DEPARTAMENTO', reportsToCode: 'DIR_COM' },
    { id: 'unit-adm', code: 'ADMJURFIN', type: 'DEPARTAMENTO', reportsToCode: 'DIR_PROJ' },
  );
  f.addUser({ id: 'pres', globalRole: 'PRESIDENTE' });
  f.addUser({ id: 'vice', globalRole: 'VICE_PRESIDENTE' });
  f.addUser({ id: 'dirProj', departmentId: 'unit-adm', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'dirCom', departmentId: 'unit-mid', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'mgr', departmentId: 'unit-neg', departmentRole: 'GERENTE' });
  f.addUser({ id: 'ass', departmentId: 'unit-neg', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'cand', departmentId: 'unit-neg', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'other', departmentId: 'unit-mid', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'pend', status: 'PENDENTE' });
  f.addUser({ id: 'off', status: 'INATIVO', departmentId: 'unit-neg', departmentRole: 'ASSESSOR' });
  // Titulares dos papéis de direção (o `roleId` é lido pelo role-service).
  (s.roleHolders as any[]).push(
    { id: 'h-dp', roleId: 'role-dp', userId: 'dirProj', roleCode: 'DIR_PROJ', revokedAt: null },
    { id: 'h-dc', roleId: 'role-dc', userId: 'dirCom', roleCode: 'DIR_COM', revokedAt: null },
  );
  // NEGOCIOS tem gerente oficial; MIDIAS está vaga (coberta pela Diretoria Comercial) com delegação ativa.
  s.assignments.push({ unitId: 'unit-neg', userId: 'mgr', appointedById: 'pres', appointedAt: new Date(0) });
  s.delegations.push({
    id: 'dlg-1',
    unitId: 'unit-mid',
    delegateId: 'other',
    grantedById: 'dirCom',
    reason: null,
    revokedAt: null,
    revokedById: null,
    createdAt: new Date(0),
  });
  world.deptOf = {
    dirProj: 'ADMJURFIN',
    dirCom: 'MIDIAS',
    mgr: 'NEGOCIOS',
    ass: 'NEGOCIOS',
    cand: 'NEGOCIOS',
    other: 'MIDIAS',
    off: 'NEGOCIOS',
  };
  world.fake = f;
  world.session = null;
  world.orgDown = false;
}

beforeEach(seedWorld);

/** O POST de delegação precisa de unidade sem delegação ativa; o DELETE precisa de uma ativa. */
const prepare = (c: Case) => {
  if (c.name === 'POST /api/units/[code]/delegation') world.fake.state.delegations.length = 0;
};

describe.each(CASES)('$name', (c) => {
  it('sem sessão → 401, corpo só { error }, sem escrita', async () => {
    prepare(c);
    const before = snapshot();
    const res = await c.run(null as unknown as string);
    expect(res.status).toBe(401);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(snapshot()).toBe(before);
  });

  it.each(['pend', 'off'])('conta %s (pendente/inativa) → 403, corpo só { error }, sem escrita', async (user) => {
    prepare(c);
    const before = snapshot();
    const res = await c.run(user);
    expect(res.status).toBe(403);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(snapshot()).toBe(before);
  });

  it('persona fora da lista → 403, corpo só { error }, sem escrita', async () => {
    for (const user of ACTIVE.filter((u) => !c.allowed.includes(u))) {
      resetFor(c);
      const before = snapshot();
      const res = await c.run(user);
      expect(res.status, `${user} deveria receber 403`).toBe(403);
      expect(Object.keys(await res.json()), user).toEqual(['error']);
      expect(snapshot(), `${user} não pode escrever`).toBe(before);
    }
  });

  it('persona da lista executa e grava', async () => {
    for (const user of c.allowed) {
      resetFor(c);
      const before = snapshot();
      const res = await c.run(user);
      expect(res.status, `${user} deveria ser autorizado`).toBe(c.expectedStatus);
      expect(snapshot(), `${user} deveria gravar`).not.toBe(before);
    }
  });

  it('hierarquia indisponível → 503 para todos (inclusive Presidente e Vice), corpo só { error }, sem escrita', async () => {
    for (const user of ACTIVE) {
      resetFor(c);
      world.orgDown = true;
      const before = snapshot();
      const res = await c.run(user);
      expect(res.status, `${user} deveria receber 503`).toBe(503);
      expect(Object.keys(await res.json()), user).toEqual(['error']);
      expect(snapshot(), `${user} não pode escrever`).toBe(before);
    }
  });
});

/** Cada persona parte do estado inicial. */
function resetFor(c: Case) {
  seedWorld();
  prepare(c);
}

describe('hierarquia indisponível: sessão e conta continuam sendo checadas antes', () => {
  it('sem sessão segue 401 e pendente segue 403, mesmo com a hierarquia fora', async () => {
    world.orgDown = true;
    expect((await call(MANAGER, 'PUT', null, { code: 'NEGOCIOS' }, { userId: 'cand' })).status).toBe(401);
    expect((await call(MANAGER, 'PUT', 'pend', { code: 'NEGOCIOS' }, { userId: 'cand' })).status).toBe(403);
  });
});
