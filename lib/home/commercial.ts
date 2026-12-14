/**
 * Indicadores comerciais da Home (puro). Delegam a `calculateCommercialMetrics`, a mesma função do painel de
 * Negócios, sobre as mesmas linhas de `loadCommercialAggregates` e o mesmo período (Req. 1.1).
 */
import { calculateCommercialMetrics, type CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';
import type { PeriodWindow } from '@/lib/dashboards/period';
import type { HomeCommercialDTO } from './types';

export function homeCommercial(rows: CommercialAggregateRows, period: PeriodWindow): HomeCommercialDTO {
  const m = calculateCommercialMetrics({ rows, period });
  return { proposalsOpen: m.proposalsOpenNow, proposalsConcluded: m.proposalsCompleted, won: m.wins, lost: m.lost };
}
