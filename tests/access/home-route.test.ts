/**
 * Acesso a `GET /api/home` (tarefa 1.7; Req. 1.4, 1.5, 2.5).
 *
 * A hierarquia é REAL (banco organizacional em memória, personas de `support/commercial-personas.ts`); as consultas
 * de dados vêm de um repositório falso que aplica os filtros recebidos do serviço (unidades, visibilidade das
 * solicitações), e os projetos abertos vêm de `project.findMany` simulado. Assim o teste prova o escopo decidido
 * pelo serviço com `lib/permissions.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, type PersonaId } from './support/commercial-personas';
import { denialBody } from './support/commercial-mocks';
import type { HomeRepository, HomePhaseRow } from '@/lib/home/repository';
import type { RequestVisibility } from '@/lib/request-visibility';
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
vi.mock('@/lib/home/repository', () => ({ prismaHomeRepository: () => world.repo }));

const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

const PHASES: (HomePhaseRow & { unit: string })[] = [
  { id: 'n-rd', name: 'Diagnóstico', stageType: 'RD', isFinal: false, unit: 'NEGOCIOS' },
  { id: 'n-rp', name: 'Proposta', stageType: 'RP', isFinal: false, unit: 'NEGOCIOS' },
  { id: 'n-ganho', name: 'Fechado/Ganho', stageType: 'GANHO', isFinal: true, unit: 'NEGOCIOS' },
  { id: 'n-perdido', name: 'Perdido', stageType: 'PERDIDO', isFinal: true, unit: 'NEGOCIOS' },
  { id: 'g-outra', name: 'Em andamento', stageType: 'NAO_CLASSIFICADA', isFinal: false, unit: 'GENTE' },
  { id: 'g-ganho-legado', name: 'Negócio fechado', stageType: 'NAO_CLASSIFICADA', isFinal: false, unit: 'GENTE' },
];
const CARDS = [
  { id: 'c-rd', title: 'Card RD', phaseId: 'n-rd', cancelledAt: null },
  { id: 'c-rp', title: 'Card RP', phaseId: 'n-rp', cancelledAt: null },
  { id: 'c-ganho', title: 'Card ganho', phaseId: 'n-ganho', cancelledAt: null },
  { id: 'c-perdido', title: 'Card perdido', phaseId: 'n-perdido', cancelledAt: null },
  { id: 'c-gente', title: 'Card Gente', phaseId: 'g-outra', cancelledAt: null },
  { id: 'c-gente-cancelado', title: 'Cancelado', phaseId: 'g-outra', cancelledAt: new Date() },
  { id: 'c-gente-legado', title: 'Legado ganho', phaseId: 'g-ganho-legado', cancelledAt: null },
];
const MEETINGS = [
  { id: 'm1', cardId: 'c-rd', cardTitle: 'Card RD', type: 'RD', scheduledAt: new Date(NOW + DAY), heldAt: null, hiddenAt: null, unit: 'NEGOCIOS' },
  { id: 'm2', cardId: 'c-gente', cardTitle: 'Card Gente', type: 'RP', scheduledAt: new Date(NOW + 2 * DAY), heldAt: null, hiddenAt: null, unit: 'GENTE' },
];
const ROWS: CommercialAggregateRows = {
  closings: [{ cardId: 'c-ganho', occurredAt: new Date(NOW - DAY) }],
  losses: [],
  proposals: [],
  reversals: [],
  proposalsOpenNow: 1,
};

/** Projeto aberto com uma etapa numa unidade; `late` põe o prazo no passado, `pendency` abre pendência do cliente. */
function project(id: string, unit: string, opts: { late?: boolean; pendency?: boolean; team?: string[] } = {}) {
  const due = new Date(NOW + (opts.late ? -10 : 30) * DAY);
  return {
    id,
    status: 'EM_ANDAMENTO',
    generalDueDateCurrent: new Date(NOW + 60 * DAY),
    card: { title: `Projeto ${id}` },
    stages: [
      {
        id: `${id}-s1`,
        order: 1,
        status: 'INICIADA',
        dueDateCurrent: due,
        unit: { code: unit, name: unit },
        team: (opts.team ?? []).map((userId) => ({ userId })),
      },
    ],
    pendencies: opts.pendency ? [{ stageId: `${id}-s1`, startedAt: new Date(NOW - 3 * DAY), endedAt: null }] : [],
  };
}

const calls = { aggregates: 0, leads: 0, visibility: [] as (RequestVisibility | null)[], units: [] as (readonly string[] | null)[] };

function inUnits(unit: string, units: readonly string[] | null) {
  return units === null || units.includes(unit);
}

function fakeRepo(): HomeRepository {
  return {
    async phases(units) {
      calls.units.push(units);
      return PHASES.filter((p) => inUnits(p.unit, units)).map(({ unit: _u, ...p }) => p);
    },
    async countCards(ids) {
      return CARDS.filter((c) => ids.includes(c.phaseId) && c.cancelledAt === null).length;
    },
    async cards(ids, take) {
      return CARDS.filter((c) => ids.includes(c.phaseId) && c.cancelledAt === null)
        .slice(0, take)
        .map(({ cancelledAt: _c, ...c }) => c);
    },
    async meetings(units) {
      return MEETINGS.filter((m) => inUnits(m.unit, units)).map(({ unit: _u, ...m }) => m);
    },
    async overdueTasks(userId) {
      return [{ id: `t-${userId}`, title: `Tarefa de ${userId}`, dueDate: '2026-01-01' }];
    },
    async pendingLeads() {
      calls.leads++;
      return 4;
    },
    async pendingRequests(visibility) {
      calls.visibility.push(visibility);
      return 2;
    },
    async commercialAggregates() {
      calls.aggregates++;
      return ROWS;
    },
  };
}

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.own = {
    'project.findMany': () => [project('p-neg', 'NEGOCIOS', { late: true }), project('p-gente', 'GENTE', { pendency: true, team: ['outro'] })],
  };
  world.repo = fakeRepo();
  calls.aggregates = 0;
  calls.leads = 0;
  calls.visibility = [];
  calls.units = [];
});

const entrar = (id: string | null) => {
  world.session = id;
};
const chamar = async (query = '') => (await import('@/app/api/home/route')).GET(new Request(`http://x/api/home${query}`), { params: {} });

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

describe('GET /api/home: sessão e status', () => {
  it('sem sessão → 401', async () => {
    expect((await chamar()).status).toBe(401);
    expect(calls.units).toEqual([]);
  });
  it.each(['pend', 'inat'] as PersonaId[])('%s → 403 só com { error }, sem consultar', async (id) => {
    entrar(id);
    const r = await chamar();
    expect(r.status).toBe(403);
    expect(Object.keys((await denialBody(r)).json)).toEqual(['error']);
    expect(calls.units).toEqual([]);
  });
  it('período inválido → 400', async () => {
    entrar('pres');
    expect((await chamar('?periodo=1y')).status).toBe(400);
  });
});

describe('GET /api/home: escopo por perfil', () => {
  it.each(['pres', 'vice'] as PersonaId[])('%s vê todas as unidades, o comercial, os leads e todos os projetos', async (id) => {
    entrar(id);
    const r = await chamar('?periodo=30d');
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await r.json();
    expect(calls.units).toEqual([null]);
    // abertos: n-rd, n-rp, g-outra (sem o cancelado); fora: GANHO, PERDIDO e "Negócio fechado" (legado por nome)
    expect(body.activeCards).toBe(3);
    expect(body.commercial).toEqual({ proposalsOpen: 1, proposalsConcluded: 0, won: 1, lost: 0 });
    expect(body.pendingLeads).toBe(4);
    expect(calls.visibility).toEqual([null]);
    expect(body.pendingProposals.map((p: any) => p.href)).toEqual(['/pipe?openCard=c-rp']);
    expect(body.upcomingMeetings.map((m: any) => m.cardId)).toEqual(['c-rd', 'c-gente']);
    expect(body.overdueTasks).toEqual([{ id: `t-${id}`, title: `Tarefa de ${id}`, dueDate: '2026-01-01', href: '/tasks' }]);
    expect(body.projectsNeedingAttention).toEqual([
      { projectId: 'p-neg', name: 'Projeto p-neg', reason: 'ETAPA_ATRASADA', href: '/projetos/p-neg' },
      { projectId: 'p-gente', name: 'Projeto p-gente', reason: 'PENDENCIA_CLIENTE', href: '/projetos/p-gente' },
    ]);
    const keys = [...keysOf(body)];
    expect(keys.filter((k) => /value|valor|price|preco|fields?$|description|contact|email|amount|revenue/i.test(k))).toEqual([]);
  });

  it('ass (Negócios) vê só Negócios, o comercial e os leads; sem detalhe de projeto a seção some', async () => {
    entrar('ass');
    const body = await (await chamar()).json();
    expect(calls.units).toEqual([['NEGOCIOS']]);
    expect(body.activeCards).toBe(2);
    expect(body.commercial).not.toBeNull();
    expect(body.pendingLeads).toBe(4);
    expect(calls.visibility).toEqual([{ userId: 'ass', departmentCode: 'NEGOCIOS', managedDepartments: [] }]);
    expect(body.upcomingMeetings.map((m: any) => m.cardId)).toEqual(['c-rd']);
    expect(body.projectsNeedingAttention).toBeNull();
    expect(body.projectsUnavailable).toBe(false);
  });

  it('ger (gerente de Negócios) vê o projeto da sua unidade', async () => {
    entrar('ger');
    const body = await (await chamar()).json();
    expect(body.projectsNeedingAttention.map((p: any) => p.projectId)).toEqual(['p-neg']);
    expect(calls.visibility).toEqual([{ userId: 'ger', departmentCode: 'NEGOCIOS', managedDepartments: ['NEGOCIOS'] }]);
  });

  it('outro (Gente) não recebe comercial nem leads e só vê Cards de Gente; vê o projeto em que está na equipe', async () => {
    entrar('outro');
    const body = await (await chamar()).json();
    expect(calls.units).toEqual([['GENTE']]);
    expect(body.activeCards).toBe(1);
    expect(body.commercial).toBeNull();
    expect(body.pendingLeads).toBeNull();
    expect(calls.aggregates).toBe(0);
    expect(calls.leads).toBe(0);
    expect(body.pendingProposals).toEqual([]);
    expect(body.upcomingMeetings.map((m: any) => m.cardId)).toEqual(['c-gente']);
    expect(body.projectsNeedingAttention.map((p: any) => p.projectId)).toEqual(['p-gente']);
  });

  it('dir (Diretoria de Projetos, lotada em Gente) vê todos os projetos, mas não o comercial', async () => {
    entrar('dir');
    const body = await (await chamar()).json();
    expect(body.commercial).toBeNull();
    expect(body.projectsNeedingAttention.map((p: any) => p.projectId)).toEqual(['p-neg', 'p-gente']);
  });

  it('sem (sem unidade) não vê Cards, comercial, leads nem projetos', async () => {
    entrar('sem');
    const body = await (await chamar()).json();
    expect(calls.units).toEqual([[]]);
    expect(body.activeCards).toBe(0);
    expect(body.commercial).toBeNull();
    expect(body.pendingLeads).toBeNull();
    expect(body.upcomingMeetings).toEqual([]);
    expect(body.projectsNeedingAttention).toBeNull();
  });
});

describe('GET /api/home: hierarquia indisponível', () => {
  it('Presidência: só a seção de projetos fica indisponível; o resto da Home responde', async () => {
    world.orgDown = true;
    entrar('pres');
    const r = await chamar();
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.projectsUnavailable).toBe(true);
    expect(body.projectsNeedingAttention).toBeNull();
    expect(body.activeCards).toBe(3);
  });
  it.each(['ger', 'ass', 'outro'] as PersonaId[])('%s → 503 (falha fechada), sem consultar dados', async (id) => {
    world.orgDown = true;
    entrar(id);
    expect((await chamar()).status).toBe(503);
    expect(calls.units).toEqual([]);
    expect(calls.aggregates).toBe(0);
  });
});
