'use client';
import React, { useEffect, useRef } from 'react';
import { Loader2, RotateCcw, type LucideIcon } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Display';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { DashboardDenied, DashboardLoading, DashboardNotFound } from '@/components/dashboards/DashboardStates';
import { useDashboard } from '@/components/dashboards/useDashboard';
import type { PanelQuery, PanelView } from '@/lib/paineis/params';
import { PeriodControls } from './PeriodControls';
import { usePanelQuery } from './usePanelQuery';
/**
 * Moldura de uma visão: título, controles de período, leitura da API da visão e os estados de carregamento,
 * acesso negado (403, com link para a Visão Geral), erro (com "Tentar de novo") e filtros inválidos na URL.
 * Ao trocar um filtro ou o período, os dados anteriores continuam na tela (marcados como "Atualizando") até chegarem
 * os novos: os controles não somem e o foco do teclado não se perde. Exige `<Suspense>` acima.
 */
export function PanelFrame<T>({
  view,
  title,
  subtitle,
  icon,
  children,
}: {
  view: PanelView;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  children: (data: T, query: PanelQuery) => React.ReactNode;
}) {
  const { query, error, dataUrl, setRange, clearHref } = usePanelQuery(view);
  const { state, reload } = useDashboard<T>(dataUrl);
  const last = useRef<T | null>(null);
  useEffect(() => {
    if (state.status === 'ok') last.current = state.data;
  }, [state]);
  let body: React.ReactNode;
  if (error || !query) {
    body = (
      <ErrorState
        tone="warning"
        title="Filtros inválidos"
        description={error ?? undefined}
        action={<ButtonLink href={clearHref}>Limpar filtros</ButtonLink>}
      />
    );
  } else if (state.status === 'ok' || (state.status === 'loading' && last.current !== null)) {
    // Mesma estrutura nos dois casos: os controles não são recriados e o foco do teclado se mantém.
    const loading = state.status === 'loading';
    const shown = (state.status === 'ok' ? state.data : last.current) as T;
    body = (
      <div aria-busy={loading || undefined} className="space-y-3">
        {loading ? (
          <p role="status" className="flex items-center gap-2 text-xs text-fg-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none text-primary-soft" aria-hidden="true" />
            Atualizando
          </p>
        ) : null}
        <div className={loading ? 'opacity-60 transition-opacity' : undefined}>{children(shown, query)}</div>
      </div>
    );
  } else if (state.status === 'loading') {
    body = <DashboardLoading />;
  } else if (state.status === 'denied') {
    body = <DashboardDenied />;
  } else if (state.status === 'notFound') {
    body = <DashboardNotFound />;
  } else {
    body = (
      <ErrorState
        title="Erro ao carregar o painel"
        description={state.message}
        action={
          <Button icon={RotateCcw} onClick={reload} className="mt-2">
            Tentar de novo
          </Button>
        }
      />
    );
  }
  return (
    <DashboardShell title={title} subtitle={subtitle} icon={icon} showPeriod={false}>
      {query ? <PeriodControls range={query.range} onChange={setRange} /> : null}
      {body}
    </DashboardShell>
  );
}
