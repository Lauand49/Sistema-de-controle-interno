/**
 * Área de análise (/paineis) com Postgres real (Etapa 12, tarefa 2.5). Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL`
 * (banco `*_test`); rode só com `npm run test:int`. Não depende da demonstração `[DEMO]`.
 *
 * Cenário próprio (prefixo `pan_`): semanas sem eventos, setores variados e prazos em todos os grupos. Cada visão é
 * chamada pelo handler real da rota (`withAuth` lê o ator do banco) com um filtro que isola os dados deste arquivo
 * (`resp` = a pessoa criada aqui: responsável do card em Negócios, equipe das etapas em Projetos). TOTAIS e LISTAS das
 * APIs são conferidos contra SQL escrito à parte (sem reutilizar nenhum agregador do código).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { RUN_INTEGRATION, assertTestDatabase, testDatabaseUrl } from '../../support/assert-test-db';
import { call } from '../../dashboards/integration/session';
import { addDays, saoPauloDayKey } from '@/lib/dashboards/period';
vi.mock('server-only', () => ({}));
vi.mock('@/auth', async () => {
  const { sessionStore } = await import('../../dashboards/integration/session');
  return { auth: async () => (sessionStore.getStore() ? { user: { id: sessionStore.getStore() } } : null) };
});
const P = 'pan_';
const U = { pres: `${P}pres`, resp: `${P}resp`, outsider: `${P}fora` };
const NOW = new Date();
const TODAY = saoPauloDayKey(NOW);
const DE = addDays(TODAY, -27); // quatro semanas: [DE..DE+6], [DE+7..], [DE+14..], [DE+21..TODAY]
const WEEK = (i: number) => addDays(DE, 7 * i);
/** Instante às 12:00 em São Paulo (15:00Z) do dia. */
const at = (day: string) => new Date(`${day}T15:00:00.000Z`);
/** Prazo gravado como o sistema grava: data sem horário à meia-noite UTC (a parte de data é o dia do prazo). */
const due = (offset: number) => new Date(`${addDays(TODAY, offset)}T00:00:00.000Z`);
const RANGE = `periodo=custom&de=${DE}&ate=${TODAY}`;
const sorted = (xs: string[]) => [...xs].sort();
describe.skipIf(!RUN_INTEGRATION)('paineis-analise: totais e listas das APIs x SQL independente (Postgres)', () => {
  let db: PrismaClient;
  let routes: Record<string, any> = {};
  const ids = { phase: {} as Record<string, string>, unit: {} as Record<string, string>, card: {} as Record<string, string>, project: {} as Record<string, string> };
  const titles: Record<string, string> = {};
  async function cleanup(): Promise<void> {
    await db.commercialEvent.deleteMany({ where: { cardId: { startsWith: `${P}card` } } });
    await db.project.deleteMany({ where: { cardId: { startsWith: `${P}card` } } });
    await db.card.deleteMany({ where: { id: { startsWith: `${P}card` } } });
    await db.pipe.deleteMany({ where: { id: { startsWith: P } } });
    await db.user.deleteMany({ where: { id: { startsWith: P } } });
  }
  const get = (user: string, handler: string, path: string) => call(user, routes[handler].GET, { path });
  const sql = async <T = Record<string, unknown>>(query: string, ...params: unknown[]): Promise<T[]> => db.$queryRawUnsafe<T[]>(query, ...params);
  beforeAll(async () => {
    const url = assertTestDatabase(testDatabaseUrl(), 'paineis-analise (TEST_DATABASE_URL)');
    db = new PrismaClient({ datasources: { db: { url } } });
    routes = {
      negocios: await import('@/app/api/paineis/negocios/route'),
      cards: await import('@/app/api/paineis/negocios/cards/route'),
      projetos: await import('@/app/api/paineis/projetos/route'),
      lista: await import('@/app/api/paineis/projetos/lista/route'),
    };
    await cleanup();
    for (const code of ['NEGOCIOS', 'GENTE', 'TEC_SOFTWARE', 'ENG_INOVACAO', 'DESIGN_CONCEPCAO']) {
      ids.unit[code] = (await db.unit.findUniqueOrThrow({ where: { code }, select: { id: true } })).id;
    }
    await db.user.create({ data: { id: U.pres, name: 'Presidente pan', email: 'pan.pres@scitecjr.com', status: 'ATIVO', globalRole: 'PRESIDENTE' } });
    await db.user.create({ data: { id: U.resp, name: 'Responsável pan', email: 'pan.resp@scitecjr.com', status: 'ATIVO', departmentId: ids.unit.GENTE, departmentRole: 'ASSESSOR' } });
    await db.user.create({ data: { id: U.outsider, name: 'Assessor de fora pan', email: 'pan.fora@scitecjr.com', status: 'ATIVO', departmentId: ids.unit.GENTE, departmentRole: 'ASSESSOR' } });
    // ── Negócios ─────────────────────────────────────────────────────────────
    await db.pipe.create({ data: { id: `${P}pipe`, name: 'Funil pan', unitId: ids.unit.NEGOCIOS } });
    const phases: [string, string, number][] = [['rd', 'RD', 1], ['rp', 'RP', 2], ['ganho', 'GANHO', 3], ['perdido', 'PERDIDO', 4]];
    for (const [key, stageType, order] of phases) {
      ids.phase[key] = `${P}ph_${key}`;
      await db.phase.create({ data: { id: ids.phase[key], name: `Etapa ${key} pan`, order, pipeId: `${P}pipe`, stageType: stageType as any, isFinal: stageType === 'GANHO' || stageType === 'PERDIDO' } });
    }
    const card = async (key: string, phase: string, over: { assigneeId?: string | null; cancelledAt?: Date | null } = {}) => {
      ids.card[key] = `${P}card_${key}`;
      titles[key] = `[pan] Card ${key}`;
      await db.card.create({ data: { id: ids.card[key], title: titles[key], phaseId: ids.phase[phase], assigneeId: over.assigneeId === undefined ? U.resp : over.assigneeId, cancelledAt: over.cancelledAt ?? null } });
    };
    const event = (cardKey: string, type: string, day: string, toPhase?: string) =>
      db.commercialEvent.create({ data: { cardId: ids.card[cardKey], type, occurredAt: at(day), actorNameSnapshot: 'pan', toPhaseId: toPhase ? ids.phase[toPhase] : null } });
    await card('c1', 'ganho');
    await card('c2', 'ganho');
    await card('c3', 'perdido');
    await card('c4', 'rp');
    await card('c5', 'rd');
    await card('c6', 'rd', { cancelledAt: at(addDays(TODAY, -3)) });
    await card('c7', 'ganho');
    await card('outro', 'ganho', { assigneeId: null });
    await event('c1', 'RP_CONCLUDED', addDays(DE, 1), 'ganho');
    await event('c1', 'CLOSED_WON', addDays(DE, 2));
    await event('c2', 'RP_CONCLUDED', addDays(DE, 15), 'ganho');
    await event('c2', 'CLOSED_WON', addDays(DE, 16));
    await event('c3', 'RP_CONCLUDED', addDays(DE, 16), 'perdido'); // saída para PERDIDO: não conta como proposta
    await event('c3', 'LOST', addDays(DE, 17));
    await event('c4', 'RP_CONCLUDED', addDays(DE, 3), 'rp');
    await event('c7', 'CLOSED_WON', addDays(DE, -10)); // antes do período
    await event('outro', 'CLOSED_WON', addDays(DE, 2)); // outro responsável: o filtro `resp` o exclui
    // ── Projetos ─────────────────────────────────────────────────────────────
    type StageSeed = { unit: string; status: 'PENDENTE' | 'LIBERADA' | 'INICIADA' | 'CONCLUIDA'; due: number; team?: boolean };
    const project = async (key: string, status: 'AGUARDANDO_ALOCACAO' | 'EM_ANDAMENTO' | 'CONCLUIDO' | 'CANCELADO', general: number, stages: StageSeed[], completedDay?: string) => {
      ids.card[`p_${key}`] = `${P}card_p_${key}`;
      titles[`p_${key}`] = `[pan] Projeto ${key}`;
      await db.card.create({ data: { id: ids.card[`p_${key}`], title: titles[`p_${key}`], phaseId: ids.phase.ganho, assigneeId: null } });
      const pr = await db.project.create({
        data: {
          cardId: ids.card[`p_${key}`],
          status,
          generalDueDateOriginal: due(general),
          generalDueDateCurrent: due(general),
          completedAt: completedDay ? at(completedDay) : null,
          completedValue: status === 'CONCLUIDO' ? '10.00' : null,
          cancelledAt: status === 'CANCELADO' ? at(TODAY) : null,
        },
      });
      ids.project[key] = pr.id;
      let order = 1;
      for (const s of stages) {
        const st = await db.projectStage.create({
          data: { projectId: pr.id, unitId: ids.unit[s.unit], order: order++, status: s.status, plannedSize: 3, dueDateOriginal: due(s.due), dueDateCurrent: due(s.due) },
        });
        if (s.team !== false) await db.projectStageMember.create({ data: { stageId: st.id, userId: U.resp } });
      }
    };
    await project('A', 'EM_ANDAMENTO', 60, [{ unit: 'TEC_SOFTWARE', status: 'INICIADA', due: -5 }, { unit: 'ENG_INOVACAO', status: 'PENDENTE', due: 30 }]);
    await project('B', 'EM_ANDAMENTO', 60, [{ unit: 'TEC_SOFTWARE', status: 'LIBERADA', due: 3 }]);
    await project('C', 'EM_ANDAMENTO', 60, [{ unit: 'DESIGN_CONCEPCAO', status: 'INICIADA', due: 20 }]);
    await project('D', 'EM_ANDAMENTO', 100, [{ unit: 'ENG_INOVACAO', status: 'INICIADA', due: 90 }]);
    await project('E', 'EM_ANDAMENTO', 60, [{ unit: 'TEC_SOFTWARE', status: 'INICIADA', due: 0 }]);
    await project('F', 'AGUARDANDO_ALOCACAO', 60, [{ unit: 'TEC_SOFTWARE', status: 'PENDENTE', due: 40 }]);
    await project('G', 'EM_ANDAMENTO', -2, [{ unit: 'ENG_INOVACAO', status: 'INICIADA', due: 10 }]); // atrasado pelo prazo geral
    await project('H', 'CONCLUIDO', 0, [{ unit: 'TEC_SOFTWARE', status: 'CONCLUIDA', due: -20 }], addDays(DE, 1));
    await project('I', 'CONCLUIDO', 0, [{ unit: 'DESIGN_CONCEPCAO', status: 'CONCLUIDA', due: -20 }], addDays(DE, 16));
    await project('J', 'CONCLUIDO', 0, [{ unit: 'TEC_SOFTWARE', status: 'CONCLUIDA', due: -20 }], addDays(DE, 17));
    await project('K', 'CANCELADO', 0, [{ unit: 'TEC_SOFTWARE', status: 'PENDENTE', due: 5 }]);
    await project('L', 'CONCLUIDO', 0, [{ unit: 'TEC_SOFTWARE', status: 'CONCLUIDA', due: -40 }], addDays(DE, -5)); // antes do período
  }, 120_000);
  afterAll(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  }, 60_000);
  // ───────────────────────────── Negócios ─────────────────────────────
  describe('Negócios', () => {
    const base = `${RANGE}&resp=${U.resp}`;
    const weekSql = (col: string) => `floor(((((${col} AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date - $2::date))::numeric / 7)::int`;
    /** Contagem por semana (0 a 3) de cada série, direto do banco. */
    async function expectedWeeks() {
      const out = { propostas: [0, 0, 0, 0], ganhos: [0, 0, 0, 0], perdas: [0, 0, 0, 0] };
      const run = async (key: keyof typeof out, query: string) => {
        for (const r of await sql<{ w: number; n: bigint }>(query, U.resp, DE, TODAY)) if (r.w >= 0 && r.w <= 3) out[key][r.w] = Number(r.n);
      };
      await run(
        'propostas',
        `SELECT ${weekSql('m')} AS w, count(*) AS n FROM (
           SELECT e."cardId", min(e."occurredAt") AS m FROM "CommercialEvent" e JOIN "Card" c ON c.id = e."cardId"
           WHERE e.type = 'RP_CONCLUDED' AND c."assigneeId" = $1
             AND (e."toPhaseId" IS NULL OR e."toPhaseId" NOT IN (SELECT ph.id FROM "Phase" ph WHERE ph."stageType" = 'PERDIDO'))
           GROUP BY e."cardId") t
         WHERE ((m AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $2::date AND $3::date GROUP BY 1`,
      );
      await run(
        'ganhos',
        `SELECT ${weekSql('m')} AS w, count(*) AS n FROM (
           SELECT e."cardId", min(e."occurredAt") AS m FROM "CommercialEvent" e JOIN "Card" c ON c.id = e."cardId" JOIN "Phase" ph ON ph.id = c."phaseId"
           WHERE e.type = 'CLOSED_WON' AND c."assigneeId" = $1 AND c."cancelledAt" IS NULL AND ph."stageType" = 'GANHO'
           GROUP BY e."cardId") t
         WHERE ((m AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $2::date AND $3::date GROUP BY 1`,
      );
      await run(
        'perdas',
        `SELECT ${weekSql('m')} AS w, count(*) AS n FROM (
           SELECT e."cardId", max(e."occurredAt") AS m FROM "CommercialEvent" e JOIN "Card" c ON c.id = e."cardId" JOIN "Phase" ph ON ph.id = c."phaseId"
           WHERE e.type = 'LOST' AND c."assigneeId" = $1 AND ph."stageType" = 'PERDIDO'
           GROUP BY e."cardId") t
         WHERE ((m AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $2::date AND $3::date GROUP BY 1`,
      );
      return out;
    }
    it('propostas, ganhos e perdas por semana (inclusive semanas sem eventos) batem com o SQL', async () => {
      const r = await get(U.pres, 'negocios', `/api/paineis/negocios?${base}`);
      expect(r.status).toBe(200);
      const buckets = r.body.groupedSeries.buckets as { start: string; propostas: number; ganhos: number; perdas: number }[];
      expect(buckets.map((b) => b.start)).toEqual([WEEK(0), WEEK(1), WEEK(2), WEEK(3)]);
      const exp = await expectedWeeks();
      expect(buckets.map((b) => b.propostas)).toEqual(exp.propostas);
      expect(buckets.map((b) => b.ganhos)).toEqual(exp.ganhos);
      expect(buckets.map((b) => b.perdas)).toEqual(exp.perdas);
      // verificação à mão do cenário, para o SQL não ser trivialmente igual ao código
      expect(exp.propostas).toEqual([2, 0, 1, 0]);
      expect(exp.ganhos).toEqual([1, 0, 1, 0]);
      expect(exp.perdas).toEqual([0, 0, 1, 0]);
      expect(r.body.groupedSeries.totals).toEqual({ propostas: 3, ganhos: 2, perdas: 1 });
      // indicadores do topo = totais do gráfico
      const ind = Object.fromEntries(r.body.indicators.map((i: any) => [i.key, i.value]));
      expect([ind.propostasConcluidas, ind.ganhos, ind.perdas]).toEqual([3, 2, 1]);
    });
    it('pipeline por etapa (situação atual) bate com o SQL e não muda com o período', async () => {
      const rows = await sql<{ id: string; n: bigint }>(
        `SELECT ph.id, count(c.id) AS n FROM "Phase" ph LEFT JOIN "Card" c ON c."phaseId" = ph.id AND c."cancelledAt" IS NULL AND c."assigneeId" = $1
         WHERE ph."pipeId" = $2 GROUP BY ph.id`,
        U.resp,
        `${P}pipe`,
      );
      const expected = Object.fromEntries(rows.map((x) => [x.id, Number(x.n)]));
      for (const range of [RANGE, `periodo=7d`, `periodo=custom&de=2020-01-01&ate=2020-01-31`]) {
        const r = await get(U.pres, 'negocios', `/api/paineis/negocios?${range}&resp=${U.resp}`);
        expect(r.status).toBe(200);
        const ours = (r.body.pipelineByPhase.phases as { id: string; count: number }[]).filter((p) => p.id.startsWith(P));
        expect(Object.fromEntries(ours.map((p) => [p.id, p.count]))).toEqual(expected);
      }
      expect(expected).toEqual({ [ids.phase.rd]: 1, [ids.phase.rp]: 1, [ids.phase.ganho]: 3, [ids.phase.perdido]: 1 });
    });
    it('conversão: numerador e denominador da coorte batem com o SQL', async () => {
      const [{ den }] = await sql<{ den: bigint }>(`SELECT count(*) AS den FROM "Card" WHERE "assigneeId" = $1`, U.resp);
      const [{ num }] = await sql<{ num: bigint }>(
        `SELECT count(DISTINCT c.id) AS num FROM "Card" c JOIN "Phase" ph ON ph.id = c."phaseId" JOIN "CommercialEvent" e ON e."cardId" = c.id
         WHERE c."assigneeId" = $1 AND c."cancelledAt" IS NULL AND ph."stageType" = 'GANHO' AND e.type = 'CLOSED_WON'`,
        U.resp,
      );
      const r = await get(U.pres, 'negocios', `/api/paineis/negocios?${base}`);
      expect(r.body.conversion).toMatchObject({ numerator: Number(num), denominator: Number(den) });
      expect([Number(num), Number(den)]).toEqual([3, 7]);
    });
    it('lista do recorte = mesmos cards do SQL (série+semana, e etapa do pipeline)', async () => {
      const ids2 = async (path: string) => sorted(((await get(U.pres, 'cards', path)).body.items as { id: string }[]).map((i) => i.id));
      expect(await ids2(`/api/paineis/negocios/cards?${base}&serie=ganhos&bucket=${WEEK(0)}`)).toEqual([ids.card.c1]);
      expect(await ids2(`/api/paineis/negocios/cards?${base}&serie=ganhos&bucket=${WEEK(1)}`)).toEqual([]);
      expect(await ids2(`/api/paineis/negocios/cards?${base}&serie=propostas&bucket=${WEEK(2)}`)).toEqual([ids.card.c2]); // c3 saiu para PERDIDO
      expect(await ids2(`/api/paineis/negocios/cards?${base}&serie=perdas&bucket=${WEEK(2)}`)).toEqual([ids.card.c3]);
      expect(await ids2(`/api/paineis/negocios/cards?${base}&serie=propostas`)).toEqual(sorted([ids.card.c1, ids.card.c2, ids.card.c4]));
      // etapa do pipeline: cards abertos agora naquela etapa (c6 está cancelado)
      const sqlRd = await sql<{ id: string }>(`SELECT id FROM "Card" WHERE "phaseId" = $1 AND "assigneeId" = $2 AND "cancelledAt" IS NULL`, ids.phase.rd, U.resp);
      expect(await ids2(`/api/paineis/negocios/cards?${base}&fase=${ids.phase.rd}`)).toEqual(sqlRd.map((x) => x.id));
      expect(sqlRd.map((x) => x.id)).toEqual([ids.card.c5]);
    });
    it('contagem da lista = valor do gráfico, para cada semana e série', async () => {
      const g = (await get(U.pres, 'negocios', `/api/paineis/negocios?${base}`)).body.groupedSeries.buckets as any[];
      for (const b of g) {
        for (const serie of ['propostas', 'ganhos', 'perdas'] as const) {
          const list = await get(U.pres, 'cards', `/api/paineis/negocios/cards?${base}&serie=${serie}&bucket=${b.start}`);
          expect(list.body.total).toBe(b[serie]);
          expect(list.body.items).toHaveLength(b[serie]);
        }
      }
    });
  });
  // ───────────────────────────── Projetos ─────────────────────────────
  describe('Projetos', () => {
    const base = `${RANGE}&resp=${U.resp}`;
    const T = `(SELECT DISTINCT p.id FROM "Project" p JOIN "ProjectStage" s ON s."projectId" = p.id JOIN "ProjectStageMember" m ON m."stageId" = s.id WHERE m."userId" = $1)`;
    const TODAY_SQL = `(now() AT TIME ZONE 'America/Sao_Paulo')::date`;
    it('etapas no prazo × atrasadas por setor batem com o SQL', async () => {
      const rows = await sql<{ code: string; ok: bigint; late: bigint }>(
        `SELECT u.code, sum(CASE WHEN s."dueDateCurrent"::date < ${TODAY_SQL} THEN 0 ELSE 1 END) AS ok, sum(CASE WHEN s."dueDateCurrent"::date < ${TODAY_SQL} THEN 1 ELSE 0 END) AS late
         FROM "ProjectStage" s JOIN "Project" p ON p.id = s."projectId" JOIN "Unit" u ON u.id = s."unitId"
         WHERE p.id IN ${T} AND p.status IN ('AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO') AND s.status IN ('LIBERADA', 'INICIADA') GROUP BY u.code`,
        U.resp,
      );
      const expected = Object.fromEntries(rows.map((r) => [r.code, [Number(r.ok), Number(r.late)]]));
      const r = await get(U.pres, 'projetos', `/api/paineis/projetos?${base}`);
      expect(r.status).toBe(200);
      const got = Object.fromEntries((r.body.charts.stackedBySector.sectors as any[]).map((s) => [s.code, [s.noPrazo, s.atrasadas]]));
      expect(got).toEqual(expected);
      expect(expected).toEqual({ TEC_SOFTWARE: [2, 1], DESIGN_CONCEPCAO: [1, 0], ENG_INOVACAO: [2, 0] });
      expect(r.body.charts.stackedBySector.totals).toEqual({ noPrazo: 5, atrasadas: 1, total: 6 });
    });
    it('grupos de prazo e situação dos projetos batem com o SQL', async () => {
      const groups = await sql<{ g: string; n: bigint }>(
        `WITH open AS (
           SELECT p.id, p."generalDueDateCurrent"::date AS gen,
                  (SELECT min(s."dueDateCurrent"::date) FROM "ProjectStage" s WHERE s."projectId" = p.id AND s.status IN ('LIBERADA', 'INICIADA')) AS act
           FROM "Project" p WHERE p.id IN ${T} AND p.status IN ('AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO'))
         SELECT CASE
                  WHEN gen < ${TODAY_SQL} OR COALESCE(act < ${TODAY_SQL}, false) THEN 'atrasado'
                  WHEN LEAST(gen, COALESCE(act, gen)) = ${TODAY_SQL} THEN 'hoje'
                  WHEN LEAST(gen, COALESCE(act, gen)) <= ${TODAY_SQL} + 7 THEN '7d'
                  WHEN LEAST(gen, COALESCE(act, gen)) <= ${TODAY_SQL} + 30 THEN '30d'
                  ELSE 'depois' END AS g, count(*) AS n
         FROM open GROUP BY 1`,
        U.resp,
      );
      const exp = Object.fromEntries(groups.map((x) => [x.g, Number(x.n)]));
      const r = await get(U.pres, 'projetos', `/api/paineis/projetos?${base}`);
      const got = Object.fromEntries((r.body.charts.deadlineBuckets.groups as any[]).map((g) => [g.key, g.count]));
      expect({ atrasado: 0, hoje: 0, '7d': 0, '30d': 0, depois: 0, ...exp }).toEqual(got);
      expect(got).toEqual({ atrasado: 2, hoje: 1, '7d': 1, '30d': 1, depois: 2 });
      expect(r.body.charts.deadlineBuckets.total).toBe(7);
      // situação: abertos pelo SQL, encerrados direto do status
      const status = Object.fromEntries((r.body.charts.statusDistribution.items as any[]).map((i) => [i.key, i.count]));
      expect(status).toEqual({ aguardando_alocacao: 1, em_andamento: 4, atrasado: 2, concluido: 4, cancelado: 1 });
      const [{ concl }] = await sql<{ concl: bigint }>(`SELECT count(*) AS concl FROM "Project" WHERE id IN ${T} AND status = 'CONCLUIDO'`, U.resp);
      expect(status.concluido).toBe(Number(concl));
    });
    it('entregas por semana (semanas sem entrega = 0) batem com o SQL', async () => {
      const rows = await sql<{ w: number; n: bigint }>(
        `SELECT (((p."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date - $2::date) / 7 AS w, count(*) AS n
         FROM "Project" p WHERE p.id IN ${T} AND p.status = 'CONCLUIDO'
           AND ((p."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $2::date AND $3::date GROUP BY 1`,
        U.resp,
        DE,
        TODAY,
      );
      const exp = [0, 0, 0, 0];
      for (const r of rows) exp[r.w] = Number(r.n);
      const r = await get(U.pres, 'projetos', `/api/paineis/projetos?${base}`);
      const series = r.body.charts.deliveriesSeries;
      expect(series.buckets.map((b: any) => b.start)).toEqual([WEEK(0), WEEK(1), WEEK(2), WEEK(3)]);
      expect(series.buckets.map((b: any) => b.count)).toEqual(exp);
      expect(exp).toEqual([1, 0, 2, 0]);
      expect(series.total).toBe(3);
      expect(r.body.indicators.find((i: any) => i.key === 'projetosEntregues').value).toBe(3);
    });
    it('situação atual não muda com as datas; a série de entregas muda', async () => {
      const a = (await get(U.pres, 'projetos', `/api/paineis/projetos?periodo=7d&resp=${U.resp}`)).body.charts;
      const b = (await get(U.pres, 'projetos', `/api/paineis/projetos?periodo=custom&de=2020-01-01&ate=2020-02-01&resp=${U.resp}`)).body.charts;
      expect(a.stackedBySector).toEqual(b.stackedBySector);
      expect(a.deadlineBuckets).toEqual(b.deadlineBuckets);
      expect(a.statusDistribution).toEqual(b.statusDistribution);
      expect(a.deliveriesSeries.total).not.toBe(3);
      expect(b.deliveriesSeries.total).toBe(0);
    });
    it('listas do recorte = projetos e etapas do SQL; contagem = valor do gráfico', async () => {
      const lista = async (q: string) => (await get(U.pres, 'lista', `/api/paineis/projetos/lista?${base}&${q}`)).body;
      const names = (b: any) => sorted((b.items as any[]).map((i) => i.name));
      const A = (k: string) => titles[`p_${k}`];
      const atrasados = await lista('alvo=prazo&prazo=atrasado');
      expect(names(atrasados)).toEqual(sorted([A('A'), A('G')]));
      expect(atrasados.total).toBe(2);
      expect(names(await lista('alvo=prazo&prazo=7d'))).toEqual([A('B')]);
      expect(names(await lista('alvo=prazo&prazo=hoje'))).toEqual([A('E')]);
      expect(names(await lista('alvo=prazo&prazo=depois'))).toEqual(sorted([A('D'), A('F')]));
      // etapas atrasadas do setor Tecnologia: a etapa de A; no prazo: B e E
      const late = await lista('alvo=etapas&setor=TEC_SOFTWARE&etapas=atrasada');
      expect(names(late)).toEqual([A('A')]);
      expect(late.items[0]).toMatchObject({ late: true, setor: { code: 'TEC_SOFTWARE' }, stageOrder: 1 });
      expect(names(await lista('alvo=etapas&setor=TEC_SOFTWARE&etapas=no_prazo'))).toEqual(sorted([A('B'), A('E')]));
      expect(names(await lista(`alvo=entregas&bucket=${WEEK(2)}`))).toEqual(sorted([A('I'), A('J')]));
      expect((await lista(`alvo=entregas&bucket=${WEEK(1)}`)).total).toBe(0);
      expect(names(await lista('alvo=status&situacao=atrasado'))).toEqual(sorted([A('A'), A('G')]));
      // o SQL dos mesmos recortes
      const sqlLate = await sql<{ name: string }>(
        `SELECT c.title AS name FROM "ProjectStage" s JOIN "Project" p ON p.id = s."projectId" JOIN "Card" c ON c.id = p."cardId" JOIN "Unit" u ON u.id = s."unitId"
         WHERE p.id IN ${T} AND p.status IN ('AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO') AND s.status IN ('LIBERADA', 'INICIADA') AND u.code = 'TEC_SOFTWARE' AND s."dueDateCurrent"::date < ${TODAY_SQL}`,
        U.resp,
      );
      expect(names(late)).toEqual(sorted(sqlLate.map((x) => x.name)));
      // contagem da lista = valor do gráfico
      const charts = (await get(U.pres, 'projetos', `/api/paineis/projetos?${base}`)).body.charts;
      for (const g of charts.deadlineBuckets.groups as any[]) expect((await lista(`alvo=prazo&prazo=${g.key}`)).total).toBe(g.count);
      for (const s of charts.stackedBySector.sectors as any[]) {
        expect((await lista(`alvo=etapas&setor=${s.code}&etapas=atrasada`)).total).toBe(s.atrasadas);
        expect((await lista(`alvo=etapas&setor=${s.code}&etapas=no_prazo`)).total).toBe(s.noPrazo);
      }
    });
    it('hiddenCount por perfil: Presidência vê tudo; equipe vê só os seus; quem não participa só tem a contagem', async () => {
      const q = '/api/paineis/projetos/lista?alvo=prazo&prazo=atrasado';
      const pres = (await get(U.pres, 'lista', q)).body;
      const eq = (await get(U.resp, 'lista', q)).body;
      const fora = (await get(U.outsider, 'lista', q)).body;
      const mine = sorted([titles.p_A, titles.p_G]);
      expect(pres.hiddenCount).toBe(0);
      expect(pres.items).toHaveLength(pres.total);
      expect(mine.every((n) => (pres.items as any[]).some((i) => i.name === n))).toBe(true);
      // o recorte e o total são os mesmos para todos
      expect(eq.total).toBe(pres.total);
      expect(fora.total).toBe(pres.total);
      // equipe: só os projetos em que está na equipe (SQL), o resto vira contagem
      const sqlVisible = await sql<{ name: string }>(`SELECT c.title AS name FROM "Project" p JOIN "Card" c ON c.id = p."cardId" WHERE p.id IN ${T} AND p.status = 'EM_ANDAMENTO'`, U.resp);
      const eqNames = (eq.items as any[]).map((i) => i.name);
      expect(sorted(eqNames)).toEqual(mine);
      expect(eqNames.every((n) => sqlVisible.some((v) => v.name === n))).toBe(true);
      expect(eq.hiddenCount).toBe(pres.total - 2);
      expect(eq.items.length + eq.hiddenCount).toBe(eq.total);
      expect(fora.items).toEqual([]);
      expect(fora.hiddenCount).toBe(fora.total);
      // nenhum nome nem link de projeto restrito vaza na resposta de quem não participa
      expect(JSON.stringify(fora)).not.toContain('[pan]');
    });
    it('filtro `resp` não revela quem está em projeto restrito', async () => {
      const r = (await get(U.outsider, 'lista', `/api/paineis/projetos/lista?alvo=prazo&resp=${U.resp}`)).body;
      expect(r.total).toBe(0);
      expect(r.items).toEqual([]);
    });
  });
  // ───────────── Filtros combinados, todos zero e soma = total = lista ─────────────
  describe('Filtros combinados e zeros', () => {
    const base = `${RANGE}&resp=${U.resp}`;
    it('Negócios: soma das colunas = total do gráfico = tamanho da lista, por série', async () => {
      const g = (await get(U.pres, 'negocios', `/api/paineis/negocios?${base}`)).body.groupedSeries;
      for (const serie of ['propostas', 'ganhos', 'perdas'] as const) {
        const soma = (g.buckets as any[]).reduce((a, b) => a + b[serie], 0);
        expect(g.totals[serie]).toBe(soma);
        const list = await get(U.pres, 'cards', `/api/paineis/negocios/cards?${base}&serie=${serie}`);
        expect(list.body.total).toBe(soma);
        expect(list.body.items).toHaveLength(soma);
      }
    });
    it('Negócios: pessoa sem cards e sem eventos tem todos os totais e colunas zerados, com as semanas presentes', async () => {
      const r = (await get(U.pres, 'negocios', `/api/paineis/negocios?${RANGE}&resp=${U.outsider}`)).body;
      expect(r.groupedSeries.totals).toEqual({ propostas: 0, ganhos: 0, perdas: 0 });
      expect(r.groupedSeries.buckets).toHaveLength(4);
      expect((r.groupedSeries.buckets as any[]).every((b) => b.propostas === 0 && b.ganhos === 0 && b.perdas === 0)).toBe(true);
      expect(((r.pipelineByPhase.phases as any[]).filter((p) => p.id.startsWith(P))).every((p) => p.count === 0)).toBe(true);
      const list = await get(U.pres, 'cards', `/api/paineis/negocios/cards?${RANGE}&resp=${U.outsider}&serie=ganhos`);
      expect(list.body.total).toBe(0);
      expect(list.body.items).toEqual([]);
    });
    it('Negócios: filtros combinados (responsável + etapa + intervalo) restringem pela interseção', async () => {
      const path = (resp: string, fase: string) => `/api/paineis/negocios/cards?${RANGE}&resp=${resp}&fase=${fase}`;
      const ganho = await get(U.pres, 'cards', path(U.resp, ids.phase.ganho));
      // c1, c2 e c7 são do responsável; `outro` não tem responsável e fica de fora
      expect(sorted((ganho.body.items as any[]).map((i) => i.id))).toEqual(sorted([ids.card.c1, ids.card.c2, ids.card.c7]));
      expect(ganho.body.total).toBe(3);
      expect((await get(U.pres, 'cards', path(U.outsider, ids.phase.ganho))).body.total).toBe(0);
      // ganhos da semana 0 + etapa Ganho: só c1; a etapa Perdido não tem ganho
      const com = await get(U.pres, 'cards', `/api/paineis/negocios/cards?${base}&serie=ganhos&bucket=${WEEK(0)}&fase=${ids.phase.ganho}`);
      expect((com.body.items as any[]).map((i) => i.id)).toEqual([ids.card.c1]);
    });
    it('Projetos: pessoa sem projetos tem entregas e situação zeradas e listas vazias', async () => {
      const r = (await get(U.pres, 'projetos', `/api/paineis/projetos?${RANGE}&resp=${U.outsider}`)).body.charts;
      expect(r.deliveriesSeries.total).toBe(0);
      expect((r.deliveriesSeries.buckets as any[]).map((b) => b.count)).toEqual([0, 0, 0, 0]);
      expect((r.deadlineBuckets.groups as any[]).every((g) => g.count === 0)).toBe(true);
      const l = (await get(U.pres, 'lista', `/api/paineis/projetos/lista?${RANGE}&resp=${U.outsider}&alvo=entregas`)).body;
      expect(l.total).toBe(0);
      expect(l.items).toEqual([]);
      expect(l.hiddenCount).toBe(0);
    });
    it('Projetos: soma das entregas = total do gráfico = tamanho da lista (visíveis + ocultos), e filtros combinados', async () => {
      const s = (await get(U.pres, 'projetos', `/api/paineis/projetos?${base}`)).body.charts.deliveriesSeries;
      expect((s.buckets as any[]).reduce((a, b) => a + b.count, 0)).toBe(s.total);
      const todas = (await get(U.pres, 'lista', `/api/paineis/projetos/lista?${base}&alvo=entregas`)).body;
      expect(todas.total).toBe(s.total);
      expect(todas.items.length + todas.hiddenCount).toBe(todas.total);
      // equipe vê só os seus: o total é o mesmo e o restante vira contagem
      const eq = (await get(U.resp, 'lista', `/api/paineis/projetos/lista?${base}&alvo=entregas`)).body;
      expect(eq.total).toBe(s.total);
      expect(eq.items.length + eq.hiddenCount).toBe(eq.total);
      // responsável + setor + situação das etapas: interseção dos três
      const a = (await get(U.pres, 'lista', `/api/paineis/projetos/lista?${base}&alvo=etapas&setor=ENG_INOVACAO&etapas=atrasada`)).body;
      expect(a.total).toBe(0);
      const b = (await get(U.pres, 'lista', `/api/paineis/projetos/lista?${base}&alvo=etapas&setor=TEC_SOFTWARE&etapas=atrasada`)).body;
      expect((b.items as any[]).map((i) => i.name)).toEqual([titles.p_A]);
    });
  });
});
