/**
 * Edições puras da consulta da área de análise (filtros, seleção de gráfico e "Limpar filtros"). Toda mudança de
 * filtro ou de período descarta a seleção de gráfico (o elemento clicado pode deixar de existir). O período e o
 * agrupamento nunca são apagados por "Limpar filtros". Isomórfico e testável sem navegador.
 */
import type { NegociosFilters, PanelQuery, ProjetosFilters, RangeParams } from './params';
export const NEGOCIOS_FILTER_KEYS = ['resp', 'etapa', 'origem'] as const;
export const PROJETOS_FILTER_KEYS = ['setor', 'situacao', 'prazo', 'etapas', 'resp'] as const;
export type FilterKey = (typeof NEGOCIOS_FILTER_KEYS)[number] | (typeof PROJETOS_FILTER_KEYS)[number];
function dropSelection(query: PanelQuery): PanelQuery {
  if (query.view !== 'negocios') return query;
  const { serie: _s, bucket: _b, fase: _f, ...rest } = query.filters;
  return { ...query, filters: rest };
}
export function withRange(query: PanelQuery, range: RangeParams): PanelQuery {
  return { ...dropSelection(query), range } as PanelQuery;
}
/** Define (ou apaga, com `undefined`) um filtro. */
export function withFilter(query: PanelQuery, key: FilterKey, value: string | undefined): PanelQuery {
  if (query.view === 'geral') return query;
  const base = dropSelection(query) as Exclude<PanelQuery, { view: 'geral' }>;
  const filters = { ...base.filters } as Record<string, unknown>;
  if (value === undefined || value === '') delete filters[key];
  else filters[key] = value;
  return { ...base, filters } as PanelQuery;
}
export function withAgrupar(query: PanelQuery, agrupar: NegociosFilters['agrupar']): PanelQuery {
  if (query.view !== 'negocios') return query;
  return { ...dropSelection(query), filters: { ...(dropSelection(query) as typeof query).filters, agrupar } } as PanelQuery;
}
/** Seleção de gráfico da Visão Negócios: ou série+bucket (ou só bucket), ou fase; nunca as duas famílias juntas. */
export function withNegociosSelection(
  query: PanelQuery,
  selection: { serie?: NegociosFilters['serie']; bucket?: string; fase?: string } | null,
): PanelQuery {
  if (query.view !== 'negocios') return query;
  const { serie: _s, bucket: _b, fase: _f, ...rest } = query.filters;
  const filters: NegociosFilters = { ...rest };
  if (selection?.fase !== undefined) filters.fase = selection.fase;
  else if (selection) {
    if (selection.serie !== undefined) filters.serie = selection.serie;
    if (selection.bucket !== undefined) filters.bucket = selection.bucket;
  }
  return { ...query, filters };
}
export function hasNegociosSelection(f: NegociosFilters): boolean {
  return f.serie !== undefined || f.bucket !== undefined || f.fase !== undefined;
}
/** Chaves dos filtros ativos (sem agrupamento nem seleção de gráfico). */
export function activeFilters(query: PanelQuery): FilterKey[] {
  if (query.view === 'geral') return [];
  const keys: readonly FilterKey[] = query.view === 'negocios' ? NEGOCIOS_FILTER_KEYS : PROJETOS_FILTER_KEYS;
  const filters = query.filters as unknown as Record<string, unknown>;
  return keys.filter((k) => filters[k] !== undefined);
}
/** "Limpar filtros": remove todos os filtros e a seleção; mantém período, comparação e agrupamento. */
export function clearAllFilters(query: PanelQuery): PanelQuery {
  if (query.view === 'geral') return query;
  if (query.view === 'negocios') return { ...query, filters: { agrupar: query.filters.agrupar } };
  return { ...query, filters: {} as ProjetosFilters };
}
/** Consulta sem a seleção de gráfico: é a que identifica os DADOS da página (a seleção só abre uma lista). */
export function dataQuery(query: PanelQuery): PanelQuery {
  return dropSelection(query);
}
