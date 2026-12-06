import React from 'react';
import { CheckCircle2, RotateCcw, XCircle, FileCheck2, FileClock } from 'lucide-react';
import { formatInt } from '@/lib/dashboards/format';
import type { CommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { DashboardSection } from './DashboardSection';

export function CommercialSummary({ metrics }: { metrics: CommercialMetrics }) {
  const items = [
    { label: 'Ganhos no período', value: metrics.wins, icon: CheckCircle2 },
    { label: 'Reaberturas', value: metrics.reopened, icon: RotateCcw },
    { label: 'Cancelamentos comerciais', value: metrics.cancelled, icon: XCircle },
    { label: 'Perdidos no período', value: metrics.lost, icon: XCircle },
    { label: 'Propostas concluídas no período', value: metrics.proposalsCompleted, icon: FileCheck2 },
    { label: 'Propostas em aberto agora', value: metrics.proposalsOpenNow, icon: FileClock },
  ];
  return <DashboardSection title="Funil comercial" icon={FileCheck2} description="Indicadores de vendas no período selecionado">
    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map(({ label, value, icon: Icon }) => <div key={label} className="rounded-control border border-border bg-surface-sunken/40 p-4">
        <dt className="flex items-center gap-2 text-xs text-fg-muted"><Icon className="h-4 w-4 text-primary" aria-hidden="true" />{label}</dt>
        <dd className="mt-2 text-2xl font-semibold tabular-nums text-fg">{formatInt(value)}</dd>
      </div>)}
    </dl>
    <p className="mt-3 text-xs text-fg-muted">Ganho comercial não significa faturamento recebido nem projeto concluído.</p>
  </DashboardSection>;
}
