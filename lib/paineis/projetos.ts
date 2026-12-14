/**
 * Indicadores de projetos da área de análise (Visões Geral e Projetos).
 *
 * - Contagens agregadas (ativos, atrasados, grupos de prazo, entregues): para todo membro ativo, sobre TODOS os
 *   projetos abertos. Nenhum nome, valor ou link individual vai junto.
 * - Detalhe (etapas atrasadas, pendências do cliente, valor concluído): só com `canViewProjectDetail` em algum
 *   projeto (mesma regra de `lib/execucao/dashboard.ts`); sem isso a chave `detail` é `null`.
 * - "Atrasado" é o `statusGeral` calculado por `lib/execucao/deadlines.ts` (dia civil em America/Sao_Paulo).
 * - Entregue = projeto CONCLUIDO com `completedAt` dentro da janela (fechada nas duas pontas).
 */
import {
  addDays,
  saoPauloDayKey,
  type AnalysisWindow,
  type DayRange,
} from '@/lib/dashboards/period';
import {
  isActiveProjectStage,
  type DashboardDb,
  type EvaluatedOpenProject,
  VALUE_INDICATOR_LABEL,
  VALUE_INDICATOR_NOTE,
} from '@/lib/execucao/dashboard';
import type { Prazo, ProjetosFilters } from './params';
import {
  PRAZO_ORDER,
  appliedProjetosFilters,
  buildProjetosAnalysis,
  deliveryItems,
  openProjectRow,
  projectDeadlineGroup,
  type ProjetoRow,
  type ProjetosAnalysis,
} from './projetos-aggregate';
import { periodDTO } from './period-dto';
import {
  PRAZO_LABEL,
  type DeadlineGroupDTO,
  type IndicatorDTO,
  type ProjetosDTO,
  type ProjetosDetailDTO,
} from './types';

export interface OpenProjects {
  all: EvaluatedOpenProject[];
  visible: EvaluatedOpenProject[];
  hasDetailAccess: boolean;
}

export { PRAZO_ORDER };

/** Grupo de prazo do projeto: atrasado, ou o prazo mais próximo entre o geral e as etapas ativas (regra do agregador). */
export function deadlineGroupOf(e: EvaluatedOpenProject, todayKey: string): Prazo {
  return projectDeadlineGroup(openProjectRow(e, true), todayKey) ?? 'depois';
}

export function deadlineGroups(all: readonly EvaluatedOpenProject[], todayKey: string): DeadlineGroupDTO[] {
  const counts = new Map<Prazo, number>(PRAZO_ORDER.map((k) => [k, 0]));
  for (const e of all) {
    const key = deadlineGroupOf(e, todayKey);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return PRAZO_ORDER.map((key) => ({ key, label: PRAZO_LABEL[key], count: counts.get(key) ?? 0 }));
}

/** Projetos abertos por situação, já com "atrasado" separado. */
export function openStatusCounts(all: readonly EvaluatedOpenProject[]) {
  const out = { aguardando_alocacao: 0, em_andamento: 0, atrasado: 0 };
  for (const e of all) {
    if (e.statusGeral === 'atrasado') out.atrasado += 1;
    else if (e.statusGeral === 'aguardando_alocacao') out.aguardando_alocacao += 1;
    else out.em_andamento += 1;
  }
  return out;
}

type ProjectCountDb = Pick<DashboardDb, 'project'>;

function deliveredWhere(range: DayRange) {
  return { status: 'CONCLUIDO' as const, completedAt: { gte: range.from, lte: range.to } };
}

export async function countDelivered(db: ProjectCountDb, range: DayRange): Promise<number> {
  return db.project.count({ where: deliveredWhere(range) });
}

async function completedValue(db: ProjectCountDb, range: DayRange) {
  const agg = await db.project.aggregate({
    where: deliveredWhere(range),
    _sum: { completedValue: true },
    _count: { _all: true },
  });
  const total = agg._sum.completedValue;
  return { total: total ? total.toFixed(2) : '0.00', projects: agg._count._all };
}

/** Indicadores de projetos do topo, comuns às Visões Geral e Projetos. */
export async function projectTopIndicators(
  db: ProjectCountDb,
  window: AnalysisWindow,
  all: readonly EvaluatedOpenProject[],
  now: Date,
): Promise<{ indicators: IndicatorDTO[]; deadlines: DeadlineGroupDTO[] }> {
  const todayKey = saoPauloDayKey(now);
  const deadlines = deadlineGroups(all, todayKey);
  const [delivered, deliveredBefore] = await Promise.all([
    countDelivered(db, window),
    window.previous ? countDelivered(db, window.previous) : Promise.resolve(undefined),
  ]);
  const count = (k: Prazo) => deadlines.find((g) => g.key === k)?.count ?? 0;
  const indicators: IndicatorDTO[] = [
    { key: 'projetosAtivos', label: 'Projetos ativos', value: all.length, scope: 'ATUAL' },
    { key: 'projetosAtrasados', label: 'Projetos atrasados', value: count('atrasado'), scope: 'ATUAL' },
    {
      key: 'projetosEntregues',
      label: 'Projetos entregues',
      value: delivered,
      scope: 'PERIODO',
      ...(deliveredBefore === undefined ? {} : { previous: deliveredBefore }),
    },
    {
      key: 'vencimentosProximos',
      label: 'Vencem em até 7 dias',
      value: count('hoje') + count('7d'),
      scope: 'ATUAL',
    },
  ];
  return { indicators, deadlines };
}

function detailOf(
  visible: readonly EvaluatedOpenProject[],
  value: { total: string; projects: number },
  previousTotal: string | undefined,
): ProjetosDetailDTO {
  let lateStages = 0;
  let openClientPendencies = 0;
  for (const e of visible) {
    lateStages += e.stages.filter((s) => isActiveProjectStage(s) && s.late).length;
    const stageIds = new Set(e.row.stages.map((s) => s.id));
    openClientPendencies += e.row.pendencies.filter((p) => p.endedAt === null && stageIds.has(p.stageId)).length;
  }
  return {
    scope: 'ATUAL',
    lateStages,
    openClientPendencies,
    completedValue: {
      label: VALUE_INDICATOR_LABEL,
      note: VALUE_INDICATOR_NOTE,
      total: value.total,
      projects: value.projects,
      scope: 'PERIODO',
      ...(previousTotal === undefined ? {} : { previousTotal }),
    },
  };
}

/**
 * Visão Projetos. Os indicadores do topo e os gráficos saem do MESMO agregador (`projetos-aggregate.ts`) e respeitam
 * os filtros (setor, situação, prazo, resp, etapas). `statusCounts` e `detail` seguem sem filtro (foto geral e valores
 * dos projetos que a pessoa pode ver). `appliedFilters` lista os filtros que alteraram os gráficos.
 */
export async function buildProjetosPanel(input: {
  db: DashboardDb;
  window: AnalysisWindow;
  filters: ProjetosFilters;
  projects: OpenProjects;
  rows: readonly ProjetoRow[];
  now: Date;
}): Promise<ProjetosDTO> {
  const { db, window, projects, rows, filters, now } = input;
  const todayKey = saoPauloDayKey(now);
  const [grouped, value, valueBefore] = await Promise.all([
    db.project.groupBy({ by: ['status'], where: { status: { in: ['CONCLUIDO', 'CANCELADO'] } }, _count: { _all: true } }),
    projects.hasDetailAccess ? completedValue(db, window) : Promise.resolve(null),
    projects.hasDetailAccess && window.previous ? completedValue(db, window.previous) : Promise.resolve(null),
  ]);
  const charts: ProjetosAnalysis = buildProjetosAnalysis(rows, filters, window, todayKey);
  const count = (k: Prazo) => charts.deadlineBuckets.groups.find((g) => g.key === k)?.count ?? 0;
  const deliveredBefore = window.previous ? deliveryItems(rows, filters, window.previous, todayKey).length : undefined;
  const indicators: IndicatorDTO[] = [
    { key: 'projetosAtivos', label: 'Projetos ativos', value: charts.deadlineBuckets.total, scope: 'ATUAL' },
    { key: 'projetosAtrasados', label: 'Projetos atrasados', value: count('atrasado'), scope: 'ATUAL' },
    {
      key: 'projetosEntregues',
      label: 'Projetos entregues',
      value: charts.deliveriesSeries.total,
      scope: 'PERIODO',
      ...(deliveredBefore === undefined ? {} : { previous: deliveredBefore }),
    },
    { key: 'vencimentosProximos', label: 'Vencem em até 7 dias', value: count('hoje') + count('7d'), scope: 'ATUAL' },
  ];
  const byState = new Map<string, number>((grouped ?? []).map((g) => [g.status, g._count._all]));
  const open = openStatusCounts(projects.all);
  const sectors = new Map<string, string>();
  for (const p of rows) for (const s of p.stages) sectors.set(s.unitCode, s.unitName);
  return {
    view: 'projetos',
    period: periodDTO(window),
    indicators,
    deadlines: { scope: 'ATUAL', groups: charts.deadlineBuckets.groups },
    statusCounts: {
      scope: 'ATUAL',
      ...open,
      concluido: byState.get('CONCLUIDO') ?? 0,
      cancelado: byState.get('CANCELADO') ?? 0,
    },
    charts,
    filterOptions: {
      setores: Array.from(sectors, ([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    },
    detail: value ? detailOf(projects.visible, value, valueBefore?.total) : null,
    filters,
    appliedFilters: appliedProjetosFilters(filters),
  };
}
