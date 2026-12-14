import React from 'react';
import { StatCard } from '@/components/ui/Display';
import { formatInt } from '@/lib/dashboards/format';
import { SCOPE_LABEL, type IndicatorDTO } from '@/lib/paineis/types';

/**
 * Indicadores do topo. Cada cartão diz se é "Situação atual" ou "No período" (e o valor do período anterior,
 * quando há comparação). Notas de texto (ex.: ganho comercial não é faturamento) aparecem abaixo.
 */
export function IndicatorGrid({ indicators, tone }: { indicators: IndicatorDTO[]; tone?: Record<string, 'danger' | 'warning' | 'success' | 'primary'> }) {
  const notes = indicators.filter((i) => i.note);
  return (
    <div className="space-y-2">
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        {indicators.map((i) => (
          <li key={i.key}>
            <StatCard
              label={i.label}
              value={formatInt(i.value)}
              tone={tone?.[i.key] ?? 'default'}
              hint={`${SCOPE_LABEL[i.scope]}${i.previous === undefined ? '' : ` · período anterior: ${formatInt(i.previous)}`}`}
              className="h-full"
            />
          </li>
        ))}
      </ul>
      {notes.map((i) => (
        <p key={i.key} className="text-xs text-fg-muted">
          <span className="font-semibold text-fg">{i.label}:</span> {i.note}
        </p>
      ))}
    </div>
  );
}
