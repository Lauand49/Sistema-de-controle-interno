/** Rótulos dos chips de filtros ativos (puro e isomórfico). */
import { STATUS_LABEL } from './projetos-aggregate';
import type { PanelQuery } from './params';
import { activeFilters, type FilterKey } from './query-edit';
import type { NegociosFilterOptions } from './negocios-aggregate';
import { ORIGEM_LABEL } from './negocios-aggregate';
import { PRAZO_LABEL } from './types';
export interface FilterChip {
  key: FilterKey;
  /** Nome do filtro ("Responsável"). */
  name: string;
  /** Valor legível ("Maria"). */
  value: string;
}
export interface ChipOptions {
  negocios?: NegociosFilterOptions;
  setores?: { code: string; name: string }[];
}
const NAME: Record<FilterKey, string> = {
  resp: 'Responsável',
  etapa: 'Etapa',
  origem: 'Origem',
  setor: 'Setor',
  situacao: 'Situação',
  prazo: 'Prazo',
  etapas: 'Etapas',
};
export function filterChips(query: PanelQuery, options: ChipOptions): FilterChip[] {
  if (query.view === 'geral') return [];
  const f = query.filters as unknown as Record<string, string>;
  return activeFilters(query).map((key): FilterChip => {
    const raw = f[key];
    let value = raw;
    if (query.view === 'negocios') {
      if (key === 'resp') value = options.negocios?.responsaveis.find((r) => r.id === raw)?.name ?? raw;
      if (key === 'etapa') value = options.negocios?.etapas.find((e) => e.id === raw)?.name ?? raw;
      if (key === 'origem') value = options.negocios?.origens.find((o) => o.key === raw)?.label ?? ORIGEM_LABEL[raw] ?? raw;
    } else {
      if (key === 'setor') value = options.setores?.find((s) => s.code === raw)?.name ?? raw;
      if (key === 'situacao') value = STATUS_LABEL[raw as keyof typeof STATUS_LABEL] ?? raw;
      if (key === 'prazo') value = PRAZO_LABEL[raw as keyof typeof PRAZO_LABEL] ?? raw;
      if (key === 'etapas') value = raw === 'atrasada' ? 'atrasadas' : 'no prazo';
    }
    return { key, name: NAME[key], value };
  });
}
