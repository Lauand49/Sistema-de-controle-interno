/**
 * Conferência da demonstração (spec `home-paineis-demo`, tarefa 3.2; Requirement 6.5). SOMENTE LEITURA.
 *
 *   npx tsx scripts/demo/verify.ts      (resultado também em /tmp/demo-verify.txt)
 *
 * Para as personas "[DEMO] Presidente", "[DEMO] Gerente de Negócios" e "[DEMO] Assessor de Mídias", chama as funções de
 * serviço reais (`getHome`, `getUnitDashboard` NEGOCIOS 30d, `getExecutionDashboard` 30d), com o ator montado como nas
 * rotas, e compara cada número com uma consulta SQL independente em `scitec_test`. O escopo do SQL é o mesmo do serviço
 * (o banco inteiro de teste, não só a demonstração). Sai com código 1 se algum indicador divergir.
 */
import { demoDatabaseName, openDemoDb } from './env';
import fs from 'node:fs';
import { Prisma, type PrismaClient } from '@prisma/client';
import { demoId } from './lib';
import { verifyPaineis, type CheckRow } from './verify-paineis';

type Row = { indicador: string; servico: string; sql: string; ok: boolean };
const rows: Row[] = [];
const fmt = (v: unknown): string => (v === null || v === undefined ? 'null' : Array.isArray(v) ? `[${v.join(',')}]` : String(v));
function check(indicador: string, servico: unknown, sql: unknown) {
  rows.push({ indicador, servico: fmt(servico), sql: fmt(sql), ok: fmt(servico) === fmt(sql) });
}

const HOME_LIMIT = 5;
const ALL = '__ALL__';
/** Expressões SQL de referência (independentes do código TypeScript). */
const SP_TODAY = `((now() AT TIME ZONE 'America/Sao_Paulo')::date)`;
/** Início (UTC naïve, como as colunas `timestamp`) do 1º dia da janela de 30 dias em São Paulo. */
const FROM_30D = `((((${SP_TODAY} - 29)::timestamp) AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'UTC')`;
const NOW_UTC = `(now() AT TIME ZONE 'UTC')`;

async function num(db: PrismaClient, sql: string, ...params: unknown[]): Promise<number> {
  const r = await db.$queryRawUnsafe<{ n: bigint | number | null }[]>(sql, ...params);
  return Number(r[0]?.n ?? 0);
}

/** Unidades cujos Cards a pessoa vê (regra da matriz: Presidência/Vice tudo; demais, departamento + setores). */
async function visibleUnitsSql(db: PrismaClient, userId: string): Promise<string[]> {
  const r = await db.$queryRawUnsafe<{ code: string }[]>(
    `SELECT '${ALL}' AS code FROM "User" WHERE id = $1 AND "globalRole" IS NOT NULL
     UNION SELECT u.code FROM "User" p JOIN "Unit" u ON u.id = p."departmentId" WHERE p.id = $1
     UNION SELECT u.code FROM "SectorMember" s JOIN "Unit" u ON u.id = s."unitId" WHERE s."userId" = $1`,
    userId,
  );
  return r.map((x) => x.code);
}

const unitClause = (units: string[]) => (units.includes(ALL) ? 'TRUE' : `u.code = ANY($1::text[])`);
const unitParams = (units: string[]) => (units.includes(ALL) ? [] : [units]);

async function main() {
  const { url, db } = await openDemoDb('conferência (somente leitura)');
  let paineisRows: CheckRow[] = [];
  const out: string[] = [`Conferência da demonstração — banco ${demoDatabaseName(url)} — ${new Date().toISOString()}`];
  const { prisma } = await import('@/lib/prisma');
  const { findUserDTO } = await import('@/lib/users');
  const { loadActorOrgForUnits } = await import('@/lib/org/load');
  const { isGlobal } = await import('@/lib/permissions');
  const { getHome } = await import('@/lib/home/service');
  const { prismaHomeRepository } = await import('@/lib/home/repository');
  const { getUnitDashboard } = await import('@/lib/dashboards/service');
  const { prismaDashboardRepository } = await import('@/lib/dashboards/repository');
  const { getExecutionDashboard, loadVisibleOpenProjects } = await import('@/lib/execucao/dashboard');
  type Person = import('@/lib/permissions').Person;

  try {
    // Pré-condições das consultas de referência (o SQL de atraso não soma pausas encerradas nem trata etapas sem tipo).
    check('pré-condição: etapas NAO_CLASSIFICADA no banco', 0, await num(db, `SELECT count(*) n FROM "Phase" WHERE "stageType" = 'NAO_CLASSIFICADA'`));
    check('pré-condição: pendências encerradas em projetos abertos', 0, await num(db, `SELECT count(*) n FROM "ClientPendency" cp JOIN "Project" pr ON pr.id = cp."projectId" WHERE cp."endedAt" IS NOT NULL AND pr.status IN ('AGUARDANDO_ALOCACAO','EM_ANDAMENTO')`));

    const allCodes = (await prisma.unit.findMany({ select: { code: true } })).map((u) => u.code);
    const personas: [string, string][] = [
      ['Presidente', 'presidente'],
      ['Gerente de Negócios', 'gerente-negocios'],
      ['Assessor de Mídias', 'assessor-midias'],
    ];
    for (const [label, key] of personas) {
      const id = demoId(`user:${key}`);
      const base = await findUserDTO(id);
      if (!base) throw new Error(`Persona ${label} ausente: rode scripts/demo/fixtures.ts antes.`);
      const now = new Date();
      const p = `[${label}]`;
      const actor = (isGlobal(base as unknown as Person) ? base : await loadActorOrgForUnits(prisma, base, allCodes)) as unknown as Person & typeof base;
      const home = await getHome({
        repo: prismaHomeRepository(prisma),
        actor,
        allUnitCodes: isGlobal(actor) ? [] : allCodes,
        periodo: '30d',
        now,
        loadProjects: (n) => loadVisibleOpenProjects(prisma, base as unknown as Person & typeof base, n),
      });
      const units = await visibleUnitsSql(db, id);
      const uc = unitClause(units);
      const up = unitParams(units);
      const cardJoin = `FROM "Card" c JOIN "Phase" ph ON ph.id = c."phaseId" JOIN "Pipe" pi ON pi.id = ph."pipeId" JOIN "Unit" u ON u.id = pi."unitId"`;

      // ── Home ──
      check(`${p} Home: cards ativos`, home.activeCards, await num(db, `SELECT count(*) n ${cardJoin} WHERE ${uc} AND c."cancelledAt" IS NULL AND NOT ph."isFinal" AND ph."stageType" NOT IN ('GANHO','PERDIDO')`, ...up));
      const proposalsVisible = await num(db, `SELECT count(*) n ${cardJoin} WHERE ${uc} AND c."cancelledAt" IS NULL AND NOT ph."isFinal" AND ph."stageType" = 'RP'`, ...up);
      check(`${p} Home: lista de propostas em aberto (máx. ${HOME_LIMIT})`, home.pendingProposals.length, Math.min(HOME_LIMIT, proposalsVisible));
      const seesNegocios = units.includes(ALL) || units.includes('NEGOCIOS');
      const negocios = `FROM "CommercialEvent" e JOIN "Card" c ON c.id = e."cardId" JOIN "Phase" ph ON ph.id = c."phaseId" JOIN "Pipe" pi ON pi.id = ph."pipeId" JOIN "Unit" u ON u.id = pi."unitId" WHERE u.code = 'NEGOCIOS'`;
      const winsSql = await num(db, `SELECT count(*) n FROM (SELECT e."cardId", min(e."occurredAt") t ${negocios} AND e.type = 'CLOSED_WON' AND c."cancelledAt" IS NULL AND ph."stageType" = 'GANHO' GROUP BY 1) f WHERE f.t >= ${FROM_30D} AND f.t <= ${NOW_UTC}`);
      const lostSql = await num(db, `SELECT count(*) n FROM (SELECT e."cardId", max(e."occurredAt") t ${negocios} AND e.type = 'LOST' AND ph."stageType" = 'PERDIDO' GROUP BY 1) f WHERE f.t >= ${FROM_30D} AND f.t <= ${NOW_UTC}`);
      const proposalsOpenSql = await num(db, `SELECT count(*) n ${cardJoin} WHERE u.code = 'NEGOCIOS' AND ph."stageType" = 'RP'`);
      const proposalsDoneSql = await num(db, `SELECT count(*) n FROM (SELECT e."cardId", min(e."occurredAt") t ${negocios} AND e.type = 'RP_CONCLUDED' AND (e."toPhaseId" IS NULL OR e."toPhaseId" NOT IN (SELECT x.id FROM "Phase" x JOIN "Pipe" y ON y.id = x."pipeId" JOIN "Unit" z ON z.id = y."unitId" WHERE z.code = 'NEGOCIOS' AND x."stageType" = 'PERDIDO')) GROUP BY 1) f WHERE f.t >= ${FROM_30D} AND f.t <= ${NOW_UTC}`);
      check(`${p} Home: propostas em aberto (Negócios)`, home.commercial?.proposalsOpen ?? null, seesNegocios ? proposalsOpenSql : null);
      check(`${p} Home: propostas concluídas 30d`, home.commercial?.proposalsConcluded ?? null, seesNegocios ? proposalsDoneSql : null);
      check(`${p} Home: ganhos comerciais 30d`, home.commercial?.won ?? null, seesNegocios ? winsSql : null);
      check(`${p} Home: perdidos 30d`, home.commercial?.lost ?? null, seesNegocios ? lostSql : null);
      check(`${p} Home: leads PENDING`, home.pendingLeads, seesNegocios ? await num(db, `SELECT count(*) n FROM "ProspectLead" WHERE status = 'PENDING'`) : null);
      const reqWhere = units.includes(ALL)
        ? 'TRUE'
        : `(r."requesterId" = $1 OR r."handlerId" = $1 OR r."fromDept" = $2 OR r."toDept" = $2 OR r."fromDept" = ANY($3::text[]) OR r."toDept" = ANY($3::text[]))`;
      const managed = (await db.$queryRawUnsafe<{ code: string }[]>(`SELECT u.code FROM "UnitManagerAssignment" m JOIN "Unit" u ON u.id = m."unitId" WHERE m."userId" = $1 AND u.type = 'DEPARTAMENTO'`, id)).map((r) => r.code);
      const dept = (await db.$queryRawUnsafe<{ code: string | null }[]>(`SELECT u.code FROM "User" p LEFT JOIN "Unit" u ON u.id = p."departmentId" WHERE p.id = $1`, id))[0]?.code ?? null;
      check(`${p} Home: solicitações pendentes visíveis`, home.pendingRequests, await num(db, `SELECT count(*) n FROM "CrossDeptRequest" r WHERE r.status = 'PENDING' AND ${reqWhere}`, ...(units.includes(ALL) ? [] : [id, dept, managed])));
      const meetingsSql = await num(db, `SELECT count(*) n FROM "CardMeeting" m JOIN "Card" c ON c.id = m."cardId" JOIN "Phase" ph ON ph.id = c."phaseId" JOIN "Pipe" pi ON pi.id = ph."pipeId" JOIN "Unit" u ON u.id = pi."unitId" WHERE ${uc} AND m.type IN ('RD','RP') AND m."hiddenAt" IS NULL AND m."heldAt" IS NULL AND m."scheduledAt" >= ${NOW_UTC} AND m."scheduledAt" <= ${NOW_UTC} + interval '14 days'`, ...up);
      check(`${p} Home: próximas reuniões 14 dias (máx. ${HOME_LIMIT})`, home.upcomingMeetings.length, Math.min(HOME_LIMIT, meetingsSql));
      const overdueMine = await num(db, `SELECT count(*) n FROM "Task" t WHERE t."assigneeId" = $1 AND t.status IN ('TODO','IN_PROGRESS') AND t."dueDate" < ${SP_TODAY}::timestamp`, id);
      check(`${p} Home: minhas tarefas atrasadas (máx. ${HOME_LIMIT})`, home.overdueTasks.length, Math.min(HOME_LIMIT, overdueMine));

      // ── Painel de Negócios 30d ──
      let unitDto: Awaited<ReturnType<typeof getUnitDashboard>> | null = null;
      let unitError: string | null = null;
      try {
        const unitActor = isGlobal(base as unknown as Person) ? base : await loadActorOrgForUnits(prisma, base, ['NEGOCIOS']);
        unitDto = await getUnitDashboard(prismaDashboardRepository(prisma), unitActor as unknown as Person, 'NEGOCIOS', '30d', now);
      } catch (error) {
        unitError = `${(error as { status?: number }).status ?? 'erro'}`;
      }
      check(`${p} Painel Negócios: acesso`, unitDto ? '200' : unitError, seesNegocios ? '200' : '403');
      if (unitDto) {
        check(`${p} Painel Negócios: início da janela 30d`, unitDto.period.from, (await db.$queryRawUnsafe<{ t: Date }[]>(`SELECT (${FROM_30D}) AS t`))[0].t.toISOString());
        const c = unitDto.commercial!;
        check(`${p} Painel Negócios: ganhos 30d`, c.wins, winsSql);
        const weeks = await db.$queryRawUnsafe<{ w: number; n: bigint }[]>(
          `SELECT floor(((((f.t AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date) - (${SP_TODAY} - 29)) / 7.0)::int AS w, count(*) n
           FROM (SELECT e."cardId", min(e."occurredAt") t ${negocios} AND e.type = 'CLOSED_WON' AND c."cancelledAt" IS NULL AND ph."stageType" = 'GANHO' GROUP BY 1) f
           WHERE f.t >= ${FROM_30D} AND f.t <= ${NOW_UTC} GROUP BY 1`,
        );
        const series = Array.from({ length: Math.ceil(30 / 7) }, () => 0);
        for (const r of weeks) series[Math.min(Math.max(r.w, 0), series.length - 1)] += Number(r.n);
        check(`${p} Painel Negócios: soma da série semanal`, (c.wonSeries ?? []).reduce((a, w) => a + w.count, 0), winsSql);
        check(`${p} Painel Negócios: série semanal por semana`, (c.wonSeries ?? []).map((w) => w.count), winsSql === 0 ? [] : series);
        check(`${p} Painel Negócios: perdidos 30d`, c.lost, lostSql);
        check(`${p} Painel Negócios: propostas concluídas 30d`, c.proposalsCompleted, proposalsDoneSql);
        check(`${p} Painel Negócios: propostas em aberto`, c.proposalsOpenNow, proposalsOpenSql);
        check(`${p} Painel Negócios: reaberturas 30d`, c.reopened, await num(db, `SELECT count(*) n ${negocios} AND e.type = 'REOPENED' AND e."occurredAt" >= ${FROM_30D} AND e."occurredAt" <= ${NOW_UTC}`));
        check(`${p} Painel Negócios: cancelamentos 30d`, c.cancelled, await num(db, `SELECT count(*) n ${negocios} AND e.type = 'CANCELLED' AND e."occurredAt" >= ${FROM_30D} AND e."occurredAt" <= ${NOW_UTC}`));
        const leadRows = await db.$queryRawUnsafe<{ status: string; n: bigint }[]>(`SELECT status, count(*) n FROM "ProspectLead" GROUP BY status`);
        for (const s of ['RAW', 'PENDING', 'IN_PROGRESS', 'CONVERTED_TO_PIPE', 'DISCARDED'] as const) {
          check(`${p} Painel Negócios: leads ${s}`, unitDto.leads!.byStatus[s], Number(leadRows.find((r) => r.status === s)?.n ?? 0));
        }
        for (const pipe of unitDto.pipes) {
          for (const ph of pipe.phases) {
            check(`${p} Painel Negócios: cards em "${ph.name}" (${pipe.name})`, ph.cards, await num(db, `SELECT count(*) n FROM "Card" c JOIN "Phase" ph ON ph.id = c."phaseId" WHERE c."phaseId" = $1 AND (ph."stageType" <> 'GANHO' OR c."cancelledAt" IS NULL)`, ph.id));
          }
        }
        check(`${p} Painel Negócios: tarefas atrasadas da unidade`, unitDto.tasks.overdue, await num(db, `SELECT count(*) n FROM "Task" t JOIN "Unit" u ON u.id = t."unitId" WHERE u.code = 'NEGOCIOS' AND t.status IN ('TODO','IN_PROGRESS') AND t."dueDate" < ${SP_TODAY}::timestamp`));
      }

      // ── Painel de execução 30d ──
      const exe = await getExecutionDashboard(prisma, base as unknown as Person & typeof base, '30d', now);
      const lateStagesCte = `
        WITH open_p AS (SELECT id, status, "generalDueDateCurrent" g FROM "Project" WHERE status IN ('AGUARDANDO_ALOCACAO','EM_ANDAMENTO')),
        open_pause AS (SELECT cp."projectId", s."order" FROM "ClientPendency" cp JOIN "ProjectStage" s ON s.id = cp."stageId" WHERE cp."endedAt" IS NULL),
        late_stage AS (
          SELECT s.id, s."projectId" FROM "ProjectStage" s JOIN open_p op ON op.id = s."projectId"
          WHERE s.status IN ('LIBERADA','INICIADA') AND s."dueDateCurrent"::date < ${SP_TODAY}
            AND NOT EXISTS (SELECT 1 FROM open_pause q WHERE q."projectId" = s."projectId" AND q."order" <= s."order")),
        late_p AS (
          SELECT op.id, op.status FROM open_p op
          WHERE EXISTS (SELECT 1 FROM late_stage ls WHERE ls."projectId" = op.id)
             OR (op.g::date < ${SP_TODAY} AND NOT EXISTS (SELECT 1 FROM open_pause q WHERE q."projectId" = op.id)))`;
      const byStatus = await db.$queryRawUnsafe<{ status: string; n: bigint }[]>(`SELECT status::text, count(*) n FROM "Project" GROUP BY 1`);
      const st = (s: string) => Number(byStatus.find((r) => r.status === s)?.n ?? 0);
      const lateBy = await db.$queryRawUnsafe<{ status: string; n: bigint }[]>(`${lateStagesCte} SELECT status::text, count(*) n FROM late_p GROUP BY 1`);
      const lt = (s: string) => Number(lateBy.find((r) => r.status === s)?.n ?? 0);
      check(`${p} Execução: aguardando alocação`, exe.statusCounts.aguardando_alocacao, st('AGUARDANDO_ALOCACAO') - lt('AGUARDANDO_ALOCACAO'));
      check(`${p} Execução: em andamento`, exe.statusCounts.em_andamento, st('EM_ANDAMENTO') - lt('EM_ANDAMENTO'));
      check(`${p} Execução: atrasados`, exe.statusCounts.atrasado, lt('AGUARDANDO_ALOCACAO') + lt('EM_ANDAMENTO'));
      check(`${p} Execução: concluídos`, exe.statusCounts.concluido, st('CONCLUIDO'));
      check(`${p} Execução: cancelados`, exe.statusCounts.cancelado, st('CANCELADO'));
      const completed = await db.$queryRawUnsafe<{ total: Prisma.Decimal | null; n: bigint }[]>(`SELECT sum("completedValue") total, count(*) n FROM "Project" WHERE status = 'CONCLUIDO' AND "completedAt" >= ${FROM_30D} AND "completedAt" <= ${NOW_UTC}`);
      check(`${p} Execução: valor de projetos concluídos 30d`, exe.completedValue.total, new Prisma.Decimal(completed[0].total ?? 0).toFixed(2));
      // Detalhe: Presidência vê tudo; os demais só projetos de que participam (unidade gerida/coberta ou equipe ativa).
      const lateStagesSql = await num(db, `${lateStagesCte} SELECT count(*) n FROM late_stage`);
      const pendSql = await num(db, `SELECT count(*) n FROM "ClientPendency" cp JOIN "Project" pr ON pr.id = cp."projectId" WHERE cp."endedAt" IS NULL AND pr.status IN ('AGUARDANDO_ALOCACAO','EM_ANDAMENTO')`);
      const participates = await num(db, `SELECT count(*) n FROM "ProjectStage" s JOIN "Project" pr ON pr.id = s."projectId" JOIN "Unit" u ON u.id = s."unitId"
        WHERE pr.status IN ('AGUARDANDO_ALOCACAO','EM_ANDAMENTO') AND (EXISTS (SELECT 1 FROM "ProjectStageMember" m WHERE m."stageId" = s.id AND m."userId" = $1)
          OR EXISTS (SELECT 1 FROM "UnitManagerAssignment" a WHERE a."unitId" = s."unitId" AND a."userId" = $1))`, id);
      const seesDetail = units.includes(ALL) || participates > 0;
      check(`${p} Execução: detalhe operacional visível`, exe.detail !== null, seesDetail);
      check(`${p} Execução: etapas atrasadas`, exe.detail?.lateStages.length ?? null, units.includes(ALL) ? lateStagesSql : seesDetail ? 'n/d' : null);
      check(`${p} Execução: pendências do cliente abertas`, exe.detail?.clientPendencies.length ?? null, units.includes(ALL) ? pendSql : seesDetail ? 'n/d' : null);
    }
    // Área de análise /paineis (Etapa 12): totais, séries e listas filtradas × fatos lidos por SQL.
    paineisRows = await verifyPaineis(db, (line) => out.push(line));
  } finally {
    await db.$disconnect();
    await prisma.$disconnect();
  }

  const w = Math.max(...rows.map((r) => r.indicador.length), 'indicador'.length);
  const ws = Math.max(...rows.map((r) => r.servico.length), 'serviço'.length);
  const wq = Math.max(...rows.map((r) => r.sql.length), 'SQL'.length);
  out.push('', `${'indicador'.padEnd(w)} | ${'serviço'.padEnd(ws)} | ${'SQL'.padEnd(wq)} | ok`, `${'-'.repeat(w)}-|-${'-'.repeat(ws)}-|-${'-'.repeat(wq)}-|---`);
  for (const r of rows) out.push(`${r.indicador.padEnd(w)} | ${r.servico.padEnd(ws)} | ${r.sql.padEnd(wq)} | ${r.ok ? 'ok' : 'DIVERGE'}`);
  const bad = rows.filter((r) => !r.ok).length;
  out.push('', bad === 0 ? `Todos os ${rows.length} indicadores batem.` : `${bad} de ${rows.length} indicadores divergem.`);
  const text = out.join('\n');
  console.log(text);
  fs.writeFileSync('/tmp/demo-verify.txt', `${text}\n`);
  const t = (rs: CheckRow[]) => {
    const wa = Math.max(...rs.map((r) => r.indicador.length), 'indicador'.length);
    const wb = Math.max(...rs.map((r) => r.servico.length), 'serviço'.length);
    const wc = Math.max(...rs.map((r) => r.sql.length), 'SQL'.length);
    return [
      `${'indicador'.padEnd(wa)} | ${'serviço'.padEnd(wb)} | ${'SQL'.padEnd(wc)} | ok`,
      `${'-'.repeat(wa)}-|-${'-'.repeat(wb)}-|-${'-'.repeat(wc)}-|---`,
      ...rs.map((r) => `${r.indicador.padEnd(wa)} | ${r.servico.padEnd(wb)} | ${r.sql.padEnd(wc)} | ${r.ok ? 'ok' : 'DIVERGE'}`),
    ];
  };
  const bad12 = paineisRows.filter((r) => !r.ok).length;
  const text12 = [
    `Conferência da área de análise /paineis (Etapa 12) — banco ${demoDatabaseName(url)} — ${new Date().toISOString()}`,
    '',
    ...t(paineisRows),
    '',
    bad12 === 0 ? `Todos os ${paineisRows.length} indicadores da Etapa 12 batem.` : `${bad12} de ${paineisRows.length} indicadores da Etapa 12 divergem.`,
  ].join('\n');
  fs.writeFileSync('/tmp/demo-verify-etapa12.txt', `${text12}\n`);
  console.log(`\n${bad12 === 0 ? 'OK' : 'DIVERGÊNCIA'}: Etapa 12, ${paineisRows.length - bad12}/${paineisRows.length} indicadores batem (tabela em /tmp/demo-verify-etapa12.txt).`);
  if (bad > 0 || bad12 > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
