import React from 'react';
import { CalendarRange, Clock } from 'lucide-react';

/** `ATUAL` = Situação atual (foto de agora); `PERIODO` = Atividade no período escolhido (R5.5). */
export type ChartScope = 'ATUAL' | 'PERIODO';

export function chartScopeText(scope: ChartScope, periodLabel?: string): string {
  if (scope === 'ATUAL') return 'Situação atual';
  return periodLabel ? `No período: ${periodLabel}` : 'No período';
}

/** Rótulo de escopo em texto, com ícone decorativo. */
export function ChartScopeLabel({ scope, periodLabel }: { scope: ChartScope; periodLabel?: string }) {
  const Icon = scope === 'ATUAL' ? Clock : CalendarRange;
  return (
    <p className="flex items-center gap-1 text-xs text-fg-muted">
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {chartScopeText(scope, periodLabel)}
    </p>
  );
}
