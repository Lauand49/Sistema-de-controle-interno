/** PATCH/DELETE /api/cards/[id] (Req. 3.8-3.10, 12.11): valor final/data de fechamento, validação de CURRENCY/DATE e exclusão. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  actor: 'neg',
  orgDown: false,
  closed: false,
  values: {} as Record<string, string>,
  card: { id: 'c1', title: 'Card', description: null as string | null },
  writes: [] as string[],
  deleted: [] as string[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => {
    if (world.orgDown) throw new (await import('@/lib/org/errors')).OrgUnavailableError();
    return actor;
  },
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: world.actor } }) }));
const PEOPLE: Record<string, any> = {
  neg: { id: 'neg', name: 'Ana', email: 'a@x', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [] },
  gente: { id: 'gente', name: 'Gil', email: 'g@x', status: 'ATIVO', globalRole: null, departmentCode: 'GENTE', departmentRole: 'ASSESSOR', sectors: [] },
};
vi.mock('@/lib/users', () => ({ findUserDTO: async (id: string) => PEOPLE[id] ?? null }));

const FIELDS: Record<string, { id: string; name: string; label: string; type: string }> = {
  'f-final': { id: 'f-final', name: 'final_value', label: 'Valor final', type: 'CURRENCY' },
  'f-data': { id: 'f-data', name: 'closing_date', label: 'Data do fechamento', type: 'DATE' },
  'f-prop': { id: 'f-prop', name: 'proposal_value', label: 'Valor da proposta', type: 'CURRENCY' },
  'f-obs': { id: 'f-obs', name: 'closing_notes', label: 'Observações', type: 'TEXTAREA' },
} as any;

vi.mock('@/lib/prisma', () => {
  const prisma: any = {
    card: {
      findUnique: async () => ({
        ...world.card,
        phase: { pipeId: 'p1', pipe: { unit: { code: 'NEGOCIOS' } }, fields: [] },
        values: [],
        activities: [],
      }),
      update: async ({ data }: any) => { world.writes.push('card'); Object.assign(world.card, data); },
      delete: async ({ where }: any) => { world.deleted.push(where.id); },
    },
    field: {
      findMany: async ({ where }: any) => where.id.in.map((id: string) => FIELDS[id]).filter(Boolean),
    },
    commercialEvent: { findFirst: async () => (world.closed ? { id: 'ev1' } : null) },
    cardFieldValue: {
      findMany: async ({ where }: any) =>
        where.fieldId.in.filter((id: string) => id in world.values).map((id: string) => ({ fieldId: id, value: world.values[id] })),
      upsert: async ({ where, update }: any) => { world.writes.push('value'); world.values[where.cardId_fieldId.fieldId] = update.value; },
    },
    cardActivity: { create: async () => { world.writes.push('activity'); } },
  };
  return { prisma };
});

const patch = async (body: unknown) => {
  const { PATCH } = await import('@/app/api/cards/[id]/route');
  const res = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
};
const del = async () => {
  const { DELETE } = await import('@/app/api/cards/[id]/route');
  const res = await DELETE(new Request('http://x', { method: 'DELETE' }), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
};

beforeEach(() => {
  world.actor = 'neg';
  world.orgDown = false;
  world.closed = false;
  world.values = { 'f-final': '10000.00', 'f-data': '2026-05-01' };
  world.card = { id: 'c1', title: 'Card', description: null };
  world.writes = [];
  world.deleted = [];
});

describe('PATCH /api/cards/[id] com fechamento comercial', () => {
  it('recusa mudar o valor final de Card fechado (409 USE_VALUE_ADJUSTMENT_ROUTE) sem gravar nada', async () => {
    world.closed = true;
    const r = await patch({ title: 'Novo', fieldValues: { 'f-final': '12000.00' } });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('USE_VALUE_ADJUSTMENT_ROUTE');
    expect(r.body.error).toMatch(/ajuste de valor/i);
    expect(world.writes).toEqual([]);
    expect(world.values['f-final']).toBe('10000.00');
  });

  it('recusa mudar a data de fechamento de Card fechado', async () => {
    world.closed = true;
    const r = await patch({ fieldValues: { 'f-data': '2026-06-02' } });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('USE_VALUE_ADJUSTMENT_ROUTE');
    expect(world.writes).toEqual([]);
  });

  it('aceita reenviar o mesmo valor e data, e editar título e campos fora do fechamento', async () => {
    world.closed = true;
    const r = await patch({
      title: 'Novo título',
      description: 'Texto',
      fieldValues: { 'f-final': '10000', 'f-data': '2026-05-01', 'f-prop': '9000.50', 'f-obs': 'ok' },
    });
    expect(r.status).toBe(200);
    expect(world.card.title).toBe('Novo título');
    expect(world.values['f-prop']).toBe('9000.50');
  });

  it('Card sem fechamento (inclui legado em GANHO) continua editável nos campos de valor e data', async () => {
    const r = await patch({ fieldValues: { 'f-final': '15000.00', 'f-data': '2026-07-10' } });
    expect(r.status).toBe(200);
    expect(world.values).toMatchObject({ 'f-final': '15000.00', 'f-data': '2026-07-10' });
  });

  it.each([
    ['CURRENCY com vírgula', { 'f-prop': '1.000,50' }],
    ['CURRENCY texto', { 'f-prop': 'abc' }],
    ['CURRENCY número JSON', { 'f-prop': 1000 }],
    ['DATE fora do calendário', { 'f-data': '2026-02-30' }],
    ['DATE em outro formato', { 'f-data': '01/05/2026' }],
  ])('responde 400 e não grava com %s', async (_nome, fieldValues) => {
    const r = await patch({ title: 'Não deve gravar', fieldValues });
    expect(r.status).toBe(400);
    expect(world.writes).toEqual([]);
    expect(world.card.title).toBe('Card');
  });

  it('campo de outro funil continua 400 antes de qualquer gravação', async () => {
    const r = await patch({ title: 'X', fieldValues: { desconhecido: '1' } });
    expect(r.status).toBe(400);
    expect(world.writes).toEqual([]);
  });

  it('403 para quem não é da unidade e 503 com a hierarquia indisponível', async () => {
    world.closed = true;
    world.actor = 'gente';
    expect((await patch({ fieldValues: { 'f-final': '1.00' } })).status).toBe(403);
    world.actor = 'neg';
    world.orgDown = true;
    expect((await patch({ title: 'X' })).status).toBe(503);
    expect(world.writes).toEqual([]);
  });
});

describe('DELETE /api/cards/[id]', () => {
  it('recusa a exclusão de Card com fechamento (409) orientando reabrir ou cancelar', async () => {
    world.closed = true;
    const r = await del();
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/reabra ou cancele/i);
    expect(world.deleted).toEqual([]);
  });

  it('exclui Card sem Evento_Comercial de fechamento (legado em GANHO incluído)', async () => {
    const r = await del();
    expect(r.status).toBe(200);
    expect(world.deleted).toEqual(['c1']);
  });

  it('403 para quem não é da unidade e 503 com a hierarquia indisponível', async () => {
    world.actor = 'gente';
    expect((await del()).status).toBe(403);
    world.actor = 'neg';
    world.orgDown = true;
    expect((await del()).status).toBe(503);
    expect(world.deleted).toEqual([]);
  });
});
