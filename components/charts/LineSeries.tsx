'use client';
import React from 'react';
import { formatInt } from '@/lib/dashboards/format';
import { ChartScopeLabel, type ChartScope } from './ChartScope';
import { FOCUS, SrTable } from './chart-kit';

export interface LinePoint {
  key: string;
  label: string;
  value: number;
}

const COL_MIN = 'min-w-[2.75rem]';

/**
 * Linha com pontos (evolução no tempo, por exemplo entregas por semana). Cada ponto traz o valor escrito acima dele e o
 * rótulo embaixo; a linha é só apoio visual (o marcador é um anel, nunca só cor). Com `onSelect`, cada ponto é um
 * `<button>` focável (aria-pressed). A faixa rola dentro do contêiner quando há muitos pontos; a página nunca rola.
 */
export function LineSeries({
  title,
  scope,
  periodLabel,
  points,
  onSelect,
  selectedKey = null,
  emptyMessage = 'Nada para exibir',
  hideTitle = false,
  pointHeader = 'Período',
  valueHeader = 'Quantidade',
  className = '',
}: {
  title: string;
  scope: ChartScope;
  periodLabel?: string;
  points: readonly LinePoint[];
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
  emptyMessage?: string;
  hideTitle?: boolean;
  pointHeader?: string;
  valueHeader?: string;
  className?: string;
}) {
  const max = points.reduce((m, p) => Math.max(m, p.value), 0);
  const n = points.length;
  // Posição vertical do ponto: 8% a 92% da altura da área do gráfico.
  const yOf = (value: number) => (max > 0 ? 8 + (value / max) * 84 : 8);
  const polyline = points.map((p, i) => `${((i + 0.5) / n) * 100},${100 - yOf(p.value)}`).join(' ');
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {hideTitle ? null : <h3 className="text-sm font-semibold text-fg">{title}</h3>}
        <ChartScopeLabel scope={scope} periodLabel={periodLabel} />
      </div>
      {n === 0 ? (
        <p className="text-xs text-fg-muted">{emptyMessage}</p>
      ) : (
        <>
          <div
            role="group"
            aria-label={title}
            tabIndex={onSelect ? undefined : 0}
            className={`max-w-full overflow-x-auto overscroll-x-contain rounded-control pb-1 ${FOCUS}`}
          >
            <div style={{ minWidth: `${n * 2.75}rem` }}>
              <div className="relative h-32 border-b border-border-strong">
                <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <polyline points={polyline} fill="none" className="stroke-chart-1" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                </svg>
                {points.map((p, i) => {
                  const style = { left: `${((i + 0.5) / n) * 100}%`, bottom: `${yOf(p.value)}%` };
                  const marker = (
                    <>
                      <span className="mb-1 text-xs font-semibold tabular-nums text-fg">{formatInt(p.value)}</span>
                      <span aria-hidden="true" className="block h-3 w-3 rounded-full border-2 border-chart-1 bg-surface-raised" />
                    </>
                  );
                  const base = 'absolute flex -translate-x-1/2 translate-y-[0.375rem] flex-col items-center';
                  return onSelect ? (
                    <button
                      key={p.key}
                      type="button"
                      aria-label={`${p.label}: ${formatInt(p.value)}`}
                      aria-pressed={selectedKey === p.key}
                      onClick={() => onSelect(p.key)}
                      style={style}
                      className={`${base} rounded-control px-1 hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}
                    >
                      {marker}
                    </button>
                  ) : (
                    <span key={p.key} style={style} className={base}>
                      {marker}
                    </span>
                  );
                })}
              </div>
              <ol className="mt-1 flex">
                {points.map((p) => (
                  <li key={p.key} className={`flex-1 text-center text-xs text-fg-muted ${COL_MIN}`}>
                    {p.label}
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <SrTable
            caption={title}
            scope={scope}
            periodLabel={periodLabel}
            headers={[pointHeader, valueHeader]}
            rows={points.map((p) => ({ key: p.key, header: p.label, cells: [formatInt(p.value)] }))}
          />
        </>
      )}
    </div>
  );
}
