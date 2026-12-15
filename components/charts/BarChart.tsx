import React from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { formatInt } from '@/lib/dashboards/format';
import { ChartScopeLabel, type ChartScope, chartScopeText } from './ChartScope';

export type { ChartScope } from './ChartScope';

export interface BarChartItem {
  /** Chave estável (padrão: o rótulo). */
  key?: string;
  label: string;
  value: number;
  /** Complemento do rótulo, em texto discreto (ex.: "(fase final)"). */
  note?: string;
  /** Torna o rótulo um link focável. */
  href?: string;
  /** `danger` acrescenta o ícone de alerta: o destaque nunca depende só da cor. */
  tone?: 'default' | 'danger';
}

const FOCUS = 'rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/**
 * Gráfico de barras horizontais (R5). Cada barra tem o rótulo escrito acima e o número escrito ao lado; a largura é
 * proporcional ao maior valor. As barras se distinguem pelo rótulo (nunca só pela cor) e o destaque `danger` vem com
 * ícone. Há uma tabela equivalente `sr-only` com legenda e o rótulo de escopo ("Situação atual" ou "No período: …")
 * aparece em texto. Só tokens do Tailwind (temas claro e escuro); a largura acompanha o contêiner (cabe em 360 px).
 */
export function BarChart({
  title,
  scope,
  periodLabel,
  items,
  emptyMessage = 'Nada para exibir',
  hideTitle = false,
  ordered = false,
  itemHeader = 'Item',
  valueHeader = 'Quantidade',
  onSelect,
  selectedKey = null,
  className = '',
}: {
  title: string;
  scope: ChartScope;
  /** Rótulo do período, exigido quando `scope = 'PERIODO'` (ex.: "Últimos 30 dias"). */
  periodLabel?: string;
  items: readonly BarChartItem[];
  emptyMessage?: string;
  /** Esconde o título visível (a página já mostra um); a legenda da tabela continua com ele. */
  hideTitle?: boolean;
  /** Lista ordenada (`<ol>`) quando a ordem tem significado, como as fases de um funil. */
  ordered?: boolean;
  itemHeader?: string;
  valueHeader?: string;
  /** Torna cada rótulo um botão focável (aria-pressed) que seleciona a barra pela `key`. */
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
  className?: string;
}) {
  const max = items.reduce((m, item) => Math.max(m, item.value), 0);
  const List = ordered ? 'ol' : 'ul';

  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {hideTitle ? null : (
          <h3 className="text-sm font-semibold text-fg">
            {title}
          </h3>
        )}
        <ChartScopeLabel scope={scope} periodLabel={periodLabel} />
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-fg-muted">{emptyMessage}</p>
      ) : (
        <>
          <List className="space-y-2" aria-label={title}>
            {items.map((item) => {
              const pct = max > 0 ? (item.value / max) * 100 : 0;
              const width = item.value > 0 ? Math.max(pct, 2) : 0;
              return (
                <li key={item.key ?? item.label}>
                  <div className="flex min-w-0 items-center gap-1.5 text-xs">
                    {item.tone === 'danger' ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger-soft" aria-hidden="true" />
                    ) : null}
                    <span className="min-w-0 truncate text-fg" title={item.label}>
                      {onSelect ? (
                        <button
                          type="button"
                          aria-pressed={selectedKey === (item.key ?? item.label)}
                          aria-label={`${item.label}: ${formatInt(item.value)}`}
                          onClick={() => onSelect(item.key ?? item.label)}
                          className={`min-h-10 max-w-full truncate px-1 text-left font-medium text-fg hover:bg-surface-hover aria-pressed:bg-primary-subtle aria-pressed:text-primary-soft ${FOCUS}`}
                        >
                          {item.label}
                        </button>
                      ) : item.href ? (
                        <Link href={item.href} className={`font-medium text-primary-soft hover:text-fg ${FOCUS}`}>
                          {item.label}
                        </Link>
                      ) : (
                        item.label
                      )}
                      {item.note ? <span className="ml-1.5 text-fg-muted">{item.note}</span> : null}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div aria-hidden="true" className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-hover">
                      <div
                        className={`h-full rounded-full ${item.tone === 'danger' ? 'bg-danger' : 'bg-chart-1'}`}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                    <span className="w-10 shrink-0 text-right text-xs font-semibold tabular-nums text-fg">
                      {formatInt(item.value)}
                    </span>
                  </div>
                </li>
              );
            })}
          </List>
          {/* O sr-only fica no div: uma <table> ignora width: 1px e, mesmo invisível, alargava a página no celular. */}
          <div className="sr-only">
            <table>
              <caption>
                {title}. {chartScopeText(scope, periodLabel)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{itemHeader}</th>
                  <th scope="col">{valueHeader}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.key ?? item.label}>
                    <th scope="row">
                      {item.label}
                      {item.note ? ` ${item.note}` : ''}
                    </th>
                    <td>{formatInt(item.value)}</td>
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
