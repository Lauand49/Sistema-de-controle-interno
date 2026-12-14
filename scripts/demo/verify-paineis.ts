/**
 * Conferência da área de análise `/paineis` (Etapa 12, tarefa 3.2). SOMENTE LEITURA, chamada por `verify.ts` (mesma
 * trava: `openDemoDb` só abre banco `*_test`).
 *
 * Para cada persona, chama os serviços reais (`buildNegociosPanel`, `cardsOf`, `buildProjetosPanel`, `listOf`,
 * `buildGeralPanel`) com os parâmetros de uma URL (`parseOr400`, como as rotas) e compara com FATOS lidos por SQL
 * (colunas cruas, dias civis de São Paulo calculados pelo Postgres) e agregados aqui, em TypeScript simples, a partir da
 * regra escrita na spec (não reaproveita nenhuma função de `lib/paineis` nem de `lib/execucao/deadlines`).
 */
import type { PrismaClient } from '@prisma/client';
import { demoId } from './lib';

export interface CheckRow {
  indicador: string;
  servico: string;
  sql: string;
  ok: boolean;
}

const DAY = (expr: string) => `to_char(((${expr}) AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`;
const fmt = (v: unknown): string => (v === null || v === undefined ? 'null' : typeof v === 'object' ? JSON.stringify(v) : String(v));

// ───────────────────────────── datas (dias civis AAAA-MM-DD) ─────────────────────────────
const toNum = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const addDays = (k: string, n: number) => new Date((toNum(k) + n) * 86_400_000).toISOString().slice(0, 10);
const diff = (a: string, b: string) => toNum(b) - toNum(a);
interface Range {
  de: string;
  ate: string;
}
const inR = (day: string | null, r: Range) => day !== null && day >= r.de && day <= r.ate;
const prevOf = (r: Range): Range => {
  const n = diff(r.de, r.ate) + 1;
  return { de: addDays(r.de, -n), ate: addDays(r.de, -1) };
};
/** Contagem por bucket: semanas de 7 dias a partir de `de` (último cortado) ou meses do calendário. */
function bucketCount(days: (string | null)[], r: Range, agrupar: 'semana' | 'mes'): number[] {
  if (agrupar === 'semana') {
    const out = Array.from({ length: Math.ceil((diff(r.de, r.ate) + 1) / 7) }, () => 0);
    for (const d of days) if (inR(d, r)) out[Math.floor(diff(r.de, d as string) / 7)] += 1;
    return out;
  }
  const months: string[] = [];
  for (let k = r.de; k <= r.ate; k = addDays(k, 1)) if (!months.includes(k.slice(0, 7))) months.push(k.slice(0, 7));
  const out = months.map(() => 0);
  for (const d of days) if (inR(d, r)) out[months.indexOf((d as string).slice(0, 7))] += 1;
  return out;
}
const agruparAuto = (r: Range): 'semana' | 'mes' => (diff(r.de, r.ate) + 1 <= 98 ? 'semana' : 'mes');
const sortedIds = (ids: string[]) => [...ids].sort().join(',');

// ───────────────────────────── fatos de Negócios (SQL cru) ─────────────────────────────
interface CardFact {
  id: string;
  phaseId: string;
  st: string;
  resp: string | null;
  cancelled: boolean;
  created: string;
  origin: string | null;
  wonDay: string | null;
  proposalDay: string | null;
  lostDay: string | null;
}
interface LeadFact {
  resp: string | null;
  created: string;
  origin: string | null;
}
interface PhaseFact {
  id: string;
  name: string;
  st: string;
}
interface NegFilters {
  resp?: string;
  etapa?: string;
  origem?: string;
}
async function loadNegocios(db: PrismaClient) {
  const lostPhases = `(SELECT x.id FROM "Phase" x JOIN "Pipe" y ON y.id = x."pipeId" JOIN "Unit" z ON z.id = y."unitId" WHERE z.code = 'NEGOCIOS' AND x."stageType" = 'PERDIDO')`;
  const cards = await db.$queryRawUnsafe<CardFact[]>(
    `SELECT c.id, c."phaseId" AS "phaseId", ph."stageType"::text AS st, c."assigneeId" AS resp, (c."cancelledAt" IS NOT NULL) AS cancelled,
       ${DAY('c."createdAt"')} AS created,
       (SELECT co.fonte::text FROM "ProspectLead" l JOIN "Company" co ON co.id = l."companyId" WHERE l."pipeCardId" = c.id LIMIT 1) AS origin,
       ${DAY(`(SELECT min(e."occurredAt") FROM "CommercialEvent" e WHERE e."cardId" = c.id AND e.type = 'CLOSED_WON')`)} AS "wonDay",
       ${DAY(`(SELECT min(e."occurredAt") FROM "CommercialEvent" e WHERE e."cardId" = c.id AND e.type = 'RP_CONCLUDED' AND (e."toPhaseId" IS NULL OR e."toPhaseId" NOT IN ${lostPhases}))`)} AS "proposalDay",
       ${DAY(`(SELECT max(e."occurredAt") FROM "CommercialEvent" e WHERE e."cardId" = c.id AND e.type = 'LOST')`)} AS "lostDay"
     FROM "Card" c JOIN "Phase" ph ON ph.id = c."phaseId" JOIN "Pipe" pi ON pi.id = ph."pipeId" JOIN "Unit" u ON u.id = pi."unitId"
     WHERE u.code = 'NEGOCIOS'`,
  );
  const leads = await db.$queryRawUnsafe<LeadFact[]>(
    `SELECT l."assignedTo" AS resp, ${DAY('l."createdAt"')} AS created, co.fonte::text AS origin
     FROM "ProspectLead" l LEFT JOIN "Company" co ON co.id = l."companyId" WHERE l.status <> 'RAW'`,
  );
  const phases = await db.$queryRawUnsafe<PhaseFact[]>(
    `SELECT ph.id, ph.name, ph."stageType"::text AS st FROM "Phase" ph JOIN "Pipe" pi ON pi.id = ph."pipeId" JOIN "Unit" u ON u.id = pi."unitId" WHERE u.code = 'NEGOCIOS' ORDER BY pi.name, ph."order"`,
  );
  return { cards, leads, phases };
}
type Neg = Awaited<ReturnType<typeof loadNegocios>>;
const SEM = 'SEM_ORIGEM';
const okCard = (c: CardFact, f: NegFilters) =>
  (f.resp === undefined || c.resp === f.resp) && (f.etapa === undefined || c.phaseId === f.etapa) && (f.origem === undefined || (c.origin ?? SEM) === f.origem);
type Serie = 'propostas' | 'ganhos' | 'perdas';
function seriesDay(c: CardFact, s: Serie): string | null {
  if (s === 'propostas') return c.proposalDay;
  if (s === 'ganhos') return c.st === 'GANHO' && !c.cancelled ? c.wonDay : null;
  return c.st === 'PERDIDO' ? c.lostDay : null;
}
const seriesCards = (n: Neg, s: Serie, f: NegFilters, r: Range) => n.cards.filter((c) => okCard(c, f) && inR(seriesDay(c, s), r));

export async function verifyPaineis(db: PrismaClient, banner: (s: string) => void): Promise<CheckRow[]> {
  const rows: CheckRow[] = [];
  const check = (indicador: string, servico: unknown, sql: unknown) => {
    const a = fmt(servico);
    const b = fmt(sql);
    rows.push({ indicador, servico: a.length > 90 ? `${a.slice(0, 87)}...` : a, sql: b.length > 90 ? `${b.slice(0, 87)}...` : b, ok: a === b });
  };
  const { prisma } = await import('@/lib/prisma');
  const { findUserDTO } = await import('@/lib/users');
  const { loadActorOrgForUnits } = await import('@/lib/org/load');
  const { allUnitCodes } = await import('@/lib/org/all-units');
  const { isGlobal, canViewPanelNegocios } = await import('@/lib/permissions');
  const { prismaHomeRepository } = await import('@/lib/home/repository');
  const { buildNegociosPanel } = await import('@/lib/paineis/negocios');
  const { cardsOf } = await import('@/lib/paineis/negocios-aggregate');
  const { loadNegociosRows } = await import('@/lib/paineis/negocios-repository');
  const { buildProjetosPanel } = await import('@/lib/paineis/projetos');
  const { listOf } = await import('@/lib/paineis/projetos-aggregate');
  const { loadProjetoRows } = await import('@/lib/paineis/projetos-repository');
  const { buildGeralPanel } = await import('@/lib/paineis/geral');
  const { parseOr400 } = await import('@/lib/paineis/route');
  const { saoPauloDayKey } = await import('@/lib/dashboards/period');
  type Person = import('@/lib/permissions').Person;

  const [{ today }] = await db.$queryRawUnsafe<{ today: string }[]>(`SELECT to_char((now() AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS today`);
  const now = new Date();
  banner(`Hoje (SQL, America/Sao_Paulo): ${today}; hoje (serviço): ${saoPauloDayKey(now)}`);
  const preset = (n: number): Range => ({ de: addDays(today, -(n - 1)), ate: today });
  const query = (view: 'negocios' | 'projetos' | 'geral', qs: string) => parseOr400(view, new Request(`http://local/?${qs}`), now);
  const neg = await loadNegocios(db);
  const phaseOf = (st: string) => neg.phases.find((p) => p.st === st)!.id;
  const idOf = (key: string) => demoId(`user:${key}`);

  // ── Pré-condições do fixture (Etapa 12): janelas sem evento comercial e uma pendência por projeto ──
  const evDays = await db.$queryRawUnsafe<{ d: string; n: bigint }[]>(
    `SELECT ${DAY('e."occurredAt"')} AS d, count(*) n FROM "CommercialEvent" e JOIN "Card" c ON c.id = e."cardId" WHERE c.title LIKE '[DEMO]%' GROUP BY 1`,
  );
  const evIn = (r: Range) => evDays.filter((e) => inR(e.d, r)).reduce((a, e) => a + Number(e.n), 0);
  check('pré-condição: eventos comerciais nos 7 dias recentes (hoje-6 a hoje)', evIn({ de: addDays(today, -6), ate: today }), 0);
  check('pré-condição: eventos comerciais em 13 dias do meio (hoje-22 a hoje-10)', evIn({ de: addDays(today, -22), ate: addDays(today, -10) }), 0);

  // ───────────────────────────── Negócios ─────────────────────────────
  const personas: [string, string][] = [
    ['Presidente', 'presidente'],
    ['Gerente de Negócios', 'gerente-negocios'],
    ['Assessor de Mídias', 'assessor-midias'],
    ['Diretoria', 'diretoria'],
  ];
  const actors: Record<string, Awaited<ReturnType<typeof findUserDTO>> & object> = {};
  for (const [, key] of personas) {
    const u = await findUserDTO(idOf(key));
    if (!u) throw new Error(`Persona ${key} ausente: rode scripts/demo/fixtures.ts antes.`);
    actors[key] = u;
  }
  const negActor = async (key: string) => (isGlobal(actors[key] as unknown as Person) ? actors[key] : await loadActorOrgForUnits(prisma, actors[key], ['NEGOCIOS'])) as unknown as Person;

  for (const [label, key] of personas) {
    const p = `[${label}]`;
    const actor = await negActor(key);
    const [{ n: member }] = await db.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT (SELECT count(*) FROM "User" u WHERE u.id = $1 AND (u."globalRole" IS NOT NULL OR u."departmentId" IN (SELECT id FROM "Unit" WHERE code = 'NEGOCIOS')))
            + (SELECT count(*) FROM "SectorMember" s JOIN "Unit" un ON un.id = s."unitId" WHERE s."userId" = $1 AND un.code = 'NEGOCIOS') AS n`,
      idOf(key),
    );
    const seesNeg = Number(member) > 0;
    check(`${p} Negócios: acesso à visão (canViewPanelNegocios × vínculo ou cargo global)`, canViewPanelNegocios(actor), seesNeg);

    // Visão Geral: a chave comercial só existe para quem vê Negócios.
    const codes = isGlobal(actors[key] as unknown as Person) ? [] : await allUnitCodes();
    const geralActor = (isGlobal(actors[key] as unknown as Person) ? actors[key] : await loadActorOrgForUnits(prisma, actors[key], codes)) as unknown as Person & typeof actors[string];
    const { rows: gRows, open: gOpen } = await loadProjetoRows(prisma, actors[key] as unknown as Person & typeof actors[string], now, { closedVisibility: false });
    const geral = await buildGeralPanel({ repo: prismaHomeRepository(prisma), db: prisma, actor: geralActor, allUnitCodes: codes, window: query('geral', 'periodo=30d').window, now, projects: gOpen, rows: gRows });
    check(`${p} Geral: tem a chave comercial`, 'commercial' in geral, seesNeg);
    const negItems = geral.attention.items.some((i) => i.kind === 'PROPOSTA_PENDENTE' || i.kind === 'REUNIAO_PROXIMA');
    check(`${p} Geral: itens de Negócios em "Atenção agora" (proposta/reunião)`, negItems, seesNeg);
    if (!seesNeg) {
      const text = JSON.stringify(geral);
      check(`${p} Geral: nenhum campo comercial na resposta (ganhos/propostas/perdas)`, /"ganhos"|"propostas"|"perdas"|"commercial"|Ganho comercial/.test(text), false);
      continue;
    }

    const rowsN = await loadNegociosRows(prisma, await prismaHomeRepository(prisma).commercialAggregates());
    const scenarios: [string, string, Range, NegFilters, 'semana' | 'mes', boolean][] = [
      ['30d comparar', 'periodo=30d&comparar=1', preset(30), {}, 'semana', true],
      ['90d semana', 'periodo=90d', preset(90), {}, 'semana', false],
      ['90d mês', 'periodo=90d&agrupar=mes', preset(90), {}, 'mes', false],
      ['30d resp=assessor 1', `periodo=30d&comparar=1&resp=${idOf('assessor-negocios-1')}`, preset(30), { resp: idOf('assessor-negocios-1') }, 'semana', true],
      ['90d etapa=Ganho', `periodo=90d&etapa=${phaseOf('GANHO')}`, preset(90), { etapa: phaseOf('GANHO') }, 'semana', false],
      ['90d origem=GOOGLE', 'periodo=90d&origem=GOOGLE', preset(90), { origem: 'GOOGLE' }, 'semana', false],
      ['90d origem=SEM_ORIGEM e resp=gerente', `periodo=90d&origem=SEM_ORIGEM&resp=${idOf('gerente-negocios')}`, preset(90), { origem: SEM, resp: idOf('gerente-negocios') }, 'semana', false],
    ];
    for (const [name, qs, range, f, agrupar, comparar] of scenarios) {
      const s = `${p} Negócios [${name}]`;
      const { query: q, window } = query('negocios', qs);
      if (q.view !== 'negocios') throw new Error('unreachable');
      const dto = buildNegociosPanel({ rows: rowsN, filters: q.filters, window });
      check(`${s}: período (de, ate)`, [dto.period.de, dto.period.ate], [range.de, range.ate]);
      const ind = (k: string) => dto.indicators.find((i) => i.key === k)!;
      const prev = prevOf(range);
      for (const [k, ser] of [['propostasConcluidas', 'propostas'], ['ganhos', 'ganhos'], ['perdas', 'perdas']] as const) {
        check(`${s}: ${k} (total)`, ind(k).value, seriesCards(neg, ser, f, range).length);
        if (comparar) check(`${s}: ${k} (período anterior)`, ind(k).previous, seriesCards(neg, ser, f, prev).length);
        const series = dto.groupedSeries.buckets.map((b) => b[ser]);
        check(`${s}: ${ser} por ${agrupar === 'semana' ? 'semana' : 'mês'} (série)`, series, bucketCount(neg.cards.filter((c) => okCard(c, f)).map((c) => seriesDay(c, ser)), range, agrupar));
        check(`${s}: ${ser} soma da série = total`, series.reduce((a, b) => a + b, 0), dto.groupedSeries.totals[ser]);
      }
      const open = neg.cards.filter((c) => !c.cancelled && okCard(c, f));
      check(`${s}: propostas em aberto`, ind('propostasAbertas').value, open.filter((c) => c.st === 'RP').length);
      check(`${s}: pipeline por etapa (contagens)`, dto.pipelineByPhase.phases.map((ph) => ph.count), neg.phases.map((ph) => open.filter((c) => c.phaseId === ph.id).length));
      const leads = neg.leads.filter((l) => inR(l.created, range) && (f.resp === undefined || l.resp === f.resp) && (f.origem === undefined || (l.origin ?? SEM) === f.origem));
      const tally = (keyOf: (l: LeadFact) => string) => {
        const m = new Map<string, number>();
        for (const l of leads) m.set(keyOf(l), (m.get(keyOf(l)) ?? 0) + 1);
        return [...m].map(([k, n]) => `${k}:${n}`).sort();
      };
      check(`${s}: leads por origem`, dto.leadsByOrigin ? dto.leadsByOrigin.items.map((i) => `${i.key}:${i.count}`).sort() : null, neg.leads.some((l) => l.origin) ? tally((l) => l.origin ?? SEM) : null);
      check(`${s}: leads por responsável`, dto.leadsByAssignee.items.map((i) => `${i.key}:${i.count}`).sort(), tally((l) => l.resp ?? ''));
      const cohort = neg.cards.filter((c) => inR(c.created, range) && okCard(c, f));
      check(`${s}: conversão (ganhos da coorte / cards da coorte)`, dto.conversion ? [dto.conversion.numerator, dto.conversion.denominator] : null, cohort.length === 0 ? null : [cohort.filter((c) => c.st === 'GANHO' && !c.cancelled && c.wonDay !== null).length, cohort.length]);
    }

    // Listas (detalhe de gráfico): clique em série/bucket, em etapa e filtros.
    const peak = (ser: Serie, r: Range) => {
      const counts = bucketCount(neg.cards.map((c) => seriesDay(c, ser)), r, 'semana');
      return counts.indexOf(Math.max(...counts));
    };
    const r90 = preset(90);
    const r30 = preset(30);
    const bucketStart = (r: Range, i: number) => addDays(r.de, 7 * i);
    const bucketRange = (r: Range, i: number): Range => ({ de: bucketStart(r, i), ate: addDays(bucketStart(r, i), 6) > r.ate ? r.ate : addDays(bucketStart(r, i), 6) });
    const pg = peak('ganhos', r90);
    const pp = peak('propostas', r90);
    const lists: [string, string, Range, string[]][] = [];
    const idsOfSeries = (ser: Serie, f: NegFilters, r: Range) => seriesCards(neg, ser, f, r).map((c) => c.id);
    const respA1 = idOf('assessor-negocios-1');
    lists.push([`série ganhos, semana de maior volume (${bucketStart(r90, pg)})`, `periodo=90d&serie=ganhos&bucket=${bucketStart(r90, pg)}`, r90, idsOfSeries('ganhos', {}, bucketRange(r90, pg))]);
    lists.push([`série propostas, semana de maior volume (${bucketStart(r90, pp)})`, `periodo=90d&serie=propostas&bucket=${bucketStart(r90, pp)}`, r90, idsOfSeries('propostas', {}, bucketRange(r90, pp))]);
    lists.push(['série perdas (período inteiro)', 'periodo=90d&serie=perdas', r90, idsOfSeries('perdas', {}, r90)]);
    lists.push(['série ganhos, 30d, resp=assessor 1', `periodo=30d&serie=ganhos&resp=${respA1}`, r30, idsOfSeries('ganhos', { resp: respA1 }, r30)]);
    lists.push(['semana de maior volume sem série (grupo de colunas)', `periodo=90d&bucket=${bucketStart(r90, pg)}`, r90, (['propostas', 'ganhos', 'perdas'] as Serie[]).flatMap((s) => idsOfSeries(s, {}, bucketRange(r90, pg)))]);
    const openCards = (f: NegFilters, fase?: string) => neg.cards.filter((c) => !c.cancelled && okCard(c, f) && (fase === undefined || c.phaseId === fase)).map((c) => c.id);
    lists.push(['clique na etapa Proposta (pipeline)', `periodo=30d&fase=${phaseOf('RP')}`, r30, openCards({}, phaseOf('RP'))]);
    lists.push(['clique na etapa Ganho + origem=GOOGLE', `periodo=90d&fase=${phaseOf('GANHO')}&origem=GOOGLE`, r90, openCards({ origem: 'GOOGLE' }, phaseOf('GANHO'))]);
    lists.push(['filtro etapa=Perdido + resp=assessor 3', `periodo=90d&etapa=${phaseOf('PERDIDO')}&resp=${idOf('assessor-negocios-3')}`, r90, openCards({ etapa: phaseOf('PERDIDO'), resp: idOf('assessor-negocios-3') })]);
    lists.push(['sem seleção, origem=SEM_ORIGEM', 'periodo=30d&origem=SEM_ORIGEM', r30, openCards({ origem: SEM })]);
    for (const [name, qs, , expected] of lists) {
      const { query: q, window } = query('negocios', qs);
      if (q.view !== 'negocios') throw new Error('unreachable');
      const items = cardsOf(rowsN, q.filters, window);
      check(`${p} Negócios lista [${name}]: total`, items.length, expected.length);
      check(`${p} Negócios lista [${name}]: cards`, sortedIds(items.map((i) => i.id)), sortedIds(expected));
    }
  }

  // ───────────────────────────── Projetos ─────────────────────────────
  interface StageFact { projectId: string; order: number; status: string; unit: string; due: string }
  interface ProjFact { id: string; status: string; completed: string | null; general: string; value: string | null }
  const projs = await db.$queryRawUnsafe<ProjFact[]>(`SELECT pr.id, pr.status::text AS status, ${DAY('pr."completedAt"')} AS completed, pr."generalDueDateCurrent"::date::text AS general, pr."completedValue"::text AS value FROM "Project" pr`);
  const stages = await db.$queryRawUnsafe<StageFact[]>(`SELECT s."projectId" AS "projectId", s."order", s.status::text AS status, u.code AS unit, s."dueDateCurrent"::date::text AS due FROM "ProjectStage" s JOIN "Unit" u ON u.id = s."unitId"`);
  const team = await db.$queryRawUnsafe<{ projectId: string; userId: string }[]>(`SELECT s."projectId" AS "projectId", m."userId" AS "userId" FROM "ProjectStageMember" m JOIN "ProjectStage" s ON s.id = m."stageId"`);
  const pend = await db.$queryRawUnsafe<{ projectId: string; order: number; start: string; open: boolean }[]>(
    `SELECT cp."projectId" AS "projectId", s."order", ${DAY('cp."startedAt"')} AS start, (cp."endedAt" IS NULL) AS open FROM "ClientPendency" cp JOIN "ProjectStage" s ON s.id = cp."stageId"`,
  );
  const OPEN = ['AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO'];
  const closedPendInOpen = pend.filter((x) => !x.open && OPEN.includes(projs.find((pr) => pr.id === x.projectId)?.status ?? '')).length;
  check('pré-condição: pendências encerradas em projetos abertos', closedPendInOpen, 0);
  const maxPend = Math.max(0, ...projs.filter((pr) => OPEN.includes(pr.status)).map((pr) => pend.filter((x) => x.projectId === pr.id && x.open).length));
  check('pré-condição: no máximo 1 pendência aberta por projeto (a união de pausas é trivial)', maxPend <= 1, true);

  type Sg = 'aguardando_alocacao' | 'em_andamento' | 'atrasado' | 'concluido' | 'cancelado';
  interface P {
    id: string;
    sg: Sg;
    group: string | null;
    completed: string | null;
    units: string[];
    teamIds: string[];
    stages: { order: number; unit: string; active: boolean; late: boolean }[];
    openPend: number;
    value: string | null;
  }
  /** Regras de prazo da spec de execução, reescritas sobre fatos crus (pausa aberta = dias de início até hoje). */
  const derive = (): P[] =>
    projs.map((pr) => {
      const st = stages.filter((s) => s.projectId === pr.id);
      const pauses = pend.filter((x) => x.projectId === pr.id && x.open);
      const paused = (maxOrder: number | null) => {
        const ps = pauses.filter((x) => maxOrder === null || x.order <= maxOrder);
        return Math.max(0, ...ps.map((x) => diff(x.start, today)), 0);
      };
      const active = st.filter((s) => s.status === 'LIBERADA' || s.status === 'INICIADA');
      const eff = (s: StageFact) => addDays(s.due, paused(s.order));
      const stageLate = (s: StageFact) => !pauses.some((x) => x.order <= s.order) && eff(s) < today;
      const gEff = addDays(pr.general, paused(null));
      const generalLate = pauses.length === 0 && gEff < today;
      const open = OPEN.includes(pr.status);
      const late = open && (generalLate || active.some(stageLate));
      const sg: Sg = pr.status === 'CANCELADO' ? 'cancelado' : pr.status === 'CONCLUIDO' ? 'concluido' : late ? 'atrasado' : pr.status === 'AGUARDANDO_ALOCACAO' ? 'aguardando_alocacao' : 'em_andamento';
      let group: string | null = null;
      if (open) {
        if (sg === 'atrasado') group = 'atrasado';
        else {
          const nearest = [gEff, ...active.map(eff)].sort()[0];
          group = nearest === today ? 'hoje' : nearest <= addDays(today, 7) ? '7d' : nearest <= addDays(today, 30) ? '30d' : 'depois';
        }
      }
      return {
        id: pr.id,
        sg,
        group,
        completed: pr.completed,
        units: [...new Set(st.map((s) => s.unit))],
        teamIds: team.filter((t) => t.projectId === pr.id).map((t) => t.userId),
        stages: active.map((s) => ({ order: s.order, unit: s.unit, active: true, late: open && stageLate(s) })),
        openPend: pauses.length,
        value: pr.value,
      };
    });
  const P_ALL = derive();
  const heldRoles = await db.$queryRawUnsafe<{ userId: string }[]>(`SELECT h."userId" AS "userId" FROM "OrgRoleHolder" h JOIN "OrgRole" r ON r.id = h."roleId" WHERE r.code = 'DIRETORIA_PROJETOS' AND h."revokedAt" IS NULL`);
  const managed = await db.$queryRawUnsafe<{ userId: string; code: string }[]>(`SELECT a."userId" AS "userId", u.code FROM "UnitManagerAssignment" a JOIN "Unit" u ON u.id = a."unitId"`);
  const globalIds = (await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "User" WHERE "globalRole" IS NOT NULL`)).map((u) => u.id);

  interface PF { setor?: string; situacao?: string; prazo?: string; etapas?: string; resp?: string }
  const projPersonas: [string, string][] = [...personas, ['Gerente de Tecnologia', 'gerente-tec']];
  for (const [label, key] of projPersonas) {
    const p = `[${label}]`;
    const uid = idOf(key);
    if (!actors[key]) {
      const u = await findUserDTO(uid);
      if (!u) throw new Error(`Persona ${key} ausente.`);
      actors[key] = u;
    }
    const seesAll = globalIds.includes(uid) || heldRoles.some((h) => h.userId === uid);
    const myUnits = managed.filter((m) => m.userId === uid).map((m) => m.code);
    const visible = (pr: P) => seesAll || pr.teamIds.includes(uid) || pr.units.some((u) => myUnits.includes(u));
    const match = (pr: P, f: PF, setorOnProject: boolean) =>
      (f.situacao === undefined || pr.sg === f.situacao) && (f.prazo === undefined || pr.group === f.prazo) && (f.resp === undefined || (visible(pr) && pr.teamIds.includes(f.resp))) && (!setorOnProject || f.setor === undefined || pr.units.includes(f.setor));
    const actor = actors[key] as unknown as Person & typeof actors[string];
    const scenarios: [string, string, Range, PF][] = [
      ['30d comparar', 'periodo=30d&comparar=1', preset(30), {}],
      ['90d (entregas por semana)', 'periodo=90d', preset(90), {}],
      ['120d (entregas por mês)', `periodo=custom&de=${addDays(today, -119)}&ate=${today}`, preset(120), {}],
      ['30d setor=TEC_SOFTWARE', 'periodo=30d&setor=TEC_SOFTWARE', preset(30), { setor: 'TEC_SOFTWARE' }],
      ['90d prazo=atrasado', 'periodo=90d&prazo=atrasado', preset(90), { prazo: 'atrasado' }],
      ['30d etapas=atrasada e setor=DADOS_INTELIGENCIA', 'periodo=30d&etapas=atrasada&setor=DADOS_INTELIGENCIA', preset(30), { etapas: 'atrasada', setor: 'DADOS_INTELIGENCIA' }],
      ['90d situacao=concluido', 'periodo=90d&situacao=concluido', preset(90), { situacao: 'concluido' }],
    ];
    for (const [name, qs, range, f] of scenarios) {
      const s = `${p} Projetos [${name}]`;
      const { query: q, window } = query('projetos', qs);
      if (q.view !== 'projetos') throw new Error('unreachable');
      const { rows: pRows, open } = await loadProjetoRows(prisma, actor, now, { closedVisibility: f.resp !== undefined });
      const dto = await buildProjetosPanel({ db: prisma, window, filters: q.filters, projects: open, rows: pRows, now });
      check(`${s}: período (de, ate)`, [dto.period.de, dto.period.ate], [range.de, range.ate]);
      // Etapas por setor (barras empilhadas): etapas ativas de projetos abertos.
      const stacked = new Map<string, [number, number]>();
      for (const pr of P_ALL) {
        if (pr.sg === 'concluido' || pr.sg === 'cancelado' || !match(pr, f, false)) continue;
        for (const st of pr.stages) {
          if (f.setor !== undefined && st.unit !== f.setor) continue;
          if (f.etapas === 'atrasada' && !st.late) continue;
          if (f.etapas === 'no_prazo' && st.late) continue;
          const cur = stacked.get(st.unit) ?? [0, 0];
          cur[st.late ? 1 : 0] += 1;
          stacked.set(st.unit, cur);
        }
      }
      check(`${s}: etapas ativas por setor (no prazo, atrasadas)`, dto.charts.stackedBySector.sectors.map((x) => `${x.code}:${x.noPrazo}/${x.atrasadas}`).sort(), [...stacked].map(([u, [a, b]]) => `${u}:${a}/${b}`).sort());
      const filtered = P_ALL.filter((pr) => match(pr, f, true));
      const groups = ['atrasado', 'hoje', '7d', '30d', 'depois'];
      check(`${s}: grupos de prazo (atrasado, hoje, 7d, 30d, depois)`, dto.charts.deadlineBuckets.groups.map((g) => g.count), groups.map((g) => filtered.filter((pr) => pr.group === g).length));
      check(`${s}: distribuição por situação`, dto.charts.statusDistribution.items.map((i) => i.count), (['aguardando_alocacao', 'em_andamento', 'atrasado', 'concluido', 'cancelado'] as Sg[]).map((g) => filtered.filter((pr) => pr.sg === g).length));
      const del = filtered.filter((pr) => pr.sg === 'concluido' && inR(pr.completed, range));
      const agr = agruparAuto(range);
      check(`${s}: entregas por ${agr === 'semana' ? 'semana' : 'mês'} (série)`, dto.charts.deliveriesSeries.buckets.map((b) => b.count), bucketCount(del.map((pr) => pr.completed), range, agr));
      check(`${s}: entregas (total)`, dto.charts.deliveriesSeries.total, del.length);
      const ind = (k: string) => dto.indicators.find((i) => i.key === k)!;
      check(`${s}: projetos ativos`, ind('projetosAtivos').value, filtered.filter((pr) => pr.group !== null).length);
      check(`${s}: projetos atrasados`, ind('projetosAtrasados').value, filtered.filter((pr) => pr.group === 'atrasado').length);
      check(`${s}: vencem em até 7 dias`, ind('vencimentosProximos').value, filtered.filter((pr) => pr.group === 'hoje' || pr.group === '7d').length);
      check(`${s}: entregues`, ind('projetosEntregues').value, del.length);
      if (window.previous) {
        check(`${s}: entregues no período anterior`, ind('projetosEntregues').previous, filtered.filter((pr) => pr.sg === 'concluido' && inR(pr.completed, prevOf(range))).length);
      }
      if (name === '30d comparar') {
        check(`${s}: situação geral (aguardando, andamento, atrasado, concluído, cancelado)`, [dto.statusCounts.aguardando_alocacao, dto.statusCounts.em_andamento, dto.statusCounts.atrasado, dto.statusCounts.concluido, dto.statusCounts.cancelado], (['aguardando_alocacao', 'em_andamento', 'atrasado', 'concluido', 'cancelado'] as Sg[]).map((g) => P_ALL.filter((pr) => pr.sg === g).length));
        const visOpen = P_ALL.filter((pr) => pr.group !== null && visible(pr));
        check(`${s}: detalhe (existe para quem vê algum projeto aberto)`, dto.detail !== null, seesAll || visOpen.length > 0);
        if (dto.detail) {
          check(`${s}: detalhe, etapas atrasadas dos projetos visíveis`, dto.detail.lateStages, visOpen.reduce((a, pr) => a + pr.stages.filter((st) => st.late).length, 0));
          check(`${s}: detalhe, pendências abertas dos projetos visíveis`, dto.detail.openClientPendencies, visOpen.reduce((a, pr) => a + pr.openPend, 0));
          const total = P_ALL.filter((pr) => pr.sg === 'concluido' && inR(pr.completed, range)).reduce((a, pr) => a + Math.round(Number(pr.value ?? 0) * 100), 0);
          check(`${s}: detalhe, valor de projetos concluídos`, dto.detail.completedValue.total, (total / 100).toFixed(2));
        }
      }
    }

    // Listas (detalhe): clique em setor/grupo de prazo/situação/bucket e filtro por pessoa.
    const r90 = preset(90);
    const bucketIdx = (() => {
      const c = bucketCount(P_ALL.filter((pr) => pr.sg === 'concluido').map((pr) => pr.completed), r90, 'semana');
      return c.indexOf(Math.max(...c));
    })();
    const bStart = addDays(r90.de, 7 * bucketIdx);
    const bEnd = addDays(bStart, 6) > r90.ate ? r90.ate : addDays(bStart, 6);
    type Entry = { id: string; key: string };
    const stageEntries = (f: PF): Entry[] =>
      P_ALL.filter((pr) => pr.sg !== 'concluido' && pr.sg !== 'cancelado' && match(pr, f, false)).flatMap((pr) =>
        pr.stages.filter((st) => (f.setor === undefined || st.unit === f.setor) && (f.etapas !== 'atrasada' || st.late) && (f.etapas !== 'no_prazo' || !st.late)).map((st) => ({ id: pr.id, key: `${pr.id}:${st.order}` })),
      );
    const projEntries = (f: PF, pick?: (pr: P) => boolean): Entry[] => P_ALL.filter((pr) => match(pr, f, true) && (pick ? pick(pr) : true)).map((pr) => ({ id: pr.id, key: pr.id }));
    const lists: [string, string, string, Entry[]][] = [
      ['clique na barra TEC_SOFTWARE atrasadas', 'periodo=30d&setor=TEC_SOFTWARE&etapas=atrasada', 'etapas', stageEntries({ setor: 'TEC_SOFTWARE', etapas: 'atrasada' })],
      ['clique na barra DADOS_INTELIGENCIA (todas as ativas)', 'periodo=30d&setor=DADOS_INTELIGENCIA', 'etapas', stageEntries({ setor: 'DADOS_INTELIGENCIA' })],
      ['clique no grupo de prazo 7d', 'periodo=30d&prazo=7d', 'prazo', projEntries({ prazo: '7d' })],
      ['clique no grupo atrasado + setor DESIGN_CONCEPCAO', 'periodo=30d&prazo=atrasado&setor=DESIGN_CONCEPCAO', 'prazo', projEntries({ prazo: 'atrasado', setor: 'DESIGN_CONCEPCAO' })],
      ['clique no grupo depois de 30 dias', 'periodo=30d&prazo=depois', 'prazo', projEntries({ prazo: 'depois' })],
      ['clique na situação em andamento', 'periodo=30d&situacao=em_andamento', 'status', projEntries({ situacao: 'em_andamento' })],
      ['clique na situação concluído', 'periodo=30d&situacao=concluido', 'status', projEntries({ situacao: 'concluido' })],
      ['clique na situação cancelado', 'periodo=30d&situacao=cancelado', 'status', projEntries({ situacao: 'cancelado' })],
      [`clique na semana de entregas ${bStart}`, `periodo=90d&bucket=${bStart}`, 'entregas', projEntries({}, (pr) => pr.sg === 'concluido' && inR(pr.completed, { de: bStart, ate: bEnd }))],
      ['entregas do período inteiro (90d)', 'periodo=90d', 'entregas', projEntries({}, (pr) => pr.sg === 'concluido' && inR(pr.completed, r90))],
      ['filtro pessoa na equipe (Membro de Tecnologia)', `periodo=30d&resp=${idOf('membro-tec')}`, 'status', projEntries({ resp: idOf('membro-tec') })],
      ['filtro pessoa na equipe (Membro de Dados 2) + etapas no prazo', `periodo=30d&resp=${idOf('membro-dados-2')}&etapas=no_prazo`, 'etapas', stageEntries({ resp: idOf('membro-dados-2'), etapas: 'no_prazo' })],
    ];
    for (const [name, qs, alvo, entries] of lists) {
      const { query: q, window } = query('projetos', qs.replace(/&bucket=[^&]*/, ''));
      if (q.view !== 'projetos') throw new Error('unreachable');
      const bucket = /bucket=([^&]*)/.exec(qs)?.[1];
      const { rows: pRows } = await loadProjetoRows(prisma, actor, now, { closedVisibility: true });
      const list = listOf(pRows, q.filters, alvo as 'etapas' | 'prazo' | 'status' | 'entregas', window, today, bucket);
      const vis = entries.filter((e) => visible(P_ALL.find((pr) => pr.id === e.id)!));
      check(`${p} Projetos lista [${name}]: total`, list.total, entries.length);
      check(`${p} Projetos lista [${name}]: hiddenCount`, list.hiddenCount, entries.length - vis.length);
      check(`${p} Projetos lista [${name}]: projetos visíveis`, sortedIds(list.items.map((i) => (i.stageOrder !== undefined ? `${i.projectId}:${i.stageOrder}` : i.projectId))), sortedIds(vis.map((e) => (alvo === 'etapas' ? e.key : e.id))));
    }
  }
  return rows;
}
