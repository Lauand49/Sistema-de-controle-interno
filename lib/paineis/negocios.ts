/**
 * Monta a resposta da Visão Negócios a partir das linhas e do Recorte (puro). Indicadores, gráficos e lista usam as
 * mesmas funções de `negocios-aggregate.ts`; com os filtros vazios os totais coincidem com as métricas oficiais
 * (`calculateCommercialMetrics`), o que os testes conferem.
 */
import type { AnalysisWindow } from '@/lib/dashboards/period';
import {
  appliedNegociosFilters,
  buildNegociosAnalysis,
  commercialTotals,
  filterOptions,
  type NegociosRows,
} from './negocios-aggregate';
import type { NegociosFilters } from './params';
import { periodDTO } from './period-dto';
import { GANHO_NOTE, type IndicatorDTO, type NegociosDTO } from './types';

export function buildNegociosPanel(input: { rows: NegociosRows; filters: NegociosFilters; window: AnalysisWindow }): NegociosDTO {
  const { rows, filters, window } = input;
  const analysis = buildNegociosAnalysis(rows, filters, window);
  const before = window.previous ? commercialTotals(rows, filters, window.previous) : null;
  const periodo = (key: string, label: string, value: number, previous: number | undefined, note?: string): IndicatorDTO => ({
    key,
    label,
    value,
    scope: 'PERIODO',
    ...(previous === undefined ? {} : { previous }),
    ...(note ? { note } : {}),
  });
  const t = analysis.totals;
  const unavailable: NegociosDTO['unavailable'] = {};
  if (analysis.leadsByOrigin === null) {
    unavailable.leadsByOrigin =
      'Indisponível: o lead só tem origem quando vem de uma empresa do minerador, e nenhum lead tem origem registrada.';
  }
  if (analysis.conversion === null) {
    unavailable.conversion = 'Indisponível: nenhum card foi criado no período com os filtros escolhidos, então não há coorte para calcular a taxa.';
  }
  return {
    view: 'negocios',
    period: periodDTO(window),
    indicators: [
      { key: 'propostasAbertas', label: 'Propostas em aberto', value: t.propostasAbertas, scope: 'ATUAL' },
      periodo('propostasConcluidas', 'Propostas concluídas', t.propostas, before?.propostas),
      periodo('ganhos', 'Ganhos comerciais', t.ganhos, before?.ganhos, GANHO_NOTE),
      periodo('perdas', 'Perdas', t.perdas, before?.perdas),
    ],
    note: GANHO_NOTE,
    filters,
    appliedFilters: appliedNegociosFilters(filters),
    groupedSeries: analysis.groupedSeries,
    pipelineByPhase: analysis.pipelineByPhase,
    leadsByOrigin: analysis.leadsByOrigin,
    leadsByAssignee: analysis.leadsByAssignee,
    conversion: analysis.conversion,
    unavailable,
    filterOptions: filterOptions(rows),
  };
}
