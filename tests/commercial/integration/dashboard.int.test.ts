/**
 * Tarefa 10.6: indicadores comerciais do painel de Negócios com dados reais (Postgres).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Usa `lib/dashboards/commercial-repository.ts` (agregação no banco), `commercial-metrics.ts` (período) e o serviço
 * `getUnitDashboard` reais. As movimentações que importam (reabrir, fechar de novo, cancelar, perder) passam por
 * `moveCommercialCard` / `reverseCommercialCard` com `now` explícito; as demais linhas gravam `CommercialEvent` direto, com
 * `occurredAt` escolhido, para controlar os limites do período em America/Sao_Paulo.
 *
 * Isolamento: os Cards do cenário principal ficam num funil da unidade MIDIAS (os outros testes comerciais usam NEGOCIOS) e
 * `loadCommercialAggregates(db, 'MIDIAS')` é lido antes e depois do cenário. Cada expectativa é a DIFERENÇA entre as duas
 * leituras, então dados de outras execuções não interferem. Um segundo funil, em NEGOCIOS (unidade de vendas padrão),
 * confirma que o padrão do repositório enxerga o Card fechado e ignora o legado.
 * O "agora" do cenário é 2037-03-15T15:00:00Z (12:00 em São Paulo, sem horário de verão); dia de início do período de 7 dias:
 * 2037-03-09, 03:00Z; de 30 dias: 2037-02-14, 03:00Z.
 *
 * Requisitos: 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.14.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { calculateCommercialMetrics, type CommercialAggregateRows, type CommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { periodWindow, type Periodo } from '@/lib/dashboards/period';
import type { Person } from '@/lib/permissions';
import { RUN_INTEGRATION, cleanupCommercial, createFixtures, loadRepository, openCommercialDb, uniquePrefix, type CardFixture, type Fixtures, type FunnelFixture, type StageKey, type UserFixture } from './support';

vi.mock('server-only', () => ({}));
vi.mock('@/auth', async () => (await import('./support')).authModuleMock());

const NOW = new Date('2037-03-15T15:00:00.000Z');
const UNIT = 'MIDIAS';
const d = (iso: string) => new Date(iso);
const KEYS = ['wins', 'reopened', 'cancelled', 'lost', 'proposalsCompleted', 'proposalsOpenNow'] as const;

type SeedEvent = { type: string; at: Date; toPhaseId?: string };

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — indicadores do painel de Negócios (Postgres)', () => {
  const prefix = uniquePrefix('dash');
  let db: PrismaClient;
  let fx: Fixtures;
  let repo: Awaited<ReturnType<typeof loadRepository>>;
  let dash: typeof import('@/lib/dashboards/commercial-repository');
  let dashRepo: typeof import('@/lib/dashboards/repository');
  let service: typeof import('@/lib/dashboards/service');
  let pres: UserFixture;
  let funnel: FunnelFixture;
  let before: CommercialAggregateRows;
  let after: CommercialAggregateRows;
  const id: Record<string, string> = {};

  const actorRef = () => ({ id: pres.id, name: pres.name });

  /** Card na Etapa `stage` com os eventos dados (gravados direto, com `occurredAt` explícito). */
  async function seed(name: string, stage: StageKey, events: SeedEvent[] = [], opts: { cancelledAt?: Date } = {}): Promise<CardFixture> {
    const card = await fx.card(funnel, stage, { title: name });
    id[name] = card.id;
    if (opts.cancelledAt) await db.card.update({ where: { id: card.id }, data: { cancelledAt: opts.cancelledAt } });
    for (const event of events) {
      await db.commercialEvent.create({ data: { cardId: card.id, type: event.type, occurredAt: event.at, actorNameSnapshot: 'Teste', toPhaseId: event.toPhaseId ?? null } });
    }
    return card;
  }

  /** Card fechado pelas funções reais; as datas dos eventos de fechamento são trocadas pelas do cenário. */
  async function closedAt(name: string, closedAtDate: Date, rpConcludedAt: Date) {
    const won = await fx.closedWonCard(funnel, pres);
    id[name] = won.card.id;
    await db.commercialEvent.updateMany({ where: { cardId: won.card.id, type: 'CLOSED_WON' }, data: { occurredAt: closedAtDate } });
    await db.commercialEvent.updateMany({ where: { cardId: won.card.id, type: 'RP_CONCLUDED' }, data: { occurredAt: rpConcludedAt } });
    return won;
  }

  const metrics = (rows: CommercialAggregateRows, periodo: Periodo): CommercialMetrics => calculateCommercialMetrics({ rows, period: periodWindow(periodo, NOW) });
  /** O que o cenário acrescentou aos indicadores, por período. */
  function added(periodo: Periodo): Record<(typeof KEYS)[number], number> {
    const a = metrics(after, periodo);
    const b = metrics(before, periodo);
    return Object.fromEntries(KEYS.map((key) => [key, a[key] - b[key]])) as Record<(typeof KEYS)[number], number>;
  }

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    repo = await loadRepository();
    dash = await import('@/lib/dashboards/commercial-repository');
    dashRepo = await import('@/lib/dashboards/repository');
    service = await import('@/lib/dashboards/service');
    pres = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    funnel = await fx.funnel({ unitCode: UNIT });
    before = await dash.loadCommercialAggregates(db, UNIT);

    // Ganhos com um único fechamento, em torno dos limites dos períodos (SP = UTC-3).
    await seed('A1', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-02-14T02:59:59.999Z') }]); // 1 ms antes do período de 30d
    await seed('A2', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-02-14T03:00:00.000Z') }]); // primeiro instante do período de 30d
    await seed('W_before', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-03-09T02:59:59.999Z') }]); // 23:59:59.999 de 08/03 em SP
    await seed('W_start', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-03-09T03:00:00.000Z') }]); // 00:00:00 de 09/03 em SP
    await seed('W_end', 'GANHO', [{ type: 'CLOSED_WON', at: NOW }]); // exatamente "agora"
    await seed('W_future', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-03-15T15:00:00.001Z') }]); // 1 ms depois de "agora"
    await seed('W_old', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-01-10T12:00:00.000Z') }]);

    // Fechado, reaberto e fechado de novo (funções reais): o Primeiro_Fechamento (01/03) vale, não o segundo (12/03).
    const multi = await closedAt('multi', d('2037-03-01T12:00:00.000Z'), d('2037-03-01T12:00:00.000Z'));
    await repo.reverseCommercialCard({ cardId: multi.card.id, action: 'REOPEN', targetPhaseId: funnel.phases.RP.id, justification: 'Revisar a proposta.', actor: actorRef(), now: d('2037-03-10T12:00:00.000Z') });
    await db.cardProjectPlan.update({ where: { cardId: multi.card.id }, data: { confirmed: true, confirmedAt: d('2037-03-11T12:00:00.000Z'), confirmedById: pres.id } });
    await repo.moveCommercialCard({ cardId: multi.card.id, targetPhaseId: funnel.phases.GANHO.id, originalProposalValue: '5000.00', finalNegotiatedValue: '5000.00', actor: actorRef(), now: d('2037-03-12T15:00:00.000Z') });

    // Fechado e depois cancelado (funções reais): fica em GANHO com `cancelledAt`.
    const cancelled = await closedAt('cancelled', d('2037-03-10T12:00:00.000Z'), d('2037-03-10T12:00:00.000Z'));
    await repo.reverseCommercialCard({ cardId: cancelled.card.id, action: 'CANCEL', justification: 'Cliente desistiu.', actor: actorRef(), now: d('2037-03-11T12:00:00.000Z') });
    // Outro cancelamento no MESMO instante (o agrupamento por tipo e data soma os dois) e um mais antigo.
    await seed('twin', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-03-10T12:00:00.000Z') }, { type: 'CANCELLED', at: d('2037-03-11T12:00:00.000Z') }], { cancelledAt: d('2037-03-11T12:00:00.000Z') });
    await seed('r_old', 'GANHO', [{ type: 'CLOSED_WON', at: d('2037-02-19T12:00:00.000Z') }, { type: 'CANCELLED', at: d('2037-02-20T12:00:00.000Z') }], { cancelledAt: d('2037-02-20T12:00:00.000Z') });

    // Perdidos: vale a perda mais recente, e só de quem está em PERDIDO agora.
    await seed('lost1', 'PERDIDO', [{ type: 'LOST', at: d('2037-03-12T12:00:00.000Z') }]);
    await seed('lost_multi', 'PERDIDO', [{ type: 'LOST', at: d('2037-02-20T12:00:00.000Z') }, { type: 'LOST', at: d('2037-03-12T12:00:00.000Z') }]);
    await seed('lost_old_latest', 'PERDIDO', [{ type: 'LOST', at: d('2037-02-01T12:00:00.000Z') }, { type: 'LOST', at: d('2037-02-05T12:00:00.000Z') }]);
    await seed('lost_not_now', 'RD', [{ type: 'LOST', at: d('2037-03-12T12:00:00.000Z') }]); // foi perdido e reaberto: não está em PERDIDO
    // Proposta que saiu da RP direto para PERDIDO: movimentação real (grava só LOST) e um RP_CONCLUDED com destino PERDIDO.
    const lostReal = await fx.card(funnel, 'RP', { title: 'p_lost_real' });
    id.p_lost_real = lostReal.id;
    await repo.moveCommercialCard({ cardId: lostReal.id, targetPhaseId: funnel.phases.PERDIDO.id, lossReason: 'Sem orçamento.', actor: actorRef(), now: d('2037-03-10T18:00:00.000Z') });
    await seed('p_lost_event', 'PERDIDO', [{ type: 'RP_CONCLUDED', at: d('2037-03-10T12:00:00.000Z'), toPhaseId: funnel.phases.PERDIDO.id }, { type: 'LOST', at: d('2037-03-10T12:00:00.000Z') }]);

    // Propostas concluídas: vale a primeira conclusão.
    await seed('pc_in7', 'RD', [{ type: 'RP_CONCLUDED', at: d('2037-03-10T12:00:00.000Z') }]);
    await seed('pc_twice', 'RD', [{ type: 'RP_CONCLUDED', at: d('2037-03-01T12:00:00.000Z') }, { type: 'RP_CONCLUDED', at: d('2037-03-10T12:00:00.000Z') }]);

    // Propostas em aberto agora: Cards na RP (sem evento, a conta é a foto atual das Cards na Etapa).
    await seed('p_open1', 'RP');
    await seed('p_open2', 'RP');

    // Cards sem Evento_Comercial (dados de teste) e Card legado em GANHO.
    await seed('legacy_a', 'GANHO');
    await seed('legacy_b', 'GANHO');
    await seed('no_event_perdido', 'PERDIDO');
    await seed('no_event_rd', 'RD');
    await seed('no_event_reuniao', 'REUNIAO_MARCADA');

    after = await dash.loadCommercialAggregates(db, UNIT);
  }, 600_000);

  afterAll(async () => {
    if (!db) return;
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  it('o período de 7 dias começa à meia-noite de São Paulo, não à de UTC (R15.2)', () => {
    expect(periodWindow('7d', NOW).from?.toISOString()).toBe('2037-03-09T03:00:00.000Z');
    expect(periodWindow('30d', NOW).from?.toISOString()).toBe('2037-02-14T03:00:00.000Z');
    expect(periodWindow('tudo', NOW).from).toBeNull();
  });

  it('ganhos: Primeiro_Fechamento no período, uma vez por Card, com os limites inclusivos em "de" e "até" (R15.2, R15.8)', async () => {
    // 7d: W_start (limite inicial) e W_end (limite final). W_before (1 ms antes), W_future (1 ms depois) e `multi` (primeiro fechamento em 01/03) ficam fora.
    expect(added('7d').wins).toBe(2);
    // 30d: A2, W_before, W_start, W_end e `multi` uma única vez (mesmo fechada duas vezes). A1 (1 ms antes) fica fora.
    expect(added('30d').wins).toBe(5);
    // tudo: tudo o que já aconteceu, menos W_future, o cancelado e os que saíram de GANHO vigente.
    expect(added('tudo').wins).toBe(7);
    expect(await db.commercialEvent.count({ where: { cardId: id.multi, type: 'CLOSED_WON' } })).toBe(2);
    const closing = after.closings.find((row) => row.cardId === id.multi);
    expect(closing?.occurredAt.toISOString()).toBe('2037-03-01T12:00:00.000Z');
  });

  it('Card cancelado fica fora de ganhos e entra em revertidos; a reabertura é um tipo separado (R15.2, R15.3)', () => {
    const closingIds = after.closings.map((row) => row.cardId);
    for (const name of ['cancelled', 'twin', 'r_old']) expect(closingIds, name).not.toContain(id[name]);
    expect(added('7d')).toMatchObject({ reopened: 1, cancelled: 2 }); // reabertura de `multi` (10/03); cancelamentos de `cancelled` e `twin` no mesmo instante
    expect(added('30d')).toMatchObject({ reopened: 1, cancelled: 3 }); // + r_old (20/02)
    expect(added('tudo')).toMatchObject({ reopened: 1, cancelled: 3 });
  });

  it('os eventos originais de fechamento seguem gravados depois de reverter (R15.3)', async () => {
    for (const name of ['cancelled', 'multi', 'twin']) {
      expect(await db.commercialEvent.count({ where: { cardId: id[name], type: 'CLOSED_WON' } }), name).toBeGreaterThanOrEqual(1);
    }
    expect((await db.card.findUniqueOrThrow({ where: { id: id.cancelled } })).cancelledAt).not.toBeNull();
  });

  it('perdidos: só Cards em PERDIDO agora, pela perda mais recente (R15.4)', () => {
    // 7d: lost1, lost_multi (a mais recente é de 12/03; a de 20/02 não vale), p_lost_real e p_lost_event.
    expect(added('7d').lost).toBe(4);
    expect(added('30d').lost).toBe(4);
    expect(added('tudo').lost).toBe(5); // + lost_old_latest (perda mais recente em 05/02)
    expect(after.losses.map((row) => row.cardId)).not.toContain(id.lost_not_now);
  });

  it('proposta que saiu da RP para PERDIDO não é proposta concluída; vale a primeira conclusão (R15.5)', async () => {
    // A movimentação real RP -> PERDIDO grava só LOST, nunca RP_CONCLUDED.
    expect(await db.commercialEvent.count({ where: { cardId: id.p_lost_real, type: 'RP_CONCLUDED' } })).toBe(0);
    const completed = after.proposals.map((row) => row.cardId);
    expect(completed).not.toContain(id.p_lost_real);
    expect(completed).not.toContain(id.p_lost_event); // o RP_CONCLUDED com destino PERDIDO é ignorado
    // 7d: pc_in7 e `cancelled` (conclusão em 10/03). 30d: + pc_twice (primeira conclusão em 01/03) e `multi` (01/03).
    expect(added('7d').proposalsCompleted).toBe(2);
    expect(added('30d').proposalsCompleted).toBe(4);
    expect(added('tudo').proposalsCompleted).toBe(4);
    expect(await db.commercialEvent.count({ where: { cardId: id.pc_twice, type: 'RP_CONCLUDED' } })).toBe(2);
  });

  it('propostas em aberto agora: foto atual dos Cards em RP, igual em todos os períodos (R15.6)', async () => {
    for (const periodo of ['7d', '30d', 'tudo'] as const) expect(added(periodo).proposalsOpenNow, periodo).toBe(2);
    expect(await db.card.count({ where: { id: { in: [id.p_open1, id.p_open2] }, phaseId: funnel.phases.RP.id } })).toBe(2);
  });

  it('Card sem evento (dados de teste) e Card legado em GANHO ficam fora de todos os indicadores (R15.14)', () => {
    const silent = ['legacy_a', 'legacy_b', 'no_event_perdido', 'no_event_rd', 'no_event_reuniao'].map((name) => id[name]);
    const allCardIds = [...after.closings, ...after.losses, ...after.proposals].map((row) => row.cardId);
    for (const cardId of silent) expect(allCardIds).not.toContain(cardId);
    // Não há linha de reversão sem evento: o total de reversões do cenário é exatamente o dos eventos criados.
    expect(added('tudo').reopened + added('tudo').cancelled).toBe(4);
  });

  it('cards por Etapa são a foto atual e não contam o cancelado em GANHO (R15.7)', async () => {
    const phaseIds = Object.values(funnel.phases).map((phase) => phase.id);
    const rows = await dashRepo.prismaDashboardRepository(db).cardRowsByPhase(phaseIds);
    const count = (stage: StageKey) => rows.find((row) => row.key === funnel.phases[stage].id)?.count ?? 0;
    const activeWon = ['A1', 'A2', 'W_before', 'W_start', 'W_end', 'W_future', 'W_old', 'multi', 'legacy_a', 'legacy_b'];
    const cancelledWon = ['cancelled', 'twin', 'r_old'];
    expect(await db.card.count({ where: { phaseId: funnel.phases.GANHO.id } })).toBe(activeWon.length + cancelledWon.length);
    expect(count('GANHO')).toBe(activeWon.length);
    expect(count('RP')).toBe(2);
    expect(count('PERDIDO')).toBe(6); // lost1, lost_multi, lost_old_latest, p_lost_real, p_lost_event, no_event_perdido
    expect(count('RD')).toBe(4); // lost_not_now, pc_in7, pc_twice, no_event_rd
    expect(count('REUNIAO_MARCADA')).toBe(1);
  });

  it('o serviço do painel devolve os indicadores do período pedido, calculados sobre as linhas do banco (R15.2, R15.8)', async () => {
    const person: Person = { id: pres.id, status: 'ATIVO', globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, sectors: [] };
    // O serviço só pede indicadores comerciais para a unidade de vendas; aqui o repositório real lê a unidade do cenário.
    const base = dashRepo.prismaDashboardRepository(db);
    const repoForScenario = { ...base, commercialAggregates: () => dash.loadCommercialAggregates(db, UNIT) };
    for (const periodo of ['7d', '30d', 'tudo'] as const) {
      const dto = await service.getUnitDashboard(repoForScenario, person, 'NEGOCIOS', periodo, NOW);
      const rows = await dash.loadCommercialAggregates(db, UNIT);
      const { wonSeries, ...counts } = dto.commercial!;
      expect(counts, periodo).toEqual(metrics(rows, periodo));
      // Série semanal (home-paineis-demo R3.4/R3.5): mesmas linhas, soma = ganhos; omitida em "tudo" ou sem ganhos.
      if (periodo === 'tudo' || counts.wins === 0) expect(wonSeries, periodo).toBeNull();
      else expect(wonSeries!.reduce((s, w) => s + w.count, 0), periodo).toBe(counts.wins);
      expect(dto.period.key).toBe(periodo);
    }
    const sevenDays = await service.getUnitDashboard(repoForScenario, person, 'NEGOCIOS', '7d', NOW);
    expect(sevenDays.period.from).toBe('2037-03-09T03:00:00.000Z');
    expect(sevenDays.commercial!.wins).toBe(metrics(after, '7d').wins);
  });

  it('na unidade de vendas padrão, o Card fechado aparece e o legado e o sem evento não (R15.14)', async () => {
    const negocios = await fx.funnel();
    const closed = await fx.closedWonCard(negocios, pres);
    const legacy = await fx.card(negocios, 'GANHO');
    const silentRp = await fx.card(negocios, 'RP');
    const rows = await dash.loadCommercialAggregates(db);
    const withEvents = [...rows.closings, ...rows.losses, ...rows.proposals].map((row) => row.cardId);
    expect(rows.closings.map((row) => row.cardId)).toContain(closed.card.id);
    expect(withEvents).not.toContain(legacy.id);
    expect(withEvents).not.toContain(silentRp.id);
    // Cards de outra unidade não entram no painel de Negócios.
    expect(withEvents).not.toContain(id.multi);
    expect(rows.proposalsOpenNow).toBeGreaterThanOrEqual(1); // a RP sem evento é foto atual, não indicador de evento
  });
});
