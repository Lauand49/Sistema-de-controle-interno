import React from 'react';
import Link from 'next/link';
import { formatDayKey, formatInt } from '@/lib/dashboards/format';
import { ChartScopeLabel, chartScopeText } from './ChartScope';

export interface WeeklySeriesPoint {
  /** Primeiro dia da semana, 'AAAA-MM-DD' (dia civil em São Paulo). */
  weekStart: string;
  count: number;
  href?: string;
}

const FOCUS = 'rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/** 'AAAA-MM-DD' → 'DD/MM'. */
function shortDay(dayKey: string): string {
  return formatDayKey(dayKey).slice(0, 5);
}

/**
 * Série semanal em colunas (R3.3, R5). O número fica escrito acima de cada coluna e a data de início da semana embaixo;
 * a altura é proporcional ao maior valor. Sempre é Atividade no período ("No período: …" em texto). Em telas estreitas
 * a faixa de colunas rola dentro do próprio contêiner (focável por teclado), nunca a página. Tabela `sr-only` equivalente.
 */
export function WeeklySeries({
  title,
  periodLabel,
  weeks,
  emptyMessage = 'Nada para exibir',
  hideTitle = false,
  valueHeader = 'Quantidade',
  className = '',
}: {
  title: string;
  periodLabel: string;
  weeks: readonly WeeklySeriesPoint[];
  emptyMessage?: string;
  hideTitle?: boolean;
  valueHeader?: string;
  className?: string;
}) {
  const max = weeks.reduce((m, w) => Math.max(m, w.count), 0);
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {hideTitle ? null : <h3 className="text-sm font-semibold text-fg">{title}</h3>}
        <ChartScopeLabel scope="PERIODO" periodLabel={periodLabel} />
      </div>
      {weeks.length === 0 ? (
        <p className="text-xs text-fg-muted">{emptyMessage}</p>
      ) : (
        <>
          <div
            role="group"
            aria-label={title}
            tabIndex={0}
            className={`max-w-full overflow-x-auto overscroll-x-contain pb-1 ${FOCUS}`}
          >
            <ol className="flex min-w-max items-end gap-2">
              {weeks.map((w) => {
                const pct = max > 0 ? (w.count / max) * 100 : 0;
                const height = w.count > 0 ? Math.max(pct, 4) : 0;
                const label = shortDay(w.weekStart);
                return (
                  <li key={w.weekStart} className="flex w-12 flex-col items-center gap-1">
                    <span className="text-xs font-semibold tabular-nums text-fg">{formatInt(w.count)}</span>
                    <div aria-hidden="true" className="flex h-24 w-6 items-end overflow-hidden rounded-control bg-surface-hover">
                      <div className="w-full rounded-control bg-chart-1" style={{ height: `${height}%` }} />
                    </div>
                    <span className="text-xs text-fg-muted">
                      {w.href ? (
                        <Link href={w.href} className={`text-primary-soft hover:text-fg ${FOCUS}`}>
                          {label}
                        </Link>
                      ) : (
                        label
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
          <p className="mt-1 text-xs text-fg-muted">Cada coluna é uma semana, identificada pelo dia em que começa.</p>
          {/* O sr-only fica no div: uma <table> ignora width: 1px e, mesmo invisível, alargava a página no celular. */}
          <div className="sr-only">
            <table>
              <caption>
                {title}. {chartScopeText('PERIODO', periodLabel)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Semana</th>
                  <th scope="col">{valueHeader}</th>
                </tr>
              </thead>
              <tbody>
                {weeks.map((w) => (
                  <tr key={w.weekStart}>
                    <th scope="row">Semana de {formatDayKey(w.weekStart)}</th>
                    <td>{formatInt(w.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
