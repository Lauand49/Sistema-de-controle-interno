/**
 * Acesso ao painel comercial (tarefa 8.6): `GET /api/dashboards/units/[code]` com os indicadores do funil.
 * A hierarquia é a real (banco organizacional em memória, personas do Overview); o repositório do painel é o
 * duplo em memória de `tests/dashboards/support/fake-repo.ts`, com as linhas agregadas comerciais registradas.
 * Os indicadores só existem na unidade de vendas e seguem as permissões e o escopo do painel (Req. 15.9, 15.11, 15.12).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, type PersonaId } from './support/commercial-personas';
import { denialBody } from './support/commercial-mocks';
import { createFakeRepo, makePerson } from '../dashboards/support/fake-repo';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import type { CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';

const world = vi.hoisted(() => ({
  session: null as string | null,
  fake: null as any,
  orgDown: false,
  own: {} as Record<string, (a: any) => unknown>,
  repo: null as any,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({
  ...(await orig<typeof import('@/lib/users')>()),
  findUserDTO: async (id: string) => (await import('./support/commercial-mocks')).userDTOFor(world, id),
}));
vi.mock('@/lib/prisma', async () => (await import('./support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/dashboards/repository', () => ({ prismaDashboardRepository: () => world.repo }));

const SALES = COMMERCIAL_CONFIG.salesUnitCode;
const OTHER = 'GENTE';
const ROWS: CommercialAggregateRows = {
  closings: [{ cardId: 'c1', occurredAt: new Date() }],
  losses: [{ cardId: 'c2', occurredAt: new Date() }],
  proposals: [{ cardId: 'c3', occurredAt: new Date() }],
  reversals: [{ type: 'REOPENED', occurredAt: new Date() }, { type: 'CANCELLED', occurredAt: new Date() }],
  proposalsOpenNow: 3,
};
const PEOPLE = [
  makePerson({ id: 'pres', globalRole: 'PRESIDENTE' }),
  makePerson({ id: 'vice', globalRole: 'VICE_PRESIDENTE' }),
  makePerson({ id: 'dir', departmentCode: 'GENTE', departmentRole: 'ASSESSOR' }),
  makePerson({ id: 'ger', departmentCode: SALES as 'NEGOCIOS', departmentRole: 'GERENTE' }),
  makePerson({ id: 'ass', departmentCode: SALES as 'NEGOCIOS', departmentRole: 'ASSESSOR' }),
  makePerson({ id: 'outro', departmentCode: 'GENTE', departmentRole: 'ASSESSOR' }),
  makePerson({ id: 'sem' }),
  makePerson({ id: 'pend', status: 'PENDENTE', departmentCode: SALES as 'NEGOCIOS', departmentRole: 'ASSESSOR' }),
  makePerson({ id: 'inat', status: 'INATIVO', departmentCode: SALES as 'NEGOCIOS', departmentRole: 'ASSESSOR' }),
];
let aggregateCalls = 0;
beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.own = {};
  aggregateCalls = 0;
  const base = createFakeRepo({ people: PEOPLE });
  world.repo = Object.assign(Object.create(base), base, {
    commercialAggregates: async () => {
      aggregateCalls++;
      return ROWS;
    },
  });
});
const entrar = (id: string | null) => {
  world.session = id;
};
const chamar = async (code: string, query = '') =>
  (await import('@/app/api/dashboards/units/[code]/route')).GET(new Request(`http://x/api/dashboards/units/${code}${query}`), {
    params: { code },
  });
/** Todas as chaves do JSON, em qualquer profundidade. */
function keysOf(value: unknown, acc = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, acc));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      acc.add(k);
      keysOf(v, acc);
    }
  }
  return acc;
}

describe('painel comercial: unidade de vendas', () => {
  it('sem sessão → 401, sem consultar os indicadores', async () => {
    expect((await chamar(SALES)).status).toBe(401);
    expect(aggregateCalls).toBe(0);
  });
  it.each(['pend', 'inat'] as PersonaId[])('%s (pendente/inativo) → 403 só com { error }, sem consultar', async (id) => {
    entrar(id);
    const r = await chamar(SALES);
    expect(r.status).toBe(403);
    expect(Object.keys((await denialBody(r)).json)).toEqual(['error']);
    expect(aggregateCalls).toBe(0);
  });
  it.each(['outro', 'sem', 'dir'] as PersonaId[])('%s (sem acesso à unidade de vendas) → 403, sem indicadores', async (id) => {
    entrar(id);
    const r = await chamar(SALES, '?periodo=30d');
    expect(r.status).toBe(403);
    const { text, json } = await denialBody(r);
    expect(Object.keys(json)).toEqual(['error']);
    expect(text).not.toMatch(/wins|proposalsOpenNow|commercial/);
    expect(aggregateCalls).toBe(0);
  });
  it.each(['pres', 'vice', 'ger', 'ass'] as PersonaId[])('%s recebe os mesmos indicadores comerciais, sem valores nem campos de Cards', async (id) => {
    entrar(id);
    const r = await chamar(SALES.toLowerCase(), '?periodo=tudo');
    expect(r.status).toBe(200);
    const body = await r.json();
    // Período "tudo" não tem início: a série semanal é omitida (null).
    expect(body.commercial).toEqual({ wins: 1, reopened: 1, cancelled: 1, lost: 1, proposalsCompleted: 1, proposalsOpenNow: 3, wonSeries: null });
    expect(aggregateCalls).toBe(1);
    const keys = [...keysOf(body)];
    expect(keys.filter((k) => /value|valor|price|preco|fields?$|description|contact|email|amount|revenue|faturamento/i.test(k))).toEqual([]);
    expect(Object.keys(body.commercial).sort()).toEqual(['cancelled', 'lost', 'proposalsCompleted', 'proposalsOpenNow', 'reopened', 'wins', 'wonSeries']);
    const { wonSeries, ...counts } = body.commercial;
    expect(wonSeries).toBeNull();
    expect(Object.values(counts).every((v) => typeof v === 'number')).toBe(true);
  });
  it('o escopo de membros do painel não muda: assessor vê só a própria linha', async () => {
    entrar('ass');
    const body = await (await chamar(SALES)).json();
    expect(body.members.map((m: { user: { id: string } }) => m.user.id)).toEqual(['ass']);
    expect(body.commercial.wins).toBe(1);
    // Período padrão (30 dias): a série semanal só traz datas e contagens, e soma o mesmo `wins`.
    const weeks = body.commercial.wonSeries as { weekStart: string; count: number }[];
    expect(weeks.reduce((s, w) => s + w.count, 0)).toBe(1);
    expect(weeks.every((w) => Object.keys(w).sort().join() === 'count,weekStart')).toBe(true);
  });
  it('período inválido → 400 antes de qualquer indicador', async () => {
    entrar('pres');
    expect((await chamar(SALES, '?periodo=1y')).status).toBe(400);
    expect(aggregateCalls).toBe(0);
  });
  it('hierarquia indisponível → 503 para quem depende dela (falha fechada), sem indicadores', async () => {
    world.orgDown = true;
    for (const id of ['ger', 'ass', 'outro'] as PersonaId[]) {
      entrar(id);
      expect((await chamar(SALES)).status).toBe(503);
    }
    expect(aggregateCalls).toBe(0);
  });
});

describe('painel comercial: outra unidade', () => {
  it.each(['pres', 'vice', 'outro'] as PersonaId[])('%s lê o painel de outra unidade sem a chave commercial e sem consultar os indicadores', async (id) => {
    entrar(id);
    const r = await chamar(OTHER);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect('commercial' in body).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/proposalsOpenNow|wins/);
    expect(aggregateCalls).toBe(0);
  });
  it('quem é da unidade de vendas não lê o painel de outra unidade', async () => {
    entrar('ass');
    expect((await chamar(OTHER)).status).toBe(403);
    expect(aggregateCalls).toBe(0);
  });
});

