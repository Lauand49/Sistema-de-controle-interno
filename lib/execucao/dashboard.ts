/**
 * Painel de execução (tarefa 10.1; R10.1 a R10.8).
 *
 * - Contagens por Status_Geral e Valor_de_Projeto_Concluido: para todo Membro_Ativo, somente leitura.
 *   Quantidades por estado vêm de agregação no banco; "atrasado" é calculado com `deadlines.ts` (dia civil
 *   em America/Sao_Paulo) sobre os projetos abertos e sai de "aguardando"/"em andamento".
 * - Valor concluído: soma do `completedValue` congelado dos projetos CONCLUIDO cuja `completedAt` cai na janela
 *   de `periodWindow` (inclui valor 0.00). Cada projeto é uma linha, logo entra uma vez; cancelados ficam fora
 *   (nem o filtro de estado os admite). Não é faturamento nem pagamento, e não se mistura ao indicador de
 *   ganhos comerciais do Painel_de_Negocios.
 * - Detalhe (por unidade e por prazo): só entra com projetos para os quais `canViewProjectDetail` é verdadeiro.
 *   A hierarquia é lida na hora, escopada às unidades participantes dos projetos abertos, sem cache; qualquer
 *   falha lança `OrgUnavailableError` (503) para todos, inclusive Presidência e Vice (D-38, D-40).
 */
import type { Prisma } from '@prisma/client';
import { addDays, periodWindow, saoPauloDayKey, type Periodo } from '@/lib/dashboards/period';
import { effectiveDayKey, isLate, pausesAffecting, type PauseInterval } from '@/lib/execucao/deadlines';
import { computeStatusGeral, type ProjectStatus, type StatusGeral } from '@/lib/execucao/status';
import { forbidden } from '@/lib/api-error';
import { loadActorOrgForUnits } from '@/lib/org/load';
import type { PersonOrg } from '@/lib/org/types';
import {
  canViewProjectDetail,
  canViewProjectSummary,
  isGlobal,
  isProjectDirector,
  type Person,
} from '@/lib/permissions';

export type DashboardDb = Prisma.TransactionClient;

export const VALUE_INDICATOR_LABEL = 'Valor de projetos concluídos';
export const VALUE_INDICATOR_NOTE =
  'Soma do valor final negociado congelado na conclusão de cada projeto. Não representa faturamento emitido nem pagamento recebido e é separado dos ganhos comerciais do funil.';

export type StatusCounts = Record<StatusGeral, number>;

export interface DeadlineBuckets {
  atrasado: number;
  hoje: number;
  proximos7Dias: number;
  depois: number;
}

export interface UnitExecutionDTO {
  code: string;
  name: string;
  /** Etapas LIBERADA/INICIADA da unidade em projetos visíveis. */
  activeStages: number;
  /** Dessas, as com Prazo_Efetivo vencido. */
  lateStages: number;
}

export interface LateStageDTO {
  projectId: string;
  projectName: string;
  unit: { code: string; name: string };
  order: number;
  effectiveDueDate: string;
}

/** Pendência do cliente aberta (`endedAt` nulo) de um projeto aberto cujo detalhe o ator pode ver (R4.2). */
export interface ClientPendencyDTO {
  projectId: string;
  projectName: string;
  /** Unidade da etapa pausada pela pendência. */
  unit: { code: string; name: string };
  /** Início da pendência, ISO 8601. */
  startedAt: string;
  reason: string;
}

export interface ExecutionDetailDTO {
  byUnit: UnitExecutionDTO[];
  byDeadline: DeadlineBuckets;
  lateStages: LateStageDTO[];
  /** Mais antigas primeiro. */
  clientPendencies: ClientPendencyDTO[];
}

export interface ExecutionDashboardDTO {
  periodo: Periodo;
  window: { from: string | null; to: string };
  statusCounts: StatusCounts;
  total: number;
  completedValue: {
    label: string;
    note: string;
    /** Decimal com duas casas ("1500.00"); "0.00" sem projetos. */
    total: string;
    projects: number;
  };
  /** `null` para quem não tem acesso ao Detalhe_Operacional de nenhum projeto (campos ausentes, R10.6). */
  detail: ExecutionDetailDTO | null;
}

const openRowArgs = {
  where: { status: { in: ['AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO'] as ProjectStatus[] } },
  select: {
    id: true,
    status: true,
    generalDueDateCurrent: true,
    card: { select: { title: true } },
    stages: {
      orderBy: { order: 'asc' as const },
      select: {
        id: true,
        order: true,
        status: true,
        dueDateCurrent: true,
        unit: { select: { code: true, name: true } },
        team: { select: { userId: true } },
      },
    },
    pendencies: { select: { stageId: true, startedAt: true, endedAt: true, reason: true } },
  },
} satisfies Prisma.ProjectFindManyArgs;

type OpenRow = Prisma.ProjectGetPayload<typeof openRowArgs>;

interface Evaluated {
  row: OpenRow;
  generalEffective: string;
  generalLate: boolean;
  stages: Array<{
    id: string;
    order: number;
    status: string;
    unit: { code: string; name: string };
    effective: string;
    late: boolean;
  }>;
  statusGeral: StatusGeral;
}

function evaluate(row: OpenRow, now: Date): Evaluated {
  const todayKey = saoPauloDayKey(now);
  const orderOf = new Map(row.stages.map((s) => [s.id, s.order]));
  const pauses: PauseInterval[] = row.pendencies
    .filter((p) => orderOf.has(p.stageId))
    .map((p) => ({ startedAt: p.startedAt, endedAt: p.endedAt, stageOrder: orderOf.get(p.stageId)! }));
  const check = (due: Date, target: Parameters<typeof pausesAffecting>[0]) => {
    const affecting = pausesAffecting(target, pauses);
    const effective = effectiveDayKey(due, affecting, now);
    const open = affecting.some((p) => p.endedAt === null);
    return { effective, late: isLate(effective, open, todayKey) };
  };
  const general = check(row.generalDueDateCurrent, { kind: 'GENERAL' });
  const stages = row.stages.map((s) => {
    const r = check(s.dueDateCurrent, { kind: 'STAGE', order: s.order, completed: s.status === 'CONCLUIDA' });
    return { id: s.id, order: s.order, status: s.status, unit: s.unit, effective: r.effective, late: r.late };
  });
  const activeLate = stages.some((s) => (s.status === 'LIBERADA' || s.status === 'INICIADA') && s.late);
  return {
    row,
    generalEffective: general.effective,
    generalLate: general.late,
    stages,
    statusGeral: computeStatusGeral({ status: row.status, isLateOverall: general.late || activeLate }),
  };
}

const isActiveStage = (s: { status: string }) => s.status === 'LIBERADA' || s.status === 'INICIADA';

function bucketOf(effective: string, late: boolean, todayKey: string): keyof DeadlineBuckets {
  if (late) return 'atrasado';
  if (effective === todayKey) return 'hoje';
  return effective <= addDays(todayKey, 7) ? 'proximos7Dias' : 'depois';
}

/** Pendências do cliente abertas dos projetos visíveis, com a unidade da etapa pausada; mais antigas primeiro. */
function openClientPendencies(visible: readonly Evaluated[]): ClientPendencyDTO[] {
  const out: Array<ClientPendencyDTO & { t: number }> = [];
  for (const e of visible) {
    const unitOf = new Map(e.row.stages.map((s) => [s.id, s.unit]));
    for (const p of e.row.pendencies) {
      if (p.endedAt !== null) continue;
      const unit = unitOf.get(p.stageId);
      if (!unit) continue;
      out.push({
        projectId: e.row.id,
        projectName: e.row.card.title,
        unit: { code: unit.code, name: unit.name },
        startedAt: p.startedAt.toISOString(),
        reason: p.reason ?? '',
        t: p.startedAt.getTime(),
      });
    }
  }
  return out.sort((a, b) => a.t - b.t || a.projectName.localeCompare(b.projectName, 'pt-BR')).map(({ t: _t, ...dto }) => dto);
}

function toDecimal(value: { toFixed(digits: number): string } | null | undefined): string {
  return value === null || value === undefined ? '0.00' : value.toFixed(2);
}

export type LoadActorOrg = (
  db: DashboardDb,
  actor: Person & { id: string; status: string; globalRole: string | null },
  unitCodes: readonly string[],
) => Promise<Person>;

const defaultLoadActorOrg: LoadActorOrg = async (db, actor, unitCodes) => {
  const withOrg = await loadActorOrgForUnits(db, actor, unitCodes, { projectAuthority: true });
  return withOrg as unknown as Person & { org: PersonOrg };
};

export type OpenProjectRow = OpenRow;
export type EvaluatedOpenProject = Evaluated;

/**
 * Avalia os projetos abertos (prazos efetivos, etapas atrasadas) e filtra os que `actor` pode ver em detalhe.
 * A hierarquia é lida na hora, escopada às unidades participantes (sem cache; `OrgUnavailableError` se falhar,
 * inclusive para Presidência). Usado pelo painel de execução e pela Home.
 */
async function scopeOpenProjects(
  db: DashboardDb,
  actor: Person & { id: string; status: string; globalRole: string | null },
  openRows: readonly OpenRow[],
  now: Date,
  loadOrg: LoadActorOrg,
): Promise<{ evaluated: Evaluated[]; scoped: Person; visible: Evaluated[] }> {
  const evaluated = openRows.map((r) => evaluate(r, now));
  const unitCodes = Array.from(new Set(openRows.flatMap((r) => r.stages.map((s) => s.unit.code))));
  const scoped = await loadOrg(db, actor, unitCodes);
  const visible = evaluated.filter((e) =>
    canViewProjectDetail(scoped, {
      participatingUnitCodes: e.stages.map((s) => s.unit.code),
      activeTeamMemberIds: e.row.stages.flatMap((s) => s.team.map((m) => m.userId)),
    }),
  );
  return { evaluated, scoped, visible };
}

/** Projetos abertos com detalhe visível para `actor`; `hasDetailAccess` segue a mesma regra do `detail` do painel. */
export async function loadVisibleOpenProjects(
  db: DashboardDb,
  actor: Person & { id: string; status: string; globalRole: string | null },
  now: Date = new Date(),
  loadOrg: LoadActorOrg = defaultLoadActorOrg,
): Promise<{ visible: EvaluatedOpenProject[]; hasDetailAccess: boolean }> {
  const openRows = await db.project.findMany(openRowArgs);
  const { scoped, visible } = await scopeOpenProjects(db, actor, openRows, now, loadOrg);
  return { visible, hasDetailAccess: visible.length > 0 || isGlobal(scoped) || isProjectDirector(scoped) };
}

/**
 * Todos os projetos abertos avaliados (`all`, para indicadores agregados visíveis a todo membro ativo) e o subconjunto
 * cujo detalhe `actor` pode ver (`visible`). Mesma leitura e mesma regra de `getExecutionDashboard` e da Home; a
 * hierarquia é lida na hora e `OrgUnavailableError` sobe se falhar. Usado pela área de análise (/paineis).
 */
export async function loadOpenProjectsForPanels(
  db: DashboardDb,
  actor: Person & { id: string; status: string; globalRole: string | null },
  now: Date = new Date(),
  loadOrg: LoadActorOrg = defaultLoadActorOrg,
): Promise<{ all: EvaluatedOpenProject[]; visible: EvaluatedOpenProject[]; hasDetailAccess: boolean }> {
  const openRows = await db.project.findMany(openRowArgs);
  const { evaluated, scoped, visible } = await scopeOpenProjects(db, actor, openRows, now, loadOrg);
  return { all: evaluated, visible, hasDetailAccess: visible.length > 0 || isGlobal(scoped) || isProjectDirector(scoped) };
}

/** Etapa ativa (LIBERADA ou INICIADA); mesma regra usada pelo painel de execução. */
export const isActiveProjectStage = isActiveStage;

/** Etapa ativa (liberada ou iniciada) cujo Prazo_Efetivo venceu. */
export function hasLateActiveStage(e: EvaluatedOpenProject): boolean {
  return e.stages.some((s) => isActiveStage(s) && s.late);
}

/**
 * Monta o painel. `actor` não precisa trazer `org`: ele é carregado aqui, na hora, para as unidades participantes
 * dos projetos abertos (lança `OrgUnavailableError` se a leitura falhar).
 */
export async function getExecutionDashboard(
  db: DashboardDb,
  actor: Person & { id: string; status: string; globalRole: string | null },
  periodo: Periodo,
  now: Date = new Date(),
  loadOrg: LoadActorOrg = defaultLoadActorOrg,
): Promise<ExecutionDashboardDTO> {
  if (!canViewProjectSummary(actor)) throw forbidden('Sem acesso ao painel de execução.');
  const window = periodWindow(periodo, now);
  const todayKey = saoPauloDayKey(now);

  const completedAtFilter: Prisma.DateTimeNullableFilter = { lte: window.to };
  if (window.from) completedAtFilter.gte = window.from;

  const [grouped, openRows, completedAgg] = await Promise.all([
    db.project.groupBy({ by: ['status'], _count: { _all: true } }),
    db.project.findMany(openRowArgs),
    db.project.aggregate({
      where: { status: 'CONCLUIDO', completedAt: completedAtFilter },
      _sum: { completedValue: true },
      _count: { _all: true },
    }),
  ]);

  const byState = new Map<string, number>(grouped.map((g) => [g.status, g._count._all]));
  const { evaluated, scoped, visible } = await scopeOpenProjects(db, actor, openRows, now, loadOrg);
  const late = { AGUARDANDO_ALOCACAO: 0, EM_ANDAMENTO: 0 };
  for (const e of evaluated) if (e.statusGeral === 'atrasado') late[e.row.status as keyof typeof late] += 1;
  const aguardando = Math.max(0, (byState.get('AGUARDANDO_ALOCACAO') ?? 0) - late.AGUARDANDO_ALOCACAO);
  const andamento = Math.max(0, (byState.get('EM_ANDAMENTO') ?? 0) - late.EM_ANDAMENTO);
  const statusCounts: StatusCounts = {
    aguardando_alocacao: aguardando,
    em_andamento: andamento,
    atrasado: late.AGUARDANDO_ALOCACAO + late.EM_ANDAMENTO,
    concluido: byState.get('CONCLUIDO') ?? 0,
    cancelado: byState.get('CANCELADO') ?? 0,
  };
  const total = Object.values(statusCounts).reduce((a, b) => a + b, 0);

  let detail: ExecutionDetailDTO | null = null;
  if (visible.length > 0 || isGlobal(scoped) || isProjectDirector(scoped)) {
    const units = new Map<string, UnitExecutionDTO>();
    const byDeadline: DeadlineBuckets = { atrasado: 0, hoje: 0, proximos7Dias: 0, depois: 0 };
    const lateStages: LateStageDTO[] = [];
    for (const e of visible) {
      // Faixa do projeto: o prazo mais próximo entre o geral e as etapas ativas; atrasado se o Status_Geral é atrasado.
      const nearest = [e.generalEffective, ...e.stages.filter(isActiveStage).map((s) => s.effective)].sort()[0];
      byDeadline[bucketOf(nearest, e.statusGeral === 'atrasado', todayKey)] += 1;
      for (const s of e.stages) {
        if (!isActiveStage(s)) continue;
        const u = units.get(s.unit.code) ?? { code: s.unit.code, name: s.unit.name, activeStages: 0, lateStages: 0 };
        u.activeStages += 1;
        if (s.late) {
          u.lateStages += 1;
          lateStages.push({
            projectId: e.row.id,
            projectName: e.row.card.title,
            unit: { code: s.unit.code, name: s.unit.name },
            order: s.order,
            effectiveDueDate: s.effective,
          });
        }
        units.set(s.unit.code, u);
      }
    }
    lateStages.sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate));
    detail = {
      byUnit: Array.from(units.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      byDeadline,
      lateStages,
      clientPendencies: openClientPendencies(visible),
    };
  }

  return {
    periodo,
    window: { from: window.from ? window.from.toISOString() : null, to: window.to.toISOString() },
    statusCounts,
    total,
    completedValue: {
      label: VALUE_INDICATOR_LABEL,
      note: VALUE_INDICATOR_NOTE,
      total: toDecimal(completedAgg._sum.completedValue),
      projects: completedAgg._count._all,
    },
    detail,
  };
}
