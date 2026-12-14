/**
 * Agregador da Visão Negócios (Etapa 12; puro e isomórfico: só recebe linhas, nunca consulta o banco).
 *
 * Uma única função de filtro por assunto alimenta o gráfico, o total e a lista do mesmo Recorte (R5.7, Property 1):
 * - `seriesItems` → `groupedSeries` (soma dos buckets = total da série) e `cardsOf` (lista da série/bucket);
 * - `pipelineCards` → `pipelineByPhase` (soma das etapas = total) e `cardsOf` (lista da etapa).
 * As regras das séries são as de `lib/dashboards/commercial-metrics.ts`: propostas = primeira conclusão da RP (sem a saída
 * para PERDIDO), ganhos = Primeiro_Fechamento de Ganho_Vigente, perdas = LOST mais recente de card em PERDIDO. As linhas de
 * evento já chegam filtradas assim por `loadCommercialAggregates`; aqui escolhe-se uma data por card (`pickInstantByCard`).
 *
 * Situação atual (pipeline, propostas em aberto) NÃO recebe janela: não pode mudar com as datas (Property 2).
 *
 * Origem do lead: o `ProspectLead` não tem campo de origem. O único vínculo existente é a empresa minerada
 * (`companyId` → `Company.fonte`: GOOGLE, OSM ou MISTA). Leads sem empresa minerada (planilha) ficam em "Sem origem
 * registrada". Sem nenhum lead com empresa minerada, a origem é "indisponível" (`null`).
 */
import {
  LOST_STAGE_TYPE,
  pickInstantByCard,
  type CommercialClosingRow,
  type CommercialLossRow,
  type CommercialProposalRow,
} from '@/lib/dashboards/commercial-metrics';
import { inWindow, toPeriodWindow, type DayRange } from '@/lib/dashboards/period';
import { buildBuckets, bucketIndexOfInstant, type TimeBucket } from './buckets';
import type { Agrupar, NegociosFilters, Serie } from './params';

export const SEM_ORIGEM = 'SEM_ORIGEM';
export const SEM_ORIGEM_LABEL = 'Sem origem registrada';
export const SEM_RESPONSAVEL_LABEL = 'Sem responsável';
export const ORIGEM_LABEL: Record<string, string> = {
  GOOGLE: 'Google (minerador)',
  OSM: 'OpenStreetMap (minerador)',
  MISTA: 'Google e OpenStreetMap (minerador)',
  [SEM_ORIGEM]: SEM_ORIGEM_LABEL,
};
export const SERIE_LABEL: Record<Serie, string> = { propostas: 'Propostas concluídas', ganhos: 'Ganhos comerciais', perdas: 'Perdas' };
export const SERIES: readonly Serie[] = ['propostas', 'ganhos', 'perdas'];

// ───────────────────────────── linhas de entrada ─────────────────────────────
export interface NegociosPhaseRow {
  id: string;
  name: string;
  stageType: string;
  order: number;
  pipeName: string;
}
export interface NegociosCardRow {
  id: string;
  title: string;
  phaseId: string;
  assigneeId: string | null;
  assigneeName: string | null;
  createdAt: Date;
  cancelledAt: Date | null;
  /** `Company.fonte` do lead que originou o card; `null` sem lead minerado. */
  origin: string | null;
}
export interface NegociosLeadRow {
  assigneeId: string | null;
  assigneeName: string | null;
  createdAt: Date;
  origin: string | null;
}
export interface NegociosRows {
  phases: readonly NegociosPhaseRow[];
  cards: readonly NegociosCardRow[];
  events: {
    closings: readonly CommercialClosingRow[];
    losses: readonly CommercialLossRow[];
    proposals: readonly CommercialProposalRow[];
  };
  leads: readonly NegociosLeadRow[];
}

// ───────────────────────────── saída ─────────────────────────────
export interface GroupedBucketDTO {
  start: string;
  end: string;
  label: string;
  propostas: number;
  ganhos: number;
  perdas: number;
}
export interface GroupedSeriesDTO {
  scope: 'PERIODO';
  agrupar: Agrupar;
  buckets: GroupedBucketDTO[];
  totals: Record<Serie, number>;
}
export interface PipelinePhaseDTO {
  id: string;
  name: string;
  stageType: string;
  count: number;
}
export interface PipelineDTO {
  scope: 'ATUAL';
  phases: PipelinePhaseDTO[];
  total: number;
}
export interface VolumeItemDTO {
  key: string;
  label: string;
  count: number;
}
export interface VolumeDTO {
  scope: 'PERIODO';
  items: VolumeItemDTO[];
  total: number;
}
export interface ConversionDTO {
  /** Coorte do numerador e do denominador: a mesma. */
  cohort: string;
  de: string;
  ate: string;
  numerator: number;
  denominator: number;
  /** 0 a 1. */
  rate: number;
}
export interface NegociosListItem {
  id: string;
  title: string;
  phaseId: string;
  phaseName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  /** Presente nas listas de série/bucket (um card pode estar em mais de uma série no mesmo bucket). */
  serie?: Serie;
  /** Instante do evento da série, ISO 8601. */
  at?: string;
}
export interface NegociosTotals extends Record<Serie, number> {
  propostasAbertas: number;
}
export interface NegociosFilterOptions {
  responsaveis: { id: string; name: string }[];
  etapas: { id: string; name: string }[];
  origens: { key: string; label: string }[];
}
export interface NegociosAnalysis {
  groupedSeries: GroupedSeriesDTO;
  pipelineByPhase: PipelineDTO;
  leadsByOrigin: VolumeDTO | null;
  leadsByAssignee: VolumeDTO;
  conversion: ConversionDTO | null;
  totals: NegociosTotals;
}

/** Filtros que alteram números (os demais campos de `NegociosFilters` são seleção de gráfico ou agrupamento). */
export function appliedNegociosFilters(f: NegociosFilters): string[] {
  const out: string[] = [];
  if (f.resp !== undefined) out.push('resp');
  if (f.etapa !== undefined) out.push('etapa');
  if (f.origem !== undefined) out.push('origem');
  return out;
}

// ───────────────────────────── filtros ─────────────────────────────
function matchesBase(card: NegociosCardRow, f: NegociosFilters): boolean {
  if (f.resp !== undefined && card.assigneeId !== f.resp) return false;
  if (f.etapa !== undefined && card.phaseId !== f.etapa) return false;
  if (f.origem !== undefined && (card.origin ?? SEM_ORIGEM) !== f.origem) return false;
  return true;
}

function phaseMap(rows: NegociosRows): Map<string, NegociosPhaseRow> {
  return new Map(rows.phases.map((p) => [p.id, p]));
}

function toItem(card: NegociosCardRow, phases: Map<string, NegociosPhaseRow>, extra: Partial<NegociosListItem> = {}): NegociosListItem {
  return {
    id: card.id,
    title: card.title,
    phaseId: card.phaseId,
    phaseName: phases.get(card.phaseId)?.name ?? '',
    assigneeId: card.assigneeId,
    assigneeName: card.assigneeName,
    ...extra,
  };
}

interface SeriesItem {
  card: NegociosCardRow;
  at: Date;
}

/** Cards de uma série com a data do evento dentro do período e que passam nos filtros. A ÚNICA fonte de série. */
export function seriesItems(rows: NegociosRows, serie: Serie, f: NegociosFilters, range: DayRange): SeriesItem[] {
  const picked =
    serie === 'propostas'
      ? pickInstantByCard(rows.events.proposals.filter((p) => p.toStageType !== LOST_STAGE_TYPE), 'earliest')
      : serie === 'ganhos'
        ? pickInstantByCard(rows.events.closings, 'earliest')
        : pickInstantByCard(rows.events.losses, 'latest');
  const cards = new Map(rows.cards.map((c) => [c.id, c]));
  const period = toPeriodWindow(range);
  const out: SeriesItem[] = [];
  for (const [cardId, at] of picked) {
    const card = cards.get(cardId);
    if (!card || !matchesBase(card, f) || !inWindow(at, period)) continue;
    out.push({ card, at });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.card.id.localeCompare(b.card.id));
}

/** Cards abertos agora (não cancelados, em etapa conhecida) que passam nos filtros. A ÚNICA fonte do pipeline. */
export function pipelineCards(rows: NegociosRows, f: NegociosFilters): NegociosCardRow[] {
  const phases = phaseMap(rows);
  return rows.cards.filter((c) => c.cancelledAt === null && phases.has(c.phaseId) && matchesBase(c, f));
}

// ───────────────────────────── gráficos ─────────────────────────────
export function groupedSeries(rows: NegociosRows, f: NegociosFilters, range: DayRange): GroupedSeriesDTO {
  const buckets: TimeBucket[] = buildBuckets(range.de, range.ate, f.agrupar);
  const out: GroupedBucketDTO[] = buckets.map((b) => ({ ...b, propostas: 0, ganhos: 0, perdas: 0 }));
  const totals: Record<Serie, number> = { propostas: 0, ganhos: 0, perdas: 0 };
  for (const serie of SERIES) {
    for (const { at } of seriesItems(rows, serie, f, range)) {
      const i = bucketIndexOfInstant(buckets, at);
      if (i < 0) continue;
      out[i][serie] += 1;
      totals[serie] += 1;
    }
  }
  return { scope: 'PERIODO', agrupar: f.agrupar, buckets: out, totals };
}

export function pipelineByPhase(rows: NegociosRows, f: NegociosFilters): PipelineDTO {
  const counts = new Map<string, number>();
  for (const c of pipelineCards(rows, f)) counts.set(c.phaseId, (counts.get(c.phaseId) ?? 0) + 1);
  const phases = [...rows.phases]
    .sort((a, b) => a.pipeName.localeCompare(b.pipeName, 'pt-BR') || a.order - b.order)
    .map((p): PipelinePhaseDTO => ({ id: p.id, name: p.name, stageType: p.stageType, count: counts.get(p.id) ?? 0 }));
  return { scope: 'ATUAL', phases, total: phases.reduce((a, p) => a + p.count, 0) };
}

function leadsInRecorte(rows: NegociosRows, f: NegociosFilters, range: DayRange): NegociosLeadRow[] {
  const period = toPeriodWindow(range);
  return rows.leads.filter(
    (l) =>
      inWindow(l.createdAt, period) &&
      (f.resp === undefined || l.assigneeId === f.resp) &&
      (f.origem === undefined || (l.origin ?? SEM_ORIGEM) === f.origem),
  );
}

function volume(items: Map<string, { label: string; count: number }>): VolumeDTO {
  const list = Array.from(items, ([key, v]): VolumeItemDTO => ({ key, label: v.label, count: v.count })).sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'),
  );
  return { scope: 'PERIODO', items: list, total: list.reduce((a, i) => a + i.count, 0) };
}

/** `null` ("indisponível") se nenhum lead tem origem: não há dado para classificar. */
export function leadsByOrigin(rows: NegociosRows, f: NegociosFilters, range: DayRange): VolumeDTO | null {
  if (!rows.leads.some((l) => l.origin)) return null;
  const items = new Map<string, { label: string; count: number }>();
  for (const l of leadsInRecorte(rows, f, range)) {
    const key = l.origin ?? SEM_ORIGEM;
    const cur = items.get(key) ?? { label: ORIGEM_LABEL[key] ?? key, count: 0 };
    cur.count += 1;
    items.set(key, cur);
  }
  return volume(items);
}

export function leadsByAssignee(rows: NegociosRows, f: NegociosFilters, range: DayRange): VolumeDTO {
  const items = new Map<string, { label: string; count: number }>();
  for (const l of leadsInRecorte(rows, f, range)) {
    const key = l.assigneeId ?? '';
    const cur = items.get(key) ?? { label: l.assigneeName ?? SEM_RESPONSAVEL_LABEL, count: 0 };
    cur.count += 1;
    items.set(key, cur);
  }
  return volume(items);
}

/**
 * Conversão de coorte: cards criados no período que hoje estão em Ganho_Vigente ÷ cards criados no período (mesmos
 * filtros). `null` quando a coorte é vazia (sem denominador não há taxa).
 */
export function conversion(rows: NegociosRows, f: NegociosFilters, range: DayRange): ConversionDTO | null {
  const period = toPeriodWindow(range);
  const won = new Set(rows.events.closings.map((c) => c.cardId));
  const cohort = rows.cards.filter((c) => inWindow(c.createdAt, period) && matchesBase(c, f));
  if (cohort.length === 0) return null;
  const numerator = cohort.filter((c) => won.has(c.id) && c.cancelledAt === null).length;
  return {
    cohort: 'Cards criados no período',
    de: range.de,
    ate: range.ate,
    numerator,
    denominator: cohort.length,
    rate: numerator / cohort.length,
  };
}

export function commercialTotals(rows: NegociosRows, f: NegociosFilters, range: DayRange): NegociosTotals {
  const phases = phaseMap(rows);
  const open = pipelineCards(rows, f).filter((c) => phases.get(c.phaseId)?.stageType === 'RP').length;
  return {
    propostas: seriesItems(rows, 'propostas', f, range).length,
    ganhos: seriesItems(rows, 'ganhos', f, range).length,
    perdas: seriesItems(rows, 'perdas', f, range).length,
    propostasAbertas: open,
  };
}

export function buildNegociosAnalysis(rows: NegociosRows, f: NegociosFilters, range: DayRange): NegociosAnalysis {
  return {
    groupedSeries: groupedSeries(rows, f, range),
    pipelineByPhase: pipelineByPhase(rows, f),
    leadsByOrigin: leadsByOrigin(rows, f, range),
    leadsByAssignee: leadsByAssignee(rows, f, range),
    conversion: conversion(rows, f, range),
    totals: commercialTotals(rows, f, range),
  };
}

/**
 * Lista de cards do Recorte, pela MESMA função de filtro dos totais.
 * - `serie` (+ `bucket`): cards da série no período, ou só os do bucket;
 * - `bucket` sem `serie`: o grupo de colunas (um item por card e série);
 * - `fase`: cards agora naquela etapa;
 * - sem seleção: o pipeline todo.
 */
export function cardsOf(rows: NegociosRows, f: NegociosFilters, range: DayRange): NegociosListItem[] {
  const phases = phaseMap(rows);
  if (f.serie !== undefined || f.bucket !== undefined) {
    const buckets = buildBuckets(range.de, range.ate, f.agrupar);
    const chosen = f.bucket === undefined ? null : buckets.findIndex((b) => b.start === f.bucket);
    if (chosen !== null && chosen < 0) return [];
    const out: NegociosListItem[] = [];
    for (const serie of f.serie === undefined ? SERIES : [f.serie]) {
      for (const { card, at } of seriesItems(rows, serie, f, range)) {
        if (chosen !== null && bucketIndexOfInstant(buckets, at) !== chosen) continue;
        out.push(toItem(card, phases, { serie, at: at.toISOString() }));
      }
    }
    return out;
  }
  const cards = pipelineCards(rows, f).filter((c) => f.fase === undefined || c.phaseId === f.fase);
  return cards.map((c) => toItem(c, phases));
}

export function filterOptions(rows: NegociosRows): NegociosFilterOptions {
  const resp = new Map<string, string>();
  const origens = new Set<string>();
  for (const c of rows.cards) {
    if (c.assigneeId) resp.set(c.assigneeId, c.assigneeName ?? c.assigneeId);
    if (c.origin) origens.add(c.origin);
  }
  for (const l of rows.leads) {
    if (l.assigneeId) resp.set(l.assigneeId, l.assigneeName ?? l.assigneeId);
    if (l.origin) origens.add(l.origin);
  }
  const hasSemOrigem = origens.size > 0;
  const origensList = [...origens].sort().map((key) => ({ key, label: ORIGEM_LABEL[key] ?? key }));
  if (hasSemOrigem) origensList.push({ key: SEM_ORIGEM, label: SEM_ORIGEM_LABEL });
  return {
    responsaveis: Array.from(resp, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    etapas: [...rows.phases]
      .sort((a, b) => a.pipeName.localeCompare(b.pipeName, 'pt-BR') || a.order - b.order)
      .map((p) => ({ id: p.id, name: p.name })),
    origens: origensList,
  };
}
