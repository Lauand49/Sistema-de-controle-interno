/**
 * Caixa de notificações: cada pessoa só lê e marca como lidas as próprias (offline, Prisma simulado
 * com um filtro por `userId`, como o banco faria).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  session: null as null | { id: string },
  pessoas: {} as Record<string, any>,
  notificacoes: [] as any[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: world.session } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return { ...real, findUserDTO: async (id: string) => world.pessoas[id] ?? null };
});
vi.mock('@/lib/prisma', () => {
  const casa = (n: any, where: any) =>
    (where.id === undefined || n.id === where.id) &&
    (where.userId === undefined || n.userId === where.userId) &&
    (where.readAt === undefined || n.readAt === where.readAt);
  return {
    prisma: {
      notification: {
        findMany: async ({ where, take }: any) =>
          world.notificacoes.filter((n) => casa(n, where)).slice(0, take),
        count: async ({ where }: any) => world.notificacoes.filter((n) => casa(n, where)).length,
        findFirst: async ({ where }: any) => world.notificacoes.find((n) => casa(n, where)) ?? null,
        updateMany: async ({ where, data }: any) => {
          const alvo = world.notificacoes.filter((n) => casa(n, where));
          alvo.forEach((n) => Object.assign(n, data));
          return { count: alvo.length };
        },
      },
    },
  };
});

import { GET as listar } from '@/app/api/notifications/route';
import { PATCH as marcarLida } from '@/app/api/notifications/[id]/read/route';

const pessoa = (id: string, status = 'ATIVO') => ({
  id,
  name: id,
  email: `${id}@scitecjr.com`,
  status,
  globalRole: null,
  departmentCode: 'GENTE',
  departmentRole: 'ASSESSOR',
  sectors: [],
});
const notif = (id: string, userId: string, readAt: Date | null = null) => ({
  id,
  userId,
  type: 'X',
  title: `t-${id}`,
  body: null,
  projectId: null,
  readAt,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  emailStatus: 'PENDENTE',
  emailLastError: 'segredo',
});
const entrar = (id: string | null) => {
  world.session = id ? { id } : null;
};
const get = (qs = '') => listar(new Request(`http://x/api/notifications${qs}`), { params: {} as never });
const patch = (id: string) =>
  marcarLida(new Request('http://x', { method: 'PATCH' }), { params: { id } });

beforeEach(() => {
  world.session = null;
  world.pessoas = { ana: pessoa('ana'), beto: pessoa('beto'), pend: pessoa('pend', 'PENDENTE') };
  world.notificacoes = [notif('n1', 'ana'), notif('n2', 'ana', new Date()), notif('n3', 'beto')];
});

describe('GET /api/notifications', () => {
  it('sem sessão → 401; conta pendente → 403', async () => {
    expect((await get()).status).toBe(401);
    entrar('pend');
    expect((await get()).status).toBe(403);
  });

  it('devolve só as da própria pessoa, com não lidas, sem campos de e-mail', async () => {
    entrar('ana');
    const body = await (await get()).json();
    expect(body.notifications.map((n: any) => n.id).sort()).toEqual(['n1', 'n2']);
    expect(body.unreadCount).toBe(1);
    expect(JSON.stringify(body)).not.toMatch(/emailStatus|segredo|userId/);
  });

  it('ignora userId enviado na consulta e filtra por não lidas', async () => {
    entrar('beto');
    const body = await (await get('?userId=ana&unread=true')).json();
    expect(body.notifications.map((n: any) => n.id)).toEqual(['n3']);
  });
});

describe('PATCH /api/notifications/[id]/read', () => {
  it('marca a própria como lida (idempotente)', async () => {
    entrar('ana');
    expect((await patch('n1')).status).toBe(200);
    expect(world.notificacoes[0].readAt).toBeInstanceOf(Date);
    expect((await patch('n1')).status).toBe(200);
  });

  it('notificação de outra pessoa → 404 e nada muda', async () => {
    entrar('ana');
    const res = await patch('n3');
    expect(res.status).toBe(404);
    expect(world.notificacoes[2].readAt).toBeNull();
  });

  it('sem sessão → 401', async () => {
    expect((await patch('n1')).status).toBe(401);
  });
});
