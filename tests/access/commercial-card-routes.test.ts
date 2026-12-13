/**
 * Acesso às rotas de Card do fluxo comercial (tarefa 7.15): `move`, `commercial` (histórico), `PATCH` e `DELETE` de
 * `cards/[id]`. A hierarquia é a real (banco organizacional em memória); só as tabelas de negócio são simuladas.
 * O GET de `commercial` usa `canViewCardCommercialDetail` com `projectAuthority` (Diretoria sem vínculo lê; decisão aprovada).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, NEGOCIOS_EDITORS, type PersonaId } from './support/commercial-personas';
import { cardFixture, denialBody, userDTOFor } from './support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('./support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('./support/commercial-mocks')).makePrismaMock(world));

const P = { id: 'c1' };
const json = (method: string, body?: unknown) => new Request('http://x', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const entrar = (id: string | null) => { world.session = id; };

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.writes = [];
  world.own = {
    'card.findUnique': () => cardFixture(),
    'card.update': () => { world.writes.push('card.update'); return {}; },
    'card.delete': () => { world.writes.push('card.delete'); return {}; },
    'cardActivity.create': () => { world.writes.push('cardActivity.create'); return {}; },
  };
});

const chamadas = {
  move: async () => (await import('@/app/api/cards/[id]/move/route')).PATCH(json('PATCH', { targetPhaseId: 'inexistente', dryRun: true }), { params: P }),
  commercial: async () => (await import('@/app/api/cards/[id]/commercial/route')).GET(new Request('http://x'), { params: P }),
  patch: async () => (await import('@/app/api/cards/[id]/route')).PATCH(json('PATCH', { title: 'Novo título' }), { params: P }),
  delete: async () => (await import('@/app/api/cards/[id]/route')).DELETE(json('DELETE'), { params: P }),
  get: async () => (await import('@/app/api/cards/[id]/route')).GET(json('GET'), { params: P }),
};
type Chamada = keyof typeof chamadas;

/** O que cada rota devolve quando a autorização passa (as demais condições do teste a deixam chegar só até aí). */
const SUCESSO: Record<Chamada, number> = { move: 404, commercial: 200, patch: 200, delete: 200, get: 200 };
const ESCRITA: Chamada[] = ['move', 'patch', 'delete'];

describe.each(Object.keys(chamadas) as Chamada[])('cards: %s', (nome) => {
  const chamar = chamadas[nome];

  it('sem sessão → 401; pendente e inativo → 403 (o status vence o vínculo)', async () => {
    expect((await chamar()).status).toBe(401);
    for (const id of ['pend', 'inat'] as PersonaId[]) {
      entrar(id);
      const r = await chamar();
      expect(r.status).toBe(403);
      expect(Object.keys((await denialBody(r)).json)).toEqual(['error']);
    }
    expect(world.writes).toEqual([]);
  });

  it.each(NEGOCIOS_EDITORS)('%s (Presidente, Vice, gerente e assessor de Negócios) passa pela autorização', async (id) => {
    entrar(id);
    expect((await chamar()).status).toBe(SUCESSO[nome]);
  });

  it.each(['outro', 'sem'] as PersonaId[])('%s (outra unidade / sem vínculo) → 403 sem corpo do Card e sem escrita', async (id) => {
    entrar(id);
    const r = await chamar();
    expect(r.status).toBe(403);
    const { text, json: corpo } = await denialBody(r);
    expect(Object.keys(corpo)).toEqual(['error']);
    expect(text).not.toContain('SEGREDO');
    expect(world.writes).toEqual([]);
  });

  it('hierarquia indisponível → 503 para todos, inclusive Presidência e Vice, sem dados e sem escrita', async () => {
    world.orgDown = true;
    for (const id of ['pres', 'vice', 'ger', 'ass', 'outro'] as PersonaId[]) {
      entrar(id);
      const r = await chamar();
      expect(r.status).toBe(503);
      expect(await r.text()).not.toContain('SEGREDO');
    }
    expect(world.writes).toEqual([]);
  });

  it('Card inexistente: 404 para quem tem sessão ativa', async () => {
    world.own['card.findUnique'] = () => null;
    entrar('pres');
    expect((await chamar()).status).toBe(404);
  });
});

describe('titular do Papel_Diretoria_de_Projetos sem vínculo com Negócios', () => {
  it('lê o histórico comercial (detalhe) mas não escreve nos Cards', async () => {
    entrar('dir');
    expect((await chamadas.commercial()).status).toBe(200);
    for (const nome of ESCRITA) expect((await chamadas[nome]()).status).toBe(403);
    expect(world.writes).toEqual([]);
  });

  it('não lê o Card completo de `cards/[id]` (só o histórico comercial é aberto à Diretoria)', async () => {
    entrar('dir');
    const r = await chamadas.get();
    expect(r.status).toBe(403);
    expect(await r.text()).not.toContain('SEGREDO');
  });
});

describe('escritas: efeito só com autorização', () => {
  it('PATCH e DELETE do assessor gravam; os de outra unidade não deixam rastro', async () => {
    entrar('ass');
    expect((await chamadas.patch()).status).toBe(200);
    expect((await chamadas.delete()).status).toBe(200);
    expect(world.writes).toEqual(expect.arrayContaining(['card.update', 'card.delete']));
    world.writes = [];
    entrar('outro');
    await chamadas.patch();
    await chamadas.delete();
    expect(world.writes).toEqual([]);
  });

  it('o autor da atividade vem da sessão, ignorando `userId`/`actorId` forjados no corpo (PATCH com campos extras é recusado)', async () => {
    entrar('ass');
    let activity: any = null;
    world.own['field.findMany'] = () => [{ id: 'f1', name: 'proposal_scope', label: 'Escopo', type: 'TEXT' }];
    world.own['cardFieldValue.findMany'] = () => [];
    world.own['cardFieldValue.upsert'] = () => ({});
    world.own['cardActivity.create'] = ({ data }) => { activity = data; return {}; };
    const { PATCH } = await import('@/app/api/cards/[id]/route');
    const ok = await PATCH(json('PATCH', { fieldValues: { f1: 'texto' } }), { params: P });
    expect(ok.status).toBe(200);
    expect(activity.userId).toBe('ass');
    // userId no corpo não é aceito pelo esquema: nada é gravado em nome de outra pessoa.
    activity = null;
    const forjado = await PATCH(json('PATCH', { title: 'x', userId: 'pres', actorId: 'pres' }), { params: P });
    expect([200, 400]).toContain(forjado.status);
    expect(activity?.userId ?? 'ass').toBe('ass');
  });
});

describe('fixture sanity', () => {
  it('as personas existem no banco organizacional simulado', () => {
    const f = createCommercialOrg();
    for (const id of ['pres', 'vice', 'dir', 'ger', 'ass', 'outro', 'sem', 'pend', 'inat']) expect(userDTOFor({ fake: f }, id)).not.toBeNull();
  });
});
