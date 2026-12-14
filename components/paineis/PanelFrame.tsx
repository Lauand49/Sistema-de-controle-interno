'use client';
import React from 'react';
import { ButtonLink } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Display';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { DashboardStates } from '@/components/dashboards/DashboardStates';
import { useDashboard } from '@/components/dashboards/useDashboard';
import type { PanelQuery, PanelView } from '@/lib/paineis/params';
import type { LucideIcon } from 'lucide-react';
import { PeriodControls } from './PeriodControls';
import { usePanelQuery } from './usePanelQuery';

/**
 * Moldura de uma visão: título, controles de período, leitura da API da visão e os estados de carregamento,
 * acesso negado (403, com link para a Visão Geral), erro (com "Tentar novamente") e filtros inválidos na URL.
 * Exige `<Suspense>` acima (usa `useSearchParams`).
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
  const { query, error, apiUrl, setRange, clearHref } = usePanelQuery(view);
  const { state, reload } = useDashboard<T>(apiUrl);
  return (
    <DashboardShell title={title} subtitle={subtitle} icon={icon} showPeriod={false}>
      {query ? <PeriodControls range={query.range} onChange={setRange} /> : null}
      {error || !query ? (
        <ErrorState
          tone="warning"
          title="Filtros inválidos"
          description={error ?? undefined}
          action={<ButtonLink href={clearHref}>Limpar filtros</ButtonLink>}
        />
      ) : (
        <DashboardStates state={state} onRetry={reload}>
          {(data) => children(data, query)}
        </DashboardStates>
      )}
    </DashboardShell>
  );
}
