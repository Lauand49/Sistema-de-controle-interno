'use client';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Table2, X } from 'lucide-react';
import { chartScopeText, type ChartScope } from './ChartScope';
import { FOCUS, fmtInt } from './chart-kit';

export interface DataTableSpec {
  headers: readonly string[];
  rows: readonly { key: string; cells: readonly (string | number)[] }[];
}

/**
 * Moldura comum dos gráficos: título que nomeia a métrica, subtítulo (Situação atual ou período), total principal,
 * "Ver dados" (tabela com os mesmos valores; o foco volta ao botão ao fechar) e o gráfico. O valor nunca depende de tooltip.
 */
export function ChartFrame({
  title,
  scope,
  periodLabel,
  total,
  dataTable,
  children,
}: {
  title: string;
  scope: ChartScope;
  periodLabel?: string;
  /** Total principal em destaque (28 a 32 px), com o que ele conta. */
  total?: { value: number; label: string }[] | { value: number; label: string };
  dataTable?: DataTableSpec;
  children: React.ReactNode;
}) {
  const uid = useId();
  const titleId = `${uid}-t`;
  const panelId = `${uid}-d`;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) panel.current?.focus();
    else if (wasOpen.current) trigger.current?.focus();
    wasOpen.current = open;
  }, [open]);
  const totals = total ? (Array.isArray(total) ? total : [total]) : [];
  const subtitle = chartScopeText(scope, periodLabel);
  return (
    <section aria-labelledby={titleId} className="rounded-card border border-border bg-surface-raised p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 id={titleId} className="text-base font-semibold text-fg">
            {title}
          </h3>
          <p className="text-sm text-fg-muted">{subtitle}</p>
        </div>
        {dataTable && (
          <button
            ref={trigger}
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 rounded-control border border-border px-2.5 py-1.5 text-sm text-fg-muted hover:bg-surface-hover hover:text-fg ${FOCUS}`}
          >
            <Table2 className="h-4 w-4" aria-hidden="true" />
            Ver dados
          </button>
        )}
      </header>
      {totals.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
          {totals.map((t) => (
            <p key={t.label} className="text-sm text-fg-muted">
              <span className="block text-3xl font-semibold leading-tight tabular-nums text-fg">{fmtInt(t.value)}</span>
              {t.label}
            </p>
          ))}
        </div>
      )}
      <div className="mt-4">{children}</div>
      {dataTable && open && (
        <div
          id={panelId}
          ref={panel}
          tabIndex={-1}
          role="region"
          aria-label={`Dados de ${title}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          className={`mt-4 rounded-control border border-border p-3 ${FOCUS}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-fg">Dados de {title}</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={`inline-flex items-center gap-1 rounded-control px-2 py-1 text-sm text-fg-muted hover:text-fg ${FOCUS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Fechar
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                {title}. {subtitle}
              </caption>
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  {dataTable.headers.map((h, i) => (
                    <th key={`${h}-${i}`} scope="col" className={`py-1.5 pr-3 font-medium ${i > 0 ? 'text-right' : ''}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dataTable.rows.map((r) => (
                  <tr key={r.key} className="border-b border-border last:border-0">
                    {r.cells.map((c, i) =>
                      i === 0 ? (
                        <th key={i} scope="row" className="py-1.5 pr-3 font-normal text-fg">
                          {c}
                        </th>
                      ) : (
                        <td key={i} className="py-1.5 pr-3 text-right tabular-nums text-fg">
                          {typeof c === 'number' ? fmtInt(c) : c}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
