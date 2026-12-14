/**
 * Acesso a `GET /api/paineis/{geral,negocios,projetos}` (Etapa 12, tarefas 1.5 e 1.6; Req. 1.1 a 1.8, 5.8).
 *
 * A hierarquia é REAL (banco organizacional em memória, personas de `support/commercial-personas.ts`, mais uma
 * pessoa de Mídias); as consultas de dados vêm de um repositório falso e de handlers de `project.*`. Assim o teste
 * prova o escopo decidido pelo servidor com `lib/permissions.ts`.
 *
 * Feature: paineis-analise, Property 3: Sem dados de Negócios para quem não pode ver.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createCommercialOrg, type PersonaId } from './support/commercial-personas';
import { denialBody } from './support/commercial-mocks';
import type { HomeRepository, HomePhaseRow } from '@/lib/home/repository';
import type { CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';

type Who = PersonaId | 'midias';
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
  { id: 'n-rp', name: 'Proposta', stageType: 'RP', isFinal: false, unit: 'NEGOCIOS' },
  { id: 'g-outra', name: 'Em andamento', stageType: 'NAO_CLASSIFICADA', isFinal: false, unit: 'GENTE' },
];
const CARDS = [
  { id: 'c-rp', title: 'Card RP', phaseId: 'n-rp' },
  { id: 'c-gente', title: 'Card Gente', phaseId: 'g-outra' },
];
const MEETINGS = [
  { id: 'm1', cardId: 'c-rp', cardTitle: 'Card RP', type: 'RP', scheduledAt: new Date(NOW + DAY), heldAt: null, hiddenAt: null, unit: 'NEGOCIOS' },
  { id: 'm2', cardId: 'c-gente', cardTitle: 'Card Gente', type: 'RD', scheduledAt: new Date(NOW + 2 * DAY), heldAt: null, hiddenAt: null, unit: 'GENTE' },
];
const ROWS: CommercialAggregateRows = {
  closings: [{ cardId: 'c-ganho', occurredAt: new Date(NOW - DAY) }],
  losses: [],
  proposals: [],
  reversals: [],
  proposalsOpenNow: 1,
};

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
    pendencies: opts.pendency ? [{ stageId: `${id}-s1`, startedAt: new Date(NOW - 3 * DAY), endedAt: null, reason: 'x' }] : [],
  };
}

const calls = { aggregates: 0, phases: 0, cards: 0, meetings: 0 };
const inUnits = (unit: string, units: readonly string[] | null) => units === null || units.includes(unit);
function fakeRepo(): HomeRepository {
  return {
    async phases(units) {
      calls.phases++;
      return PHASES.filter((p) => inUnits(p.unit, units)).map(({ unit: _u, ...p }) => p);
    },
    async countCards() {
      return 0;
    },
    async cards(ids) {
      calls.cards++;
      return CARDS.filter((c) => ids.includes(c.phaseId));
    },
    async meetings(units) {
      calls.meetings++;
      return MEETINGS.filter((m) => inUnits(m.unit, units)).map(({ unit: _u, ...m }) => m);
    },
    async overdueTasks(userId) {
      return [{ id: `t-${userId}`, title: `Tarefa de ${userId}`, dueDate: '2026-01-01' }];
    },
    async pendingLeads() {
      return 4;
    },
    async pendingRequests() {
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
  world.fake.state.units.push({ id: 'unit-midias', code: 'MIDIAS', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' });
  world.fake.addUser({ id: 'midias', departmentId: 'unit-midias', departmentRole: 'ASSESSOR' });
  world.session = null;
  world.orgDown = false;
  world.own = {
    'project.findMany': () => [project('p-neg', 'NEGOCIOS', { late: true }), project('p-gente', 'GENTE', { pendency: true, team: ['outro'] })],
    'project.count': () => 3,
    'project.groupBy': () => [
      { status: 'CONCLUIDO', _count: { _all: 3 } },
      { status: 'CANCELADO', _count: { _all: 1 } },
    ],
    'project.aggregate': () => ({ _sum: { completedValue: { toFixed: () => '1500.00' } }, _count: { _all: 3 } }),
  };
  world.repo = fakeRepo();
  calls.aggregates = 0;
  calls.phases = 0;
  calls.cards = 0;
  calls.meetings = 0;
});

const entrar = (id: Who | null) => {
  world.session = id;
};
const ROUTES = {
  geral: () => import('@/app/api/paineis/geral/route'),
  negocios: () => import('@/app/api/paineis/negocios/route'),
  projetos: () => import('@/app/api/paineis/projetos/route'),
};
const chamar = async (view: keyof typeof ROUTES, query = '') => {
  const mod = await ROUTES[view]();
  return mod.GET(new Request(`http://x/api/paineis/${view}${query}`), { params: {} });
};

const COMMERCIAL_KEYS = ['commercial', 'propostasAbertas', 'propostasConcluidas', 'ganhos', 'perdas'];
const COMMERCIAL_TEXT = ['PROPOSTA_PENDENTE', 'REUNIAO_PROXIMA', 'Card RP', 'Card RD', 'Card Gente'];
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
function indicatorKeys(body: any): string[] {
  return (body.indicators ?? []).map((i: any) => i.key);
}
/** Nenhum dado comercial em nenhum campo (chaves, indicadores, itens de atenção e textos de Card). */
function expectNoCommercial(body: unknown) {
  const keys = keysOf(body);
  for (const k of COMMERCIAL_KEYS) expect(keys.has(k)).toBe(false);
  const text = JSON.stringify(body);
  for (const t of COMMERCIAL_TEXT) expect(text).not.toContain(t);
}

const WITH_NEGOCIOS: Who[] = ['pres', 'vice', 'ger', 'ass'];
const WITHOUT_NEGOCIOS: Who[] = ['dir', 'outro', 'midias', 'sem'];

describe('sessão e status (as três rotas)', () => {
  it.each(['geral', 'negocios', 'projetos'] as const)('%s: sem sessão → 401', async (view) => {
    expect((await chamar(view)).status).toBe(401);
  });
  it.each(['pend', 'inat'] as const)('%s → 403 só com { error } nas três rotas', async (id) => {
    entrar(id);
    for (const view of ['geral', 'negocios', 'projetos'] as const) {
      const r = await chamar(view);
      expect(r.status).toBe(403);
      expect(Object.keys((await denialBody(r)).json)).toEqual(['error']);
    }
    expect(calls.aggregates).toBe(0);
  });
});

describe('GET /api/paineis/geral', () => {
  it.each(WITH_NEGOCIOS)('%s recebe o resumo comercial e os itens de Negócios', async (id) => {
    entrar(id);
    const r = await chamar('geral');
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await r.json();
    expect(body.commercial.href).toBe('/paineis/negocios');
    expect(body.commercial.indicators.map((i: any) => i.key)).toEqual(['propostasAbertas', 'propostasConcluidas', 'ganhos', 'perdas']);
    expect(body.commercial.indicators.find((i: any) => i.key === 'ganhos')).toMatchObject({ value: 1, scope: 'PERIODO' });
    expect(body.commercial.note).toMatch(/faturamento/);
    const kinds = body.attention.items.map((i: any) => i.kind);
    expect(kinds).toContain('PROPOSTA_PENDENTE');
    expect(kinds).toContain('REUNIAO_PROXIMA');
  });

  it.each(WITHOUT_NEGOCIOS)('%s: a chave comercial é ausente e nada de Negócios aparece; sem consultar dados comerciais', async (id) => {
    entrar(id);
    const r = await chamar('geral');
    expect(r.status).toBe(200);
    const body = await r.json();
    expect('commercial' in body).toBe(false);
    expectNoCommercial(body);
    expect(calls.aggregates).toBe(0);
    expect(calls.cards).toBe(0);
    expect(calls.meetings).toBe(0);
    // projetos e tarefas próprias continuam
    expect(indicatorKeys(body)).toEqual(['projetosAtivos', 'projetosAtrasados', 'projetosEntregues', 'vencimentosProximos']);
    expect(body.attention.items.map((i: any) => i.kind)).toContain('TAREFA_ATRASADA');
  });

  it('indicadores agregados valem para todos e trazem o escopo (ATUAL ou PERIODO)', async () => {
    entrar('midias');
    const body = await (await chamar('geral')).json();
    const by = Object.fromEntries(body.indicators.map((i: any) => [i.key, i]));
    expect(by.projetosAtivos).toMatchObject({ value: 2, scope: 'ATUAL' });
    expect(by.projetosAtrasados).toMatchObject({ value: 1, scope: 'ATUAL' });
    expect(by.projetosEntregues).toMatchObject({ value: 3, scope: 'PERIODO' });
    expect(by.projetosEntregues.previous).toBeUndefined();
    expect(body.deadlines.groups.map((g: any) => g.key)).toEqual(['atrasado', 'hoje', '7d', '30d', 'depois']);
    expect(body.deadlines.groups.reduce((a: number, g: any) => a + g.count, 0)).toBe(2);
  });

  it('comparar=1 devolve o período anterior em cada indicador do período', async () => {
    entrar('pres');
    const body = await (await chamar('geral', '?periodo=7d&comparar=1')).json();
    expect(body.period.previous).toMatchObject({ days: 7 });
    expect(body.period.previous.to < body.period.from).toBe(true);
    expect(body.indicators.find((i: any) => i.key === 'projetosEntregues').previous).toBe(3);
    expect(body.commercial.indicators.find((i: any) => i.key === 'ganhos').previous).toBe(0);
  });

  it('atenção: só os projetos com detalhe aparecem (membro de Mídias não vê projeto algum)', async () => {
    entrar('midias');
    const items = (await (await chamar('geral')).json()).attention.items;
    expect(items.map((i: any) => i.kind)).toEqual(['TAREFA_ATRASADA']);
    entrar('outro');
    const outro = (await (await chamar('geral')).json()).attention.items;
    expect(outro.map((i: any) => [i.kind, i.href])).toContainEqual(['PENDENCIA_CLIENTE', '/projetos/p-gente']);
    expect(outro.map((i: any) => i.href)).not.toContain('/projetos/p-neg');
  });
});

describe('GET /api/paineis/negocios', () => {
  it.each(WITH_NEGOCIOS)('%s → 200 com as métricas oficiais rotuladas por escopo', async (id) => {
    entrar(id);
    const r = await chamar('negocios');
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await r.json();
    const by = Object.fromEntries(body.indicators.map((i: any) => [i.key, i]));
    expect(by.propostasAbertas).toMatchObject({ value: 1, scope: 'ATUAL' });
    expect(by.ganhos).toMatchObject({ value: 1, scope: 'PERIODO' });
    expect(by.ganhos.note).toMatch(/Não é faturamento/);
    expect(body.filters).toEqual({ agrupar: 'semana' });
    expect(body.appliedFilters).toEqual([]);
  });

  it.each(WITHOUT_NEGOCIOS)('%s → 403 só com { error }, sem consultar dados comerciais', async (id) => {
    entrar(id);
    const r = await chamar('negocios');
    expect(r.status).toBe(403);
    expect(Object.keys((await denialBody(r)).json)).toEqual(['error']);
    expect(calls.aggregates).toBe(0);
  });

  it('quem não tem acesso recebe 403 mesmo com parâmetros inválidos (nada é revelado)', async () => {
    entrar('midias');
    expect((await chamar('negocios', '?agrupar=dia')).status).toBe(403);
  });

  it('Presidência não depende da hierarquia para ver Negócios', async () => {
    world.orgDown = true;
    entrar('pres');
    expect((await chamar('negocios')).status).toBe(200);
  });
});

describe('GET /api/paineis/projetos', () => {
  it.each(['pres', 'vice', 'dir', 'ger', 'ass', 'outro', 'midias', 'sem'] as Who[])('%s → 200 com indicadores agregados e sem dado de Negócios', async (id) => {
    entrar(id);
    const r = await chamar('projetos');
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(indicatorKeys(body)).toEqual(['projetosAtivos', 'projetosAtrasados', 'projetosEntregues', 'vencimentosProximos']);
    expect(body.statusCounts).toMatchObject({ scope: 'ATUAL', atrasado: 1, em_andamento: 1, concluido: 3, cancelado: 1 });
    expectNoCommercial(body);
  });

  it.each(['pres', 'vice', 'dir'] as Who[])('%s vê o detalhe de todos os projetos', async (id) => {
    entrar(id);
    const { detail } = await (await chamar('projetos')).json();
    expect(detail).toMatchObject({ scope: 'ATUAL', lateStages: 1, openClientPendencies: 1 });
    expect(detail.completedValue).toMatchObject({ total: '1500.00', projects: 3, scope: 'PERIODO' });
  });

  it('ger (gerente de Negócios) vê só o detalhe do projeto da sua unidade', async () => {
    entrar('ger');
    const { detail } = await (await chamar('projetos')).json();
    expect(detail).toMatchObject({ lateStages: 1, openClientPendencies: 0 });
  });

  it('outro (na equipe do projeto de Gente) vê só o detalhe desse projeto', async () => {
    entrar('outro');
    const { detail } = await (await chamar('projetos')).json();
    expect(detail).toMatchObject({ lateStages: 0, openClientPendencies: 1 });
  });

  it.each(['ass', 'midias', 'sem'] as Who[])('%s sem vínculo com os projetos: detail é null (chave presente, sem valores)', async (id) => {
    entrar(id);
    const body = await (await chamar('projetos')).json();
    expect(body.detail).toBeNull();
    expect(JSON.stringify(body)).not.toContain('1500');
    expect(JSON.stringify(body)).not.toContain('Projeto p-');
  });

  it('filtros da visão são validados e devolvidos (ainda sem alterar os números)', async () => {
    entrar('pres');
    const body = await (await chamar('projetos', '?setor=GENTE&situacao=atrasado&prazo=7d')).json();
    expect(body.filters).toEqual({ setor: 'GENTE', situacao: 'atrasado', prazo: '7d' });
    expect(body.appliedFilters).toEqual([]);
  });
});

describe('parâmetros inválidos → 400 com mensagem em português', () => {
  it.each([
    ['geral', '?periodo=1y', 'pres'],
    ['geral', '?periodo=custom&de=2026-03-10&ate=2026-03-09', 'midias'],
    ['geral', '?comparar=sim', 'midias'],
    ['negocios', '?agrupar=dia', 'ass'],
    ['negocios', '?serie=vendas', 'ger'],
    ['negocios', '?periodo=custom&de=2024-01-01&ate=2026-01-01', 'pres'],
    ['projetos', '?situacao=pausado', 'outro'],
    ['projetos', '?prazo=amanha', 'pres'],
    ['projetos', '?setor=a;b', 'sem'],
  ] as const)('%s %s (%s) → 400', async (view, query, id) => {
    entrar(id);
    const r = await chamar(view, query);
    expect(r.status).toBe(400);
    expect(String((await r.json()).error).length).toBeGreaterThan(5);
  });
});

describe('hierarquia indisponível (falha fechada)', () => {
  it.each(['geral', 'projetos'] as const)('%s → 503 para quem depende da hierarquia, inclusive Presidência', async (view) => {
    world.orgDown = true;
    for (const id of ['pres', 'ger', 'ass', 'outro'] as Who[]) {
      entrar(id);
      expect((await chamar(view)).status).toBe(503);
    }
  });
  it('negocios → 503 para quem depende da hierarquia', async () => {
    world.orgDown = true;
    entrar('ass');
    expect((await chamar('negocios')).status).toBe(503);
    expect(calls.aggregates).toBe(0);
  });
});

// Feature: paineis-analise, Property 3: Sem dados de Negócios para quem não pode ver
describe('Property 3: Sem dados de Negócios para quem não pode ver', () => {
  /** **Validates: Requirements 1.5, 1.8** */
  it('para qualquer pessoa sem acesso e qualquer recorte válido, Geral e Projetos não têm campos comerciais e Negócios é 403', async () => {
    const arbQuery = fc
      .record({
        periodo: fc.constantFrom('7d', '30d', '90d'),
        comparar: fc.constantFrom('', '&comparar=1'),
        extra: fc.constantFrom('', '&setor=GENTE', '&situacao=atrasado', '&prazo=hoje', '&resp=outro', '&agrupar=mes&serie=ganhos'),
      })
      .map(({ periodo, comparar, extra }) => `?periodo=${periodo}${comparar}${extra}`);
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...WITHOUT_NEGOCIOS), arbQuery, async (id, query) => {
        entrar(id);
        calls.aggregates = 0;
        // `agrupar`/`serie` só valem em Negócios: nas outras visões são ignorados e não geram erro.
        for (const view of ['geral', 'projetos'] as const) {
          const r = await chamar(view, query);
          const body = await r.json();
          if (r.status === 200) expectNoCommercial(body);
          else expect([400]).toContain(r.status);
        }
        const denied = await chamar('negocios', query);
        expect(denied.status).toBe(403);
        expect(Object.keys((await denied.json()))).toEqual(['error']);
        expect(calls.aggregates).toBe(0);
      }),
      { numRuns: 100 },
    );
  });
});
