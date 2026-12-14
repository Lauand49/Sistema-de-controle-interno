/** POST /api/cards/[id]/value-adjustment (Req. 12.11): rota indicada pelo 409 USE_VALUE_ADJUSTMENT_ROUTE do PATCH. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSING_FIELD_NAMES, COMMERCIAL_CONFIG } from '@/lib/commercial/config';

const world = vi.hoisted(() => ({
  actor: 'neg',
  cardExists: true,
  calls: [] as any[],
  failWith: null as null | { code: string; message: string; status: number },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: world.actor } }) }));
const PEOPLE: Record<string, any> = {
  neg: { id: 'neg', name: 'Ana', email: 'a@x', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [] },
  gente: { id: 'gente', name: 'Gil', email: 'g@x', status: 'ATIVO', globalRole: null, departmentCode: 'GENTE', departmentRole: 'ASSESSOR', sectors: [] },
};
vi.mock('@/lib/users', () => ({ findUserDTO: async (id: string) => PEOPLE[id] ?? null }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    card: {
      findUnique: async () => (world.cardExists ? { phase: { pipe: { unit: { code: 'NEGOCIOS' } } } } : null),
    },
  },
}));
vi.mock('@/lib/commercial/repository', () => {
  class CommercialRepositoryError extends Error {
    constructor(public code: string, message: string, public status = 422) {
      super(message);
    }
  }
  return {
    CommercialRepositoryError,
    adjustCommercialValue: async (input: any) => {
      world.calls.push(input);
      if (world.failWith) throw new CommercialRepositoryError(world.failWith.code, world.failWith.message, world.failWith.status);
    },
  };
});

const post = async (body: unknown) => {
  const { POST } = await import('@/app/api/cards/[id]/value-adjustment/route');
  const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
};

beforeEach(() => {
  world.actor = 'neg';
  world.cardExists = true;
  world.calls = [];
  world.failWith = null;
});

describe('POST /api/cards/[id]/value-adjustment', () => {
  it('ajusta o valor com justificativa e usa o autor da sessão', async () => {
    const r = await post({ value: '12000.00', justification: 'Renegociação aprovada' });
    expect(r.status).toBe(200);
    expect(world.calls).toHaveLength(1);
    expect(world.calls[0]).toMatchObject({ cardId: 'c1', value: '12000.00', justification: 'Renegociação aprovada' });
    expect(world.calls[0].actor.id).toBe('neg');
  });

  it('400 sem justificativa ou com campo extra (autor não vem do cliente)', async () => {
    expect((await post({ value: '12000.00' })).status).toBe(400);
    expect((await post({ value: '12000.00', justification: 'ok', actorId: 'x' })).status).toBe(400);
    expect(world.calls).toEqual([]);
  });

  it('404 para Card inexistente e 403 para quem não é da unidade', async () => {
    world.cardExists = false;
    expect((await post({ value: '1.00', justification: 'ok' })).status).toBe(404);
    world.cardExists = true;
    world.actor = 'gente';
    expect((await post({ value: '1.00', justification: 'ok' })).status).toBe(403);
    expect(world.calls).toEqual([]);
  });

  it('repassa o status e o código da regra de negócio (Card não fechado → 409)', async () => {
    world.failWith = { code: 'CARD_NOT_WON', message: 'Card sem fechamento.', status: 409 };
    const r = await post({ value: '1.00', justification: 'ok' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CARD_NOT_WON');
  });
});

describe('CLOSING_FIELD_NAMES (lib/commercial/config.ts)', () => {
  it('cobre valor final, data de fechamento e o apelido antigo', () => {
    expect([...CLOSING_FIELD_NAMES]).toEqual([COMMERCIAL_CONFIG.fields.finalValue, 'closing_date', 'contract_signed_date']);
  });
});
