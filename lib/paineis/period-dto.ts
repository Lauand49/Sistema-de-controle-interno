import type { AnalysisWindow, DayRange } from '@/lib/dashboards/period';
import type { PanelPeriodDTO, PanelRangeDTO } from './types';

function rangeDTO(r: DayRange): PanelRangeDTO {
  return { de: r.de, ate: r.ate, days: r.days, from: r.from.toISOString(), to: r.to.toISOString() };
}

export function periodDTO(w: AnalysisWindow): PanelPeriodDTO {
  return { key: w.key, ...rangeDTO(w), previous: w.previous ? rangeDTO(w.previous) : null };
}
