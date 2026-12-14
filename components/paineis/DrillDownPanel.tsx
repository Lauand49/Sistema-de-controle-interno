'use client';
import React, { useEffect, useId, useRef } from 'react';
import Link from 'next/link';
import { ArrowRight, EyeOff, RotateCcw, X } from 'lucide-react';
import { ChartScopeLabel, type ChartScope } from '@/components/charts/ChartScope';
import { Button } from '@/components/ui/Button';
import { ErrorState, LoadingState } from '@/components/ui/Display';
import { useDashboard } from '@/components/dashboards/useDashboard';
import { formatInt } from '@/lib/dashboards/format';
import { pluralize } from '@/lib/ui/format';
export interface DrillRow {
  key: string;
  title: string;
  /** Linha de apoio (etapa, responsável, prazo...). */
  detail?: string;
  /** Texto de destaque à direita (série, situação). */
  badge?: string;
  href?: string;
}
export interface DrillResponse<T> {
  total: number;
  items: T[];
  /** Itens do recorte de projetos que a pessoa não pode ver em detalhe (só a contagem). */
  hiddenCount?: number;
}
/**
 * Lista do recorte de um gráfico. O número no cabeçalho é o `total` devolvido pela API do MESMO agregador do gráfico,
 * então coincide com o valor do elemento clicado. Fecha com Esc e com o botão "Fechar"; ao abrir leva o foco para o
 * título da lista e, ao fechar, devolve o foco ao elemento que a abriu. Itens que a pessoa não pode ver em detalhe
 * entram só como contagem, com a explicação em texto.
 */
export function DrillDownPanel<T>({
  title,
  scope,
  periodLabel,
  url,
  noun,
  toRow,
  onClose,
}: {
  /** Rótulo do recorte (ex.: "Ganhos comerciais, 19/05/2026 a 25/05/2026"). */
  title: string;
  scope: ChartScope;
  periodLabel?: string;
  url: string;
  noun: [singular: string, plural: string];
  toRow: (item: T) => DrillRow;
  onClose: () => void;
}) {
  const headingId = useId();
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const { state, reload } = useDashboard<DrillResponse<T>>(url);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // A cada recorte novo: lembra quem abriu (se o foco está fora do painel) e leva o foco para o título.
  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !root.current?.contains(active)) opener.current = active;
    heading.current?.focus();
    if (typeof root.current?.scrollIntoView === 'function') root.current.scrollIntoView({ block: 'nearest' });
  }, [title]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const target = opener.current;
      if (target?.isConnected) target.focus();
    };
  }, []);
  const hidden = state.status === 'ok' ? (state.data.hiddenCount ?? 0) : 0;
  return (
    <section
      ref={root}
      aria-labelledby={headingId}
      className="rounded-card border border-primary/40 bg-surface-raised p-4 shadow-card sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id={headingId}
            ref={heading}
            tabIndex={-1}
            className="break-words text-base font-semibold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {title}
          </h2>
          <ChartScopeLabel scope={scope} periodLabel={periodLabel} />
        </div>
        <Button variant="secondary" size="sm" icon={X} onClick={onClose} aria-label="Fechar lista">
          Fechar
        </Button>
      </div>
      <div className="mt-3" aria-live="polite">
        {state.status === 'loading' ? (
          <LoadingState label="Carregando lista" className="p-4" />
        ) : state.status === 'denied' ? (
          <ErrorState tone="warning" title="Sem permissão" description="Você não tem permissão para ver esta lista." />
        ) : state.status === 'error' || state.status === 'notFound' ? (
          <ErrorState
            title="Não foi possível carregar a lista"
            description={state.status === 'error' ? state.message : undefined}
            action={
              <Button icon={RotateCcw} onClick={reload}>
                Tentar de novo
              </Button>
            }
          />
        ) : (
          <>
            <p className="text-sm font-semibold text-fg" data-testid="drill-count">
              {formatInt(state.data.total)} {pluralize(state.data.total, noun[0], noun[1])}
            </p>
            {state.data.items.length === 0 && hidden === 0 ? (
              <p className="mt-2 text-sm text-fg-muted">Nenhum item neste recorte.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {state.data.items.map((item) => {
                  const row = toRow(item);
                  const body = (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-fg" title={row.title}>
                          {row.title}
                        </span>
                        {row.detail ? <span className="block truncate text-xs text-fg-muted">{row.detail}</span> : null}
                      </span>
                      {row.badge ? <span className="shrink-0 text-xs font-medium text-fg-muted">{row.badge}</span> : null}
                      {row.href ? <ArrowRight className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" /> : null}
                    </>
                  );
                  const base = 'flex min-h-10 items-center gap-3 rounded-control py-2';
                  return (
                    <li key={row.key}>
                      {row.href ? (
                        <Link href={row.href} className={`${base} hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus`}>
                          {body}
                        </Link>
                      ) : (
                        <div className={base}>{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {hidden > 0 ? (
              <p className="mt-3 flex items-start gap-2 rounded-control bg-surface-sunken p-3 text-xs text-fg-muted">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {formatInt(hidden)} {pluralize(hidden, 'item que você não tem', 'itens que você não tem')} permissão de detalhar. Eles contam no total, mas
                  não aparecem na lista.
                </span>
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
