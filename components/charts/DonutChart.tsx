'use client';
import React from 'react';
import { formatInt } from '@/lib/dashboards/format';
import { ChartScopeLabel, type ChartScope } from './ChartScope';
import { FOCUS, PatternDefs, SrTable, Swatch, pct, useChartId, type SeriesTone } from './chart-kit';

export interface DonutItem {
  key: string;
  label: string;
  value: number;
  tone: SeriesTone;
}

const RADIUS = 15.9155; // circunferência = 100: o comprimento do arco é o percentual

/**
 * Rosca de distribuição (por exemplo projetos por status). A rosca é só apoio visual (`aria-hidden`); a leitura vem da
 * legenda em texto, com valor e percentual de cada item, e da tabela equivalente. Cada fatia tem padrão próprio além da
 * cor. Com `onSelect`, os itens da legenda são `<button>`s (aria-pressed).
 */
export function DonutChart({
  title,
  scope,
  periodLabel,
  items,
  onSelect,
  selectedKey = null,
  totalLabel = 'Total',
  emptyMessage = 'Nada para exibir',
  hideTitle = false,
  itemHeader = 'Item',
  valueHeader = 'Quantidade',
  className = '',
}: {
  title: string;
  scope: ChartScope;
  periodLabel?: string;
  items: readonly DonutItem[];
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
  totalLabel?: string;
  emptyMessage?: string;
  hideTitle?: boolean;
  itemHeader?: string;
  valueHeader?: string;
  className?: string;
}) {
  const id = useChartId();
  const total = items.reduce((a, i) => a + i.value, 0);
  let offset = 0;
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {hideTitle ? null : <h3 className="text-sm font-semibold text-fg">{title}</h3>}
        <ChartScopeLabel scope={scope} periodLabel={periodLabel} />
      </div>
      {total === 0 ? (
        <p className="text-xs text-fg-muted">{emptyMessage}</p>
      ) : (
        <>
          <PatternDefs id={id} />
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
            <div className="relative h-32 w-32 shrink-0">
              <svg viewBox="0 0 40 40" className="h-full w-full -rotate-90" aria-hidden="true" focusable="false">
                <circle cx="20" cy="20" r={RADIUS} fill="none" className="stroke-surface-hover" strokeWidth="7" />
                {items.map((item) => {
                  if (item.value <= 0) return null;
                  const length = (item.value / total) * 100;
                  const circle = (
                    <circle
                      key={item.key}
                      cx="20"
                      cy="20"
                      r={RADIUS}
                      fill="none"
                      stroke={`url(#${id}-${item.tone})`}
                      strokeWidth={selectedKey === item.key ? 9 : 7}
                      strokeDasharray={`${Math.max(length - 0.6, 0.1)} ${100 - Math.max(length - 0.6, 0.1)}`}
                      strokeDashoffset={-offset}
                    />
                  );
                  offset += length;
                  return circle;
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-lg font-semibold tabular-nums text-fg">{formatInt(total)}</span>
                <span className="text-xs text-fg-muted">{totalLabel}</span>
              </div>
            </div>
            <ul className="w-full min-w-0 flex-1 space-y-1" aria-label={title}>
              {items.map((item) => {
                const content = (
                  <>
                    <Swatch id={id} tone={item.tone} />
                    <span className="min-w-0 flex-1 truncate text-left" title={item.label}>
                      {item.label}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-fg">{formatInt(item.value)}</span>
                    <span className="w-10 shrink-0 text-right tabular-nums text-fg-muted">{pct(item.value, total)}</span>
                  </>
                );
                const row = 'flex w-full min-w-0 items-center gap-2 rounded-control px-2 py-1.5 text-xs text-fg';
                return (
                  <li key={item.key}>
                    {onSelect ? (
                      <button
                        type="button"
                        aria-pressed={selectedKey === item.key}
                        aria-label={`${item.label}: ${formatInt(item.value)} (${pct(item.value, total)})`}
                        onClick={() => onSelect(item.key)}
                        className={`${row} hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}
                      >
                        {content}
                      </button>
                    ) : (
                      <div className={row}>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <SrTable
            caption={title}
            scope={scope}
            periodLabel={periodLabel}
            headers={[itemHeader, valueHeader, 'Percentual']}
            rows={items.map((i) => ({ key: i.key, header: i.label, cells: [formatInt(i.value), pct(i.value, total)] }))}
          />
        </>
      )}
    </div>
  );
}
