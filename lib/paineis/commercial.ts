/**
 * Indicadores comerciais da área de análise: as MESMAS métricas oficiais do painel de Negócios
 * (`calculateCommercialMetrics`), calculadas sobre a janela escolhida e, se pedido, o Periodo_Anterior.
 */
import { calculateCommercialMetrics, type CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';
import { toPeriodWindow, type AnalysisWindow } from '@/lib/dashboards/period';
import { GANHO_NOTE, type IndicatorDTO } from './types';

export function commercialIndicators(rows: CommercialAggregateRows, window: AnalysisWindow): IndicatorDTO[] {
  const current = calculateCommercialMetrics({ rows, period: toPeriodWindow(window) });
  const before = window.previous ? calculateCommercialMetrics({ rows, period: toPeriodWindow(window.previous) }) : null;
  const periodo = (key: string, label: string, value: number, prev: number | undefined, note?: string): IndicatorDTO => ({
    key,
    label,
    value,
    scope: 'PERIODO',
    ...(prev === undefined ? {} : { previous: prev }),
    ...(note ? { note } : {}),
  });
  return [
    { key: 'propostasAbertas', label: 'Propostas em aberto', value: current.proposalsOpenNow, scope: 'ATUAL' },
    periodo('propostasConcluidas', 'Propostas concluídas', current.proposalsCompleted, before?.proposalsCompleted),
    periodo('ganhos', 'Ganhos comerciais', current.wins, before?.wins, GANHO_NOTE),
    periodo('perdas', 'Perdas', current.lost, before?.lost),
  ];
}
