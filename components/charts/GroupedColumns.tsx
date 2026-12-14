'use client';
import React, { useRef } from 'react';
import { formatInt } from '@/lib/dashboards/format';
import { ChartScopeLabel, type ChartScope } from './ChartScope';
import { FOCUS, Fill, PatternDefs, SrTable, Swatch, useChartId, type SeriesTone } from './chart-kit';

export interface GroupedSeriesDef {
  key: string;
  label: string;
  tone: SeriesTone;
}
export interface GroupedBucket {
  /** Chave do bucket (por exemplo o primeiro dia, AAAA-MM-DD). */
  key: string;
  label: string;
  /** Valor por chave de série; chave ausente vale 0. */
  values: Record<string, number>;
}
export interface GroupedSelection {
  serie?: string;
  bucket?: string;
}

/**
 * Colunas agrupadas por bucket, uma coluna por série (padrão de preenchimento próprio, além da cor). O valor de cada
 * coluna é escrito acima dela. Com `onSelect`, cada coluna é um `<button>` (aria-pressed) e o rótulo do bucket
 * seleciona o grupo todo; `←`/`→` movem o foco entre as colunas (`arrowKeys`, padrão ligado). Buckets sem eventos
 * aparecem com 0. A faixa rola dentro do próprio contêiner quando não cabe (a página nunca rola na horizontal).
 */
export function GroupedColumns({
  title,
  scope,
  periodLabel,
  buckets,
  series,
  onSelect,
  selected = null,
  arrowKeys = true,
  emptyMessage = 'Nada para exibir',
  hideTitle = false,
  bucketHeader = 'Período',
  className = '',
}: {
  title: string;
  scope: ChartScope;
  periodLabel?: string;
  buckets: readonly GroupedBucket[];
  series: readonly GroupedSeriesDef[];
  onSelect?: (selection: GroupedSelection) => void;
  selected?: GroupedSelection | null;
  arrowKeys?: boolean;
  emptyMessage?: string;
  hideTitle?: boolean;
  bucketHeader?: string;
  className?: string;
}) {
  const id = useChartId();
  const strip = useRef<HTMLDivElement>(null);
  const max = buckets.reduce((m, b) => series.reduce((mm, s) => Math.max(mm, b.values[s.key] ?? 0), m), 0);
  const isSelected = (serie: string | undefined, bucket: string) =>
    selected !== null && selected.bucket === bucket && selected.serie === serie;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!arrowKeys || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    const cells = Array.from(strip.current?.querySelectorAll<HTMLButtonElement>('button[data-cell]') ?? []);
    const index = cells.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const next = cells[index + (event.key === 'ArrowRight' ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {hideTitle ? null : <h3 className="text-sm font-semibold text-fg">{title}</h3>}
        <ChartScopeLabel scope={scope} periodLabel={periodLabel} />
      </div>
      {buckets.length === 0 ? (
        <p className="text-xs text-fg-muted">{emptyMessage}</p>
      ) : (
        <>
          <PatternDefs id={id} />
          <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legenda">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <Swatch id={id} tone={s.tone} />
                {s.label}
              </li>
            ))}
          </ul>
          <div
            ref={strip}
            role="group"
            aria-label={title}
            tabIndex={onSelect ? undefined : 0}
            onKeyDown={onKeyDown}
            className={`max-w-full overflow-x-auto overscroll-x-contain rounded-control pb-1 ${FOCUS}`}
          >
            <ol className="flex min-w-max items-end gap-3">
              {buckets.map((b) => (
                <li key={b.key} className="flex flex-col items-center gap-1">
                  <div className="flex items-end gap-1">
                    {series.map((s) => {
                      const value = b.values[s.key] ?? 0;
                      const height = max > 0 && value > 0 ? Math.max((value / max) * 100, 4) : 0;
                      const cellLabel = `${s.label}, ${b.label}: ${formatInt(value)}`;
                      const body = (
                        <>
                          <span className="text-xs font-semibold tabular-nums text-fg">{formatInt(value)}</span>
                          <span aria-hidden="true" className="flex h-24 w-5 items-end rounded-control bg-surface-hover">
                            <span className="block w-full overflow-hidden rounded-control border-x border-t border-border-strong" style={{ height: `${height}%` }}>
                              {height > 0 ? <Fill id={id} tone={s.tone} /> : null}
                            </span>
                          </span>
                        </>
                      );
                      return onSelect ? (
                        <button
                          key={s.key}
                          type="button"
                          data-cell=""
                          aria-label={cellLabel}
                          aria-pressed={isSelected(s.key, b.key)}
                          onClick={() => onSelect({ serie: s.key, bucket: b.key })}
                          className={`flex flex-col items-center gap-1 rounded-control px-0.5 py-0.5 hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}
                        >
                          {body}
                        </button>
                      ) : (
                        <div key={s.key} role="img" aria-label={cellLabel} className="flex flex-col items-center gap-1 px-0.5 py-0.5">
                          {body}
                        </div>
                      );
                    })}
                  </div>
                  {onSelect ? (
                    <button
                      type="button"
                      data-cell=""
                      aria-label={`Todas as séries, ${b.label}`}
                      aria-pressed={isSelected(undefined, b.key)}
                      onClick={() => onSelect({ bucket: b.key })}
                      className={`min-h-6 rounded-control px-1.5 text-xs text-fg-muted hover:bg-surface-hover hover:text-fg aria-pressed:bg-primary-subtle aria-pressed:text-primary-soft ${FOCUS}`}
                    >
                      {b.label}
                    </button>
                  ) : (
                    <span className="text-xs text-fg-muted">{b.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </div>
          <SrTable
            caption={title}
            scope={scope}
            periodLabel={periodLabel}
            headers={[bucketHeader, ...series.map((s) => s.label)]}
            rows={buckets.map((b) => ({ key: b.key, header: b.label, cells: series.map((s) => formatInt(b.values[s.key] ?? 0)) }))}
          />
        </>
      )}
    </div>
  );
}
