'use client';
import React from 'react';
import { AlertTriangle, CalendarClock, CalendarDays, CalendarRange, Clock } from 'lucide-react';
import { formatInt } from '@/lib/dashboards/format';
import { ChartScopeLabel, type ChartScope } from './ChartScope';
import { FOCUS, SrTable } from './chart-kit';

export interface DeadlineGroup {
  /** Por exemplo atrasado, hoje, 7d, 30d, depois. */
  key: string;
  label: string;
  count: number;
  /** `danger` (atrasado) ganha ícone de alerta além da cor. */
  tone?: 'default' | 'danger';
}

const ICONS = [Clock, CalendarClock, CalendarDays, CalendarRange, CalendarRange];

/**
 * Linha do tempo de prazos: grupos na ordem em que vencem (atrasado, hoje, 7 dias, 8 a 30 dias, depois), cada um com a
 * contagem escrita, um ícone próprio (o grupo atrasado leva o alerta) e uma barra proporcional ao maior grupo. Com
 * `onSelect`, cada grupo é um `<button>` focável (aria-pressed). Em telas estreitas os grupos empilham; nunca há
 * rolagem horizontal da página.
 */
export function DeadlineTimeline({
  title,
  scope = 'ATUAL',
  periodLabel,
  groups,
  onSelect,
  selectedKey = null,
  emptyMessage = 'Nada para exibir',
  hideTitle = false,
  groupHeader = 'Prazo',
  valueHeader = 'Projetos',
  className = '',
}: {
  title: string;
  scope?: ChartScope;
  periodLabel?: string;
  groups: readonly DeadlineGroup[];
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
  emptyMessage?: string;
  hideTitle?: boolean;
  groupHeader?: string;
  valueHeader?: string;
  className?: string;
}) {
  const max = groups.reduce((m, g) => Math.max(m, g.count), 0);
  const total = groups.reduce((a, g) => a + g.count, 0);
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {hideTitle ? null : <h3 className="text-sm font-semibold text-fg">{title}</h3>}
        <ChartScopeLabel scope={scope} periodLabel={periodLabel} />
      </div>
      {groups.length === 0 || total === 0 ? (
        <p className="text-xs text-fg-muted">{emptyMessage}</p>
      ) : (
        <>
          <ol aria-label={title} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            {groups.map((g, i) => {
              const Icon = g.tone === 'danger' ? AlertTriangle : ICONS[i % ICONS.length];
              const danger = g.tone === 'danger';
              const width = max > 0 && g.count > 0 ? Math.max((g.count / max) * 100, 6) : 0;
              const body = (
                <>
                  <span className="flex w-full items-center gap-1.5">
                    <Icon className={`h-4 w-4 shrink-0 ${danger ? 'text-danger-soft' : 'text-fg-muted'}`} aria-hidden="true" />
                    <span className="min-w-0 text-left text-xs text-fg-muted">{g.label}</span>
                  </span>
                  <span className="text-xl font-semibold tabular-nums text-fg">{formatInt(g.count)}</span>
                  <span aria-hidden="true" className="block h-1.5 w-full rounded-full bg-surface-hover">
                    <span className={`block h-full rounded-full ${danger ? 'bg-danger' : 'bg-chart-1'}`} style={{ width: `${width}%` }} />
                  </span>
                </>
              );
              const box = `flex w-full min-w-0 flex-col items-start gap-1.5 rounded-control border p-2.5 ${danger ? 'border-danger/40' : 'border-border'}`;
              return (
                <li key={g.key} className="min-w-0">
                  {onSelect ? (
                    <button
                      type="button"
                      aria-pressed={selectedKey === g.key}
                      aria-label={`${g.label}: ${formatInt(g.count)}`}
                      onClick={() => onSelect(g.key)}
                      className={`${box} bg-surface-raised hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle ${FOCUS}`}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className={`${box} bg-surface-raised`}>{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
          <SrTable
            caption={title}
            scope={scope}
            periodLabel={periodLabel}
            headers={[groupHeader, valueHeader]}
            rows={groups.map((g) => ({ key: g.key, header: g.label, cells: [formatInt(g.count)] }))}
          />
        </>
      )}
    </div>
  );
}
