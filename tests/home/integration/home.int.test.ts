/**
 * Tarefa 1.8: `GET /api/home` com dados reais (Postgres, banco `*_test`). Pulado sem `RUN_DB_TESTS=1` +
 * `TEST_DATABASE_URL`; rode só com `npm run test:int`.
 *
 * Confere: (1) os números comerciais da Home são os do painel de Negócios (mesma rota real, mesmo período);
 * (2) Cards ativos excluem Etapa final, ganho, perdido e Card cancelado; (3) Etapa NAO_CLASSIFICADA usa a regra
 * por nome; (4) o escopo por perfil (unidades visíveis, comercial e leads).
 *
 * Isolamento: o banco é compartilhado, então as contagens são DIFERENÇAS entre a leitura antes e depois do cenário
 * (os arquivos de integração rodam em série). Os Cards ficam em MIDIAS (funil classificado) e GENTE (funil legado).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  RUN_INTEGRATION,
  assertTestDatabase,
  callRoute,
  cleanupCommercial,
  createFixtures,
  openCommercialDb,
  uniquePrefix,
  type Fixtures,
  type UserFixture,
} from '../../commercial/integration/support';
import type { HomeDTO } from '@/lib/home/types';

vi.mock('server-only', () => ({}));
vi.mock('@/auth', async () => (await import('../../commercial/integration/support')).authModuleMock());

const MINUTE = 60_000;

describe.skipIf(!RUN_INTEGRATION)('Home: GET /api/home (Postgres)', () => {
  const prefix = uniquePrefix('home');
  let db: PrismaClient;
  let fx: Fixtures;
  let homeRoute: typeof import('@/app/api/home/route');
  let unitRoute: typeof import('@/app/api/dashboards/units/[code]/route');
  let pres: UserFixture;
  let assMidias: UserFixture;
  let assGente: UserFixture;
  let assNegocios: UserFixture;
  const before: Record<string, HomeDTO> = {};
  const after: Record<string, HomeDTO> = {};
  const id: Record<string, string> = {};

  const home = async (user: UserFixture, periodo = '30d'): Promise<HomeDTO> => {
    const r = await callRoute(user.id, homeRoute.GET, { path: `/api/home?periodo=${periodo}` });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    return r.body as HomeDTO;
  };

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    assertTestDatabase(process.env.DATABASE_URL, 'Home (integração)');
    fx = createFixtures(db, prefix);
    await db.task.deleteMany({ where: { id: { startsWith: prefix } } });
    await cleanupCommercial(db, prefix);
    homeRoute = await import('@/app/api/home/route');
    unitRoute = await import('@/app/api/dashboards/units/[code]/route');

    pres = await fx.user('PRESIDENTE', { name: 'Presidente Home' });
    assMidias = await fx.user('ASSESSOR', { unitCode: 'MIDIAS', name: 'Assessor Mídias' });
    assGente = await fx.user('ASSESSOR', { unitCode: 'GENTE', name: 'Assessor Gente' });
    assNegocios = await fx.user('ASSESSOR', { unitCode: 'NEGOCIOS', name: 'Assessor Negócios' });
    for (const [k, u] of Object.entries({ pres, assMidias, assGente, assNegocios })) before[k] = await home(u);

    // Funil classificado em MIDIAS: abertos = REUNIAO_MARCADA, RD, RP (o cancelado não conta); GANHO e PERDIDO são finais.
    const f = await fx.funnel({ unitCode: 'MIDIAS' });
    for (const stage of ['REUNIAO_MARCADA', 'RD', 'RP', 'RP', 'GANHO', 'PERDIDO'] as const) {
      const c = await fx.card(f, stage, { title: `[midias] ${stage}` });
      id[`m-${stage}`] = c.id;
    }
    const cancelled = await fx.card(f, 'RP', { title: '[midias] RP cancelado' });
    await db.card.update({ where: { id: cancelled.id }, data: { cancelledAt: new Date() } });
    id['m-RP-cancelado'] = cancelled.id;
    // Reunião RD logo à frente (vira a primeira da lista) e uma realizada (fica fora).
    await fx.meeting(id['m-RD'], 'RD', pres, { scheduledAt: new Date(Date.now() + MINUTE) });
    await fx.meeting(id['m-RP'], 'RP', pres, { scheduledAt: new Date(Date.now() + 2 * MINUTE), heldAt: new Date() });

    // Funil legado em GENTE (todas NAO_CLASSIFICADA): "Fechado" e "Perdido" saem pelo nome, mesmo sem isFinal.
    const gente = await db.unit.findUniqueOrThrow({ where: { code: 'GENTE' }, select: { id: true } });
    const pipeId = `${prefix}pipe-legado`;
    await db.pipe.create({ data: { id: pipeId, name: 'Funil legado', unitId: gente.id } });
    const legacy = [
      { key: 'contato', name: 'Contato inicial', isFinal: false },
      { key: 'proposta', name: 'Proposta enviada', isFinal: false },
      { key: 'fechado', name: 'Negócio fechado', isFinal: false },
      { key: 'perdido', name: 'Perdido', isFinal: false },
      { key: 'arquivo', name: 'Arquivo', isFinal: true },
    ];
    for (const [order, p] of legacy.entries()) {
      const phaseId = `${prefix}phase-${p.key}`;
      await db.phase.create({ data: { id: phaseId, name: p.name, order, pipeId, isFinal: p.isFinal } });
      const cardId = `${prefix}card-${p.key}`;
      await db.card.create({ data: { id: cardId, title: `[gente] ${p.name}`, phaseId } });
      id[`g-${p.key}`] = cardId;
    }
    await db.card.create({
      data: { id: `${prefix}card-contato-cancelado`, title: '[gente] cancelado', phaseId: `${prefix}phase-contato`, cancelledAt: new Date() },
    });

    // Tarefa atrasada do assessor de Gente.
    await db.task.create({
      data: { id: `${prefix}task-atrasada`, title: 'Tarefa atrasada Home', status: 'TODO', dueDate: new Date('2020-01-01T00:00:00.000Z'), assigneeId: assGente.id },
    });

    for (const [k, u] of Object.entries({ pres, assMidias, assGente, assNegocios })) after[k] = await home(u);
  }, 600_000);

  afterAll(async () => {
    if (!db) return;
    await db.task.deleteMany({ where: { id: { startsWith: prefix } } });
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  it('indicadores comerciais da Home são os do painel de Negócios, no mesmo período (R1.1)', async () => {
    for (const periodo of ['7d', '30d', '90d', 'tudo']) {
      for (const user of [pres, assNegocios]) {
        const h = await home(user, periodo);
        const panel = await callRoute(user.id, unitRoute.GET, { path: `/api/dashboards/units/NEGOCIOS?periodo=${periodo}`, params: { code: 'NEGOCIOS' } });
        expect(panel.status).toBe(200);
        const c = panel.body.commercial;
        expect(h.commercial, `${user.name} ${periodo}`).toEqual({ proposalsOpen: c.proposalsOpenNow, proposalsConcluded: c.proposalsCompleted, won: c.wins, lost: c.lost });
        // `to` é o "agora" de cada requisição (difere em milissegundos); o início do período é o mesmo.
        expect({ key: h.period.key, from: h.period.from }).toEqual({ key: panel.body.period.key, from: panel.body.period.from });
      }
    }
  });

  it('Cards ativos excluem Etapa final, ganho, perdido e cancelado; NAO_CLASSIFICADA segue o nome (R1.2, R1.3)', () => {
    // MIDIAS: REUNIAO_MARCADA, RD, 2× RP = 4. GENTE legado: "Contato inicial" e "Proposta enviada" = 2.
    expect(after.pres.activeCards - before.pres.activeCards).toBe(6);
    expect(after.assMidias.activeCards - before.assMidias.activeCards).toBe(4);
    expect(after.assGente.activeCards - before.assGente.activeCards).toBe(2);
    const genteProposals = after.assGente.pendingProposals.map((p) => p.cardId);
    expect(genteProposals).toContain(id['g-proposta']);
    expect(genteProposals).not.toContain(id['g-contato']);
    const midiasProposals = after.assMidias.pendingProposals.map((p) => p.cardId);
    expect(midiasProposals).toContain(id['m-RP']);
    expect(midiasProposals).not.toContain(id['m-RP-cancelado']);
    expect(after.assMidias.pendingProposals.find((p) => p.cardId === id['m-RP'])?.href).toBe(`/pipe?openCard=${id['m-RP']}`);
  });

  it('escopo por perfil: unidades visíveis, comercial e leads (R1.4, R1.5, R2.5)', () => {
    // Assessor de Negócios não vê Cards de MIDIAS nem de GENTE.
    expect(after.assNegocios.activeCards).toBe(before.assNegocios.activeCards);
    expect(after.assNegocios.commercial).not.toBeNull();
    expect(after.assNegocios.pendingLeads).not.toBeNull();
    for (const k of ['assMidias', 'assGente'] as const) {
      expect(after[k].commercial, k).toBeNull();
      expect(after[k].pendingLeads, k).toBeNull();
    }
    expect(after.pres.commercial).not.toBeNull();
    // A reunião de MIDIAS aparece para quem vê MIDIAS, com link para o Card; não para Gente; a realizada nunca.
    const first = after.assMidias.upcomingMeetings[0];
    expect(first).toMatchObject({ cardId: id['m-RD'], type: 'RD', href: `/pipe?openCard=${id['m-RD']}` });
    expect(after.assMidias.upcomingMeetings.map((m) => m.cardId)).not.toContain(id['m-RP']);
    expect(after.assGente.upcomingMeetings.map((m) => m.cardId)).not.toContain(id['m-RD']);
    expect(after.pres.upcomingMeetings.map((m) => m.cardId)).toContain(id['m-RD']);
    // Tarefas atrasadas: só as da própria pessoa.
    expect(after.assGente.overdueTasks).toContainEqual({ id: `${prefix}task-atrasada`, title: 'Tarefa atrasada Home', dueDate: '2020-01-01', href: '/tasks' });
    expect(after.assMidias.overdueTasks.map((t) => t.id)).not.toContain(`${prefix}task-atrasada`);
  });
});
