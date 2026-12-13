/**
 * Acesso às rotas de valor e reversão (tarefa 7.18): `value-adjustment`, `reopen` e `cancel`.
 * Quem pode agir é `canEditUnit` da unidade do Card (D-20); o autor registrado é sempre o da sessão.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, NEGOCIOS_EDITORS, type PersonaId } from './support/commercial-personas';
import { cardFixture, denialBody } from './support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], calls: [] as any[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('./support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('./support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/commercial/repository', async (orig) => ({
  ...(await orig<typeof import('@/lib/commercial/repository')>()),
  adjustCommercialValue: async (input: any) => { world.writes.push('adjust'); world.calls.push(input); },
  reverseCommercialCard: async (input: any) => { world.writes.push(input.action); world.calls.push(input); },
}));

const P = { id: 'c1' };
const post = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) });
const entrar = (id: string | null) => { world.session = id; };

const rotas = {
  'value-adjustment': { corpo: { value: '12000.00', justification: 'Renegociação aprovada.' }, chamar: async (body: unknown) => (await import('@/app/api/cards/[id]/value-adjustment/route')).POST(post(body), { params: P }) },
  reopen: { corpo: { targetPhaseId: 'ph-rd', justification: 'Cliente voltou.' }, chamar: async (body: unknown) => (await import('@/app/api/cards/[id]/reopen/route')).POST(post(body), { params: P }) },
  cancel: { corpo: { justification: 'Cliente desistiu.' }, chamar: async (body: unknown) => (await import('@/app/api/cards/[id]/cancel/route')).POST(post(body), { params: P }) },
};

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.writes = [];
  world.calls = [];
  world.own = { 'card.findUnique': () => cardFixture({}, { stageType: 'GANHO', name: 'Ganho', isFinal: true }) };
});

describe.each(Object.entries(rotas))('POST /api/cards/[id]/%s', (_nome, { corpo, chamar }) => {
  it('sem sessão → 401; pendente e inativo → 403, sem executar a ação', async () => {
    expect((await chamar(corpo)).status).toBe(401);
    for (const id of ['pend', 'inat'] as PersonaId[]) { entrar(id); expect((await chamar(corpo)).status).toBe(403); }
    expect(world.writes).toEqual([]);
  });

  it.each(NEGOCIOS_EDITORS)('%s (Presidente, Vice, gerente e assessor de Negócios) executa com o autor da sessão', async (id) => {
    entrar(id);
    const r = await chamar(corpo);
    expect(r.status).toBe(200);
    expect(world.calls).toHaveLength(1);
    expect(world.calls[0].actor.id).toBe(id);
    expect(world.calls[0].cardId).toBe('c1');
  });

  it.each(['outro', 'sem', 'dir'] as PersonaId[])('%s (outra unidade, sem vínculo, Diretoria sem vínculo) → 403 sem dados e sem executar', async (id) => {
    entrar(id);
    const r = await chamar(corpo);
    expect(r.status).toBe(403);
    const { text, json } = await denialBody(r);
    expect(Object.keys(json)).toEqual(['error']);
    expect(text).not.toContain('SEGREDO');
    expect(world.writes).toEqual([]);
  });

  it('o autor vem da sessão: id de usuário forjado no corpo é recusado (400) e a ação não roda', async () => {
    entrar('ass');
    for (const campo of ['actorId', 'userId', 'actor']) {
      const r = await chamar({ ...corpo, [campo]: 'pres' });
      expect(r.status).toBe(400);
    }
    expect(world.writes).toEqual([]);
    // com o corpo correto, o autor é quem tem a sessão, nunca um id enviado
    expect((await chamar(corpo)).status).toBe(200);
    expect(world.calls.map((c) => c.actor.id)).toEqual(['ass']);
  });

  it('hierarquia indisponível → 503 para todos, inclusive Presidência e Vice', async () => {
    world.orgDown = true;
    for (const id of ['pres', 'vice', 'ger', 'ass', 'outro'] as PersonaId[]) { entrar(id); expect((await chamar(corpo)).status).toBe(503); }
    expect(world.writes).toEqual([]);
  });

  it('Card inexistente → 404', async () => {
    world.own['card.findUnique'] = () => null;
    entrar('pres');
    expect((await chamar(corpo)).status).toBe(404);
  });
});
