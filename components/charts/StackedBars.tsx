'use client';
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { formatInt } from '@/lib/dashboards/format';
import { ChartScopeLabel, type ChartScope } from './ChartScope';
import { FOCUS, Fill, PatternDefs, SrTable, Swatch, useChartId, type SeriesTone } from './chart-kit';

export interface StackedSegmentDef {
  key: string;
  label: string;
  tone: SeriesTone;
}
export interface StackedRow {
  key: string;
  label: string;
  /** Valor por chave de segmento; chave ausente vale 0. */
  values: Record<string, number>;
}
export interface StackedSelection {
  setor: string;
  /** Ausente quando se seleciona a linha toda. */
  situacao?: string;
}

/**
 * Barras horizontais empilhadas (por exemplo etapas no prazo × atrasadas por setor). Cada linha mostra o total e, em
 * texto, o valor de cada segmento; os segmentos com valor são `<button>`s focáveis (aria-pressed) e o rótulo da linha
 * seleciona a linha toda. Segmentos distinguem-se por padrão de preenchimento, e o segmento `danger` ganha ícone.
 */
export function StackedBars({
  title,
  scope,
  periodLabel,
  rows,
  segments,
  onSelect,
  selected = null,
  emptyMessage = 'Nada para exibir',
  hideTitle = false,
  rowHeader = 'Setor',
  className = '',
}: {
  title: string;
  scope: ChartScope;
  periodLabel?: string;
  rows: readonly StackedRow[];
  segments: readonly StackedSegmentDef[];
  onSelect?: (selection: StackedSelection) => void;
  selected?: StackedSelection | null;
  emptyMessage?: string;
  hideTitle?: boolean;
  rowHeader?: string;
  className?: string;
}) {
  const id = useChartId();
  const totalOf = (r: StackedRow) => segments.reduce((a, s) => a + (r.values[s.key] ?? 0), 0);
  const max = rows.reduce((m, r) => Math.max(m, totalOf(r)), 0);
  const isSelected = (row: string, segment?: string) => selected !== null && selected.setor === row && selected.situacao === segment;
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {hideTitle ? null : <h3 className="text-sm font-semibold text-fg">{title}</h3>}
        <ChartScopeLabel scope={scope} periodLabel={periodLabel} />
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-fg-muted">{emptyMessage}</p>
      ) : (
        <>
          <PatternDefs id={id} />
          <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legenda">
            {segments.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <Swatch id={id} tone={s.tone} />
                {s.tone === 'danger' ? <AlertTriangle className="h-3.5 w-3.5 text-danger-soft" aria-hidden="true" /> : null}
                {s.label}
              </li>
            ))}
          </ul>
          <ul className="space-y-3" aria-label={title}>
            {rows.map((r) => {
              const total = totalOf(r);
              const width = max > 0 ? (total / max) * 100 : 0;
              return (
                <li key={r.key}>
                  <div className="flex min-w-0 items-baseline justify-between gap-2 text-xs">
                    {onSelect ? (
                      <button
                        type="button"
                        aria-pressed={isSelected(r.key)}
                        onClick={() => onSelect({ setor: r.key })}
                        className={`min-w-0 truncate rounded-control px-1 font-medium text-fg hover:bg-surface-hover aria-pressed:bg-primary-subtle aria-pressed:text-primary-soft ${FOCUS}`}
                        title={r.label}
                      >
                        {r.label}
                      </button>
                    ) : (
                      <span className="min-w-0 truncate font-medium text-fg" title={r.label}>
                        {r.label}
                      </span>
                    )}
                    <span className="shrink-0 tabular-nums text-fg-muted">
                      <span className="font-semibold text-fg">{formatInt(total)}</span>
                      {' · '}
                      {segments.map((s, i) => `${formatInt(r.values[s.key] ?? 0)} ${s.label.toLowerCase()}${i < segments.length - 1 ? ', ' : ''}`)}
                    </span>
                  </div>
                  <div className="mt-1 h-6 rounded-control bg-surface-hover" aria-hidden={onSelect ? undefined : true}>
                    <div className="flex h-full overflow-hidden rounded-control" style={{ width: `${total > 0 ? Math.max(width, 3) : 0}%` }}>
                      {segments.map((s) => {
                        const value = r.values[s.key] ?? 0;
                        if (value <= 0) return null;
                        const label = `${r.label}, ${s.label}: ${formatInt(value)}`;
                        const style = { flexGrow: value, flexBasis: 0, minWidth: '0.5rem' };
                        return onSelect ? (
                          <button
                            key={s.key}
                            type="button"
                            aria-label={label}
                            aria-pressed={isSelected(r.key, s.key)}
                            onClick={() => onSelect({ setor: r.key, situacao: s.key })}
                            style={style}
                            className={`relative block h-full border-r border-border-strong last:border-r-0 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-primary ${FOCUS}`}
                          >
                            <Fill id={id} tone={s.tone} />
                          </button>
                        ) : (
                          <span key={s.key} role="img" aria-label={label} style={style} className="block h-full border-r border-border-strong last:border-r-0">
                            <Fill id={id} tone={s.tone} />
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <SrTable
            caption={title}
            scope={scope}
            periodLabel={periodLabel}
            headers={[rowHeader, ...segments.map((s) => s.label), 'Total']}
            rows={rows.map((r) => ({ key: r.key, header: r.label, cells: [...segments.map((s) => formatInt(r.values[s.key] ?? 0)), formatInt(totalOf(r))] }))}
          />
        </>
      )}
    </div>
  );
}
