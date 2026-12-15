/**
 * Agregador da Visão Projetos (Etapa 12; puro: recebe linhas de projetos e etapas já avaliadas).
 *
 * Cada gráfico tem UMA função de itens (`stackedItems`, `deadlineItems`, `statusItems`, `deliveryItems`); o gráfico agrupa
 * esses itens, o total é a contagem deles e a lista (`listOf`) devolve os mesmos itens (Property 1). Os três gráficos de
 * Situação atual não recebem janela de datas (Property 2); só `deliveriesSeries` usa o período.
 *
 * Regras:
 * - Atrasado é o `statusGeral` calculado por `lib/execucao/deadlines.ts` (dia civil de São Paulo); a etapa é atrasada
 *   pela mesma regra (`late`). Nada aqui recalcula prazo.
 * - Grupo de prazo do projeto aberto: atrasado, ou o prazo mais próximo entre o geral e as etapas ativas.
 * - `setor` num projeto = o projeto tem alguma etapa daquela unidade; numa etapa = a unidade executora da etapa.
 * - `resp` = pessoa na equipe de alguma etapa (não existe "responsável do projeto" no schema). Só casa com projeto cujo
 *   detalhe a pessoa que consulta pode ver (`visible`), para o filtro não revelar quem está em projeto restrito.
 * - Concluídos e cancelados não têm grupo de prazo: o filtro `prazo` os exclui. `etapas` só vale para a lista de etapas.
 * - Quem não pode ver o detalhe do projeto recebe a contagem (`hiddenCount`), nunca nome, valor ou link.
 */
import { addDays, inWindow, toPeriodWindow, type DayRange } from '@/lib/dashboards/period';
import type { EvaluatedOpenProject } from '@/lib/execucao/dashboard';
import type { StatusGeral } from '@/lib/execucao/status';
import { PRAZO_LABEL } from './types';
import { autoAgrupar, bucketIndexOfInstant, buildBuckets, type TimeBucket } from './buckets';
import { ETAPAS_VALUES, type Agrupar, type EtapasSituacao, type Prazo, type ProjetosFilters } from './params';

export const PRAZO_ORDER: readonly Prazo[] = ['atrasado', 'hoje', '7d', '30d', 'depois'];
export const STATUS_ORDER: readonly StatusGeral[] = ['aguardando_alocacao', 'em_andamento', 'atrasado', 'concluido', 'cancelado'];
export const STATUS_LABEL: Record<StatusGeral, string> = {
  aguardando_alocacao: 'Aguardando alocação',
  em_andamento: 'Em andamento',
  atrasado: 'Atrasado',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};
export { ETAPAS_VALUES };
export type { EtapasSituacao };
export const ALVO_VALUES = ['etapas', 'prazo', 'status', 'entregas'] as const;
export type Alvo = (typeof ALVO_VALUES)[number];

export interface ProjetoStageRow {
  order: number;
  /** LIBERADA, INICIADA, CONCLUIDA etc. */
  status: string;
  unitCode: string;
  unitName: string;
  /** Prazo_Efetivo (AAAA-MM-DD); `null` em projeto encerrado. */
  effective: string | null;
  late: boolean;
  teamUserIds: readonly string[];
}
export interface ProjetoRow {
  id: string;
  name: string;
  statusGeral: StatusGeral;
  completedAt: Date | null;
  generalEffective: string | null;
  stages: readonly ProjetoStageRow[];
  /** A pessoa que consulta pode ver o detalhe (`canViewProjectDetail`). */
  visible: boolean;
}
export type ProjetosRecorte = ProjetosFilters;

const isActive = (s: { status: string }) => s.status === 'LIBERADA' || s.status === 'INICIADA';
const isClosed = (p: { statusGeral: StatusGeral }) => p.statusGeral === 'concluido' || p.statusGeral === 'cancelado';

export function openProjectRow(e: EvaluatedOpenProject, visible: boolean): ProjetoRow {
  return {
    id: e.row.id,
    name: e.row.card.title,
    statusGeral: e.statusGeral,
    completedAt: null,
    generalEffective: e.generalEffective,
    visible,
    stages: e.stages.map((s) => ({
      order: s.order,
      status: s.status,
      unitCode: s.unit.code,
      unitName: s.unit.name,
      effective: s.effective,
      late: s.late,
      teamUserIds: e.row.stages.find((r) => r.id === s.id)?.team.map((m) => m.userId) ?? [],
    })),
  };
}

/** Grupo de prazo de um projeto aberto; `null` para concluído/cancelado. */
export function projectDeadlineGroup(p: ProjetoRow, todayKey: string): Prazo | null {
  if (isClosed(p)) return null;
  if (p.statusGeral === 'atrasado') return 'atrasado';
  const nearest = [p.generalEffective, ...p.stages.filter(isActive).map((s) => s.effective)]
    .filter((d): d is string => d !== null)
    .sort()[0];
  if (nearest === undefined) return 'depois';
  if (nearest === todayKey) return 'hoje';
  if (nearest <= addDays(todayKey, 7)) return '7d';
  if (nearest <= addDays(todayKey, 30)) return '30d';
  return 'depois';
}

function matchesProject(p: ProjetoRow, r: ProjetosRecorte, todayKey: string, opts: { setor: boolean }): boolean {
  if (r.situacao !== undefined && p.statusGeral !== r.situacao) return false;
  if (r.prazo !== undefined && projectDeadlineGroup(p, todayKey) !== r.prazo) return false;
  if (r.resp !== undefined && !(p.visible && p.stages.some((s) => s.teamUserIds.includes(r.resp as string)))) return false;
  if (opts.setor && r.setor !== undefined && !p.stages.some((s) => s.unitCode === r.setor)) return false;
  return true;
}

// ───────────────────────────── itens (a única fonte de cada gráfico) ─────────────────────────────
export interface StageItem {
  project: ProjetoRow;
  stage: ProjetoStageRow;
}
export function stackedItems(rows: readonly ProjetoRow[], r: ProjetosRecorte, todayKey: string): StageItem[] {
  const out: StageItem[] = [];
  for (const p of rows) {
    if (isClosed(p) || !matchesProject(p, r, todayKey, { setor: false })) continue;
    for (const s of p.stages) {
      if (!isActive(s)) continue;
      if (r.setor !== undefined && s.unitCode !== r.setor) continue;
      if (r.etapas === 'atrasada' && !s.late) continue;
      if (r.etapas === 'no_prazo' && s.late) continue;
      out.push({ project: p, stage: s });
    }
  }
  return out;
}
export function deadlineItems(rows: readonly ProjetoRow[], r: ProjetosRecorte, todayKey: string): Array<{ project: ProjetoRow; group: Prazo }> {
  const out: Array<{ project: ProjetoRow; group: Prazo }> = [];
  for (const p of rows) {
    const group = projectDeadlineGroup(p, todayKey);
    if (group === null || !matchesProject(p, r, todayKey, { setor: true })) continue;
    out.push({ project: p, group });
  }
  return out;
}
export function statusItems(rows: readonly ProjetoRow[], r: ProjetosRecorte, todayKey: string): ProjetoRow[] {
  return rows.filter((p) => matchesProject(p, r, todayKey, { setor: true }));
}
export function deliveryItems(rows: readonly ProjetoRow[], r: ProjetosRecorte, range: DayRange, todayKey: string): ProjetoRow[] {
  const period = toPeriodWindow(range);
  return rows.filter(
    (p) =>
      p.statusGeral === 'concluido' &&
      p.completedAt !== null &&
      inWindow(p.completedAt, period) &&
      matchesProject(p, r, todayKey, { setor: true }),
  );
}

// ───────────────────────────── gráficos ─────────────────────────────
export interface StackedSectorDTO {
  code: string;
  name: string;
  noPrazo: number;
  atrasadas: number;
}
export interface StackedDTO {
  scope: 'ATUAL';
  sectors: StackedSectorDTO[];
  totals: { noPrazo: number; atrasadas: number; total: number };
}
export interface CountItemDTO<K extends string = string> {
  key: K;
  label: string;
  count: number;
}
export interface DeadlineBucketsDTO {
  scope: 'ATUAL';
  groups: CountItemDTO<Prazo>[];
  total: number;
}
export interface StatusDistributionDTO {
  scope: 'ATUAL';
  items: CountItemDTO<StatusGeral>[];
  total: number;
}
export interface DeliveriesBucketDTO extends TimeBucket {
  count: number;
}
export interface DeliveriesSeriesDTO {
  scope: 'PERIODO';
  agrupar: Agrupar;
  buckets: DeliveriesBucketDTO[];
  total: number;
}
export interface ProjetosAnalysis {
  stackedBySector: StackedDTO;
  deadlineBuckets: DeadlineBucketsDTO;
  statusDistribution: StatusDistributionDTO;
  deliveriesSeries: DeliveriesSeriesDTO;
}

export function stackedBySector(rows: readonly ProjetoRow[], r: ProjetosRecorte, todayKey: string): StackedDTO {
  const bySector = new Map<string, StackedSectorDTO>();
  let noPrazo = 0;
  let atrasadas = 0;
  for (const { stage } of stackedItems(rows, r, todayKey)) {
    const cur = bySector.get(stage.unitCode) ?? { code: stage.unitCode, name: stage.unitName, noPrazo: 0, atrasadas: 0 };
    if (stage.late) {
      cur.atrasadas += 1;
      atrasadas += 1;
    } else {
      cur.noPrazo += 1;
      noPrazo += 1;
    }
    bySector.set(stage.unitCode, cur);
  }
  return {
    scope: 'ATUAL',
    sectors: Array.from(bySector.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    totals: { noPrazo, atrasadas, total: noPrazo + atrasadas },
  };
}

export function deadlineBuckets(rows: readonly ProjetoRow[], r: ProjetosRecorte, todayKey: string): DeadlineBucketsDTO {
  const counts = new Map<Prazo, number>(PRAZO_ORDER.map((k) => [k, 0]));
  const items = deadlineItems(rows, r, todayKey);
  for (const { group } of items) counts.set(group, (counts.get(group) ?? 0) + 1);
  return {
    scope: 'ATUAL',
    groups: PRAZO_ORDER.map((key) => ({ key, label: PRAZO_LABEL[key], count: counts.get(key) ?? 0 })),
    total: items.length,
  };
}

export function statusDistribution(rows: readonly ProjetoRow[], r: ProjetosRecorte, todayKey: string): StatusDistributionDTO {
  const counts = new Map<StatusGeral, number>(STATUS_ORDER.map((k) => [k, 0]));
  const items = statusItems(rows, r, todayKey);
  for (const p of items) counts.set(p.statusGeral, (counts.get(p.statusGeral) ?? 0) + 1);
  return {
    scope: 'ATUAL',
    items: STATUS_ORDER.map((key) => ({ key, label: STATUS_LABEL[key], count: counts.get(key) ?? 0 })),
    total: items.length,
  };
}

export function deliveriesSeries(rows: readonly ProjetoRow[], r: ProjetosRecorte, range: DayRange, todayKey: string): DeliveriesSeriesDTO {
  const agrupar = autoAgrupar(range.de, range.ate);
  const buckets = buildBuckets(range.de, range.ate, agrupar);
  const out: DeliveriesBucketDTO[] = buckets.map((b) => ({ ...b, count: 0 }));
  let total = 0;
  for (const p of deliveryItems(rows, r, range, todayKey)) {
    const i = bucketIndexOfInstant(buckets, p.completedAt as Date);
    if (i < 0) continue;
    out[i].count += 1;
    total += 1;
  }
  return { scope: 'PERIODO', agrupar, buckets: out, total };
}

export function buildProjetosAnalysis(rows: readonly ProjetoRow[], r: ProjetosRecorte, range: DayRange, todayKey: string): ProjetosAnalysis {
  return {
    stackedBySector: stackedBySector(rows, r, todayKey),
    deadlineBuckets: deadlineBuckets(rows, r, todayKey),
    statusDistribution: statusDistribution(rows, r, todayKey),
    deliveriesSeries: deliveriesSeries(rows, r, range, todayKey),
  };
}

/** Filtros que alteraram números em algum gráfico. */
export function appliedProjetosFilters(r: ProjetosRecorte): string[] {
  const out: string[] = [];
  if (r.setor !== undefined) out.push('setor');
  if (r.situacao !== undefined) out.push('situacao');
  if (r.prazo !== undefined) out.push('prazo');
  if (r.resp !== undefined) out.push('resp');
  if (r.etapas !== undefined) out.push('etapas');
  return out;
}

// ───────────────────────────── lista do recorte ─────────────────────────────
export interface ProjetoListItem {
  projectId: string;
  name: string;
  status: StatusGeral;
  prazo: Prazo | null;
  /** Unidade e ordem da etapa (só na lista de etapas). */
  setor?: { code: string; name: string };
  stageOrder?: number;
  effectiveDueDate?: string | null;
  late?: boolean;
  completedAt?: string;
}
export interface ProjetosList {
  /** Todos os itens do recorte (visíveis + ocultos); igual ao total do gráfico correspondente. */
  total: number;
  /** Itens de projetos que a pessoa não pode ver em detalhe: só a contagem. */
  hiddenCount: number;
  items: ProjetoListItem[];
}

export function listOf(
  rows: readonly ProjetoRow[],
  r: ProjetosRecorte,
  alvo: Alvo,
  range: DayRange,
  todayKey: string,
  bucket?: string,
): ProjetosList {
  const base = (p: ProjetoRow): ProjetoListItem => ({
    projectId: p.id,
    name: p.name,
    status: p.statusGeral,
    prazo: projectDeadlineGroup(p, todayKey),
  });
  let entries: Array<{ project: ProjetoRow; item: ProjetoListItem }>;
  if (alvo === 'etapas') {
    entries = stackedItems(rows, r, todayKey).map(({ project, stage }) => ({
      project,
      item: {
        ...base(project),
        setor: { code: stage.unitCode, name: stage.unitName },
        stageOrder: stage.order,
        effectiveDueDate: stage.effective,
        late: stage.late,
      },
    }));
  } else if (alvo === 'prazo') {
    entries = deadlineItems(rows, r, todayKey).map(({ project }) => ({ project, item: base(project) }));
  } else if (alvo === 'status') {
    entries = statusItems(rows, r, todayKey).map((project) => ({ project, item: base(project) }));
  } else {
    const buckets = buildBuckets(range.de, range.ate, autoAgrupar(range.de, range.ate));
    const chosen = bucket === undefined ? null : buckets.findIndex((b) => b.start === bucket);
    entries = deliveryItems(rows, r, range, todayKey)
      .filter((p) => chosen === null || bucketIndexOfInstant(buckets, p.completedAt as Date) === chosen)
      .map((project) => ({ project, item: { ...base(project), completedAt: (project.completedAt as Date).toISOString() } }));
  }
  const visible = entries.filter((e) => e.project.visible).map((e) => e.item);
  return { total: entries.length, hiddenCount: entries.length - visible.length, items: visible };
}
