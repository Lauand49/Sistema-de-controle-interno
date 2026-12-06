/**
 * Hierarquia indisponível (decisão de autorização do dono):
 *  - a requisição autenticada normal NÃO consulta a hierarquia (só dados básicos do usuário);
 *  - ações que dependem dela leem as unidades tocadas NA HORA e, se falhar, respondem 503
 *    ORG_UNAVAILABLE para TODOS (inclusive Presidência e Vice), com corpo só `{ error }`;
 *  - áreas que não dependem da hierarquia continuam funcionando.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const state = vi.hoisted(() => ({
  fail: false,
  session: 'm1' as string | null,
  users: {} as Record<string, Record<string, unknown>>,
  orgCalls: 0,
}));

const userRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id,
  email: `${id}@scitecjr.com`,
  avatar: null,
  cargo: null,
  status: 'ATIVO',
  globalRole: null,
  departmentRole: 'ASSESSOR',
  department: { code: 'MIDIAS', name: 'Mídias' },
  sectorMemberships: [],
  lastLoginAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...over,
});

vi.mock('@/auth', () => ({
  auth: async () => (state.session ? { user: { id: state.session } } : null),
}));

vi.mock('@/lib/prisma', () => {
  const orgRead = (result: unknown) => async () => {
    state.orgCalls++;
    if (state.fail) throw Object.assign(new Error('postgres://user:segredo@host/db'), { code: 'P1001' });
    return result;
  };
  const prisma: Record<string, unknown> = {
    user: {
      // Leitura básica do usuário (nunca falha: a falha é só da hierarquia).
      findUnique: async ({ where }: { where: { id: string } }) => userRow(where.id, state.users[where.id] ?? {}),
      findMany: orgRead([]),
    },
    orgRole: { findMany: orgRead([]) },
    orgRoleHolder: { findMany: orgRead([]) },
    unitManagerAssignment: { findMany: orgRead([]) },
    managerDelegation: { findMany: orgRead([]) },
    unit: { findMany: orgRead([]) },
  };
  prisma.$transaction = async (fn: (tx: unknown) => unknown) => fn(prisma);
  return { prisma };
});

import { findUserDTO, toUserDTO } from '@/lib/users';
import { loadActorOrgForUnits, OrgUnavailableError } from '@/lib/org/load';
import { errorResponse } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { canManageManagers, canViewUnit, type Person } from '@/lib/permissions';

beforeEach(() => {
  state.fail = false;
  state.session = 'm1';
  state.users = {};
  state.orgCalls = 0;
  vi.restoreAllMocks();
});

describe('requisição autenticada normal', () => {
  it('traz só os dados básicos: sem org, sem orgUnavailable e sem consultas organizacionais', async () => {
    const u = await findUserDTO('m1');
    expect(u).not.toBeNull();
    expect('org' in u!).toBe(false);
    expect('orgUnavailable' in u!).toBe(false);
    expect(state.orgCalls).toBe(0);
  });

  it('a hierarquia fora do ar não afeta a requisição básica nem áreas independentes', async () => {
    state.fail = true;
    const u = (await findUserDTO('m1')) as Person;
    expect(u).not.toBeNull();
    expect(state.orgCalls).toBe(0);
    expect(canViewUnit(u, 'MIDIAS')).toBe(true);
  });

  it('toUserDTO de terceiros (listas) nunca traz orgUnavailable nem org', () => {
    const dto = toUserDTO(userRow('t1') as never);
    expect('orgUnavailable' in dto).toBe(false);
    expect('org' in dto).toBe(false);
  });

  it('sem org, quem não é da Presidência não gerencia gerentes (nega por padrão)', async () => {
    const u = (await findUserDTO('m1')) as Person;
    expect(canManageManagers(u, 'MIDIAS')).toBe(false);
  });
});

describe('ação que depende da hierarquia: falha fechado', () => {
  for (const [nome, over] of [
    ['membro', {}],
    ['Presidente', { globalRole: 'PRESIDENTE', department: null, departmentRole: null }],
    ['Vice', { globalRole: 'VICE_PRESIDENTE', department: null, departmentRole: null }],
  ] as const) {
    it(`${nome}: a carga escopada lança OrgUnavailableError (503, ORG_UNAVAILABLE) e não vaza detalhes`, async () => {
      state.users.m1 = { ...over };
      state.fail = true;
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const actor = (await findUserDTO('m1'))!;
      const err = await loadActorOrgForUnits(prisma as never, actor, ['MIDIAS']).catch((e) => e);
      expect(err).toBeInstanceOf(OrgUnavailableError);
      expect(err.status).toBe(503);
      expect(err.code).toBe('ORG_UNAVAILABLE');
      expect(err.message).toBe('Não foi possível verificar a hierarquia agora. Tente novamente em instantes.');
      const logged = JSON.stringify(spy.mock.calls);
      expect(spy).toHaveBeenCalled();
      expect(logged).not.toContain('segredo');
      expect(logged).not.toContain('m1@scitecjr.com');
    });
  }

  it('errorResponse mapeia para 503 com corpo só { error }', async () => {
    const res = errorResponse(new OrgUnavailableError());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: 'Não foi possível verificar a hierarquia agora. Tente novamente em instantes.',
    });
  });

  it('rota de gerência: Presidente também recebe 503 e nada é gravado', async () => {
    state.users.m1 = { globalRole: 'PRESIDENTE', department: null, departmentRole: null };
    state.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { PUT, DELETE } = await import('@/app/api/units/[code]/manager/route');
    const put = await PUT(
      new Request('http://x', { method: 'PUT', body: JSON.stringify({ userId: 'u2' }) }),
      { params: { code: 'MIDIAS' } },
    );
    expect(put.status).toBe(503);
    expect(Object.keys(await put.json())).toEqual(['error']);
    const del = await DELETE(new Request('http://x', { method: 'DELETE' }), { params: { code: 'MIDIAS' } });
    expect(del.status).toBe(503);
  });

  it('rota de papéis de direção: Vice recebe 503 enquanto a hierarquia estiver fora', async () => {
    state.users.m1 = { globalRole: 'VICE_PRESIDENTE', department: null, departmentRole: null };
    state.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { POST } = await import('@/app/api/org/roles/[code]/grant/route');
    const res = await POST(
      new Request('http://x', { method: 'POST', body: JSON.stringify({ userId: 'u2' }) }),
      { params: { code: 'DIRETORIA' } },
    );
    expect(res.status).toBe(503);
  });

  it('/api/me segue respondendo, sem org e com orgUnavailable (aviso para a interface)', async () => {
    state.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { GET } = await import('@/app/api/me/route');
    const res = await GET(new Request('http://x'), { params: {} as never });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe('m1');
    expect(body.orgUnavailable).toBe(true);
    expect(body.org).toBeUndefined();
  });
});
