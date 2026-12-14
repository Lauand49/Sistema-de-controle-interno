import React from 'react';
import { CheckCircle2, RotateCcw, Ban, XCircle, FileCheck2, FileClock, Briefcase, AlertTriangle } from 'lucide-react';
import { formatInt } from '@/lib/dashboards/format';
import type { CommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { DashboardSection, SectionEmpty } from './DashboardSection';

/**
 * Indicadores do funil comercial da unidade de vendas (Req. 15.1, 15.9, 15.10). Só contagens: nenhum valor de
 * proposta ou de ganho aparece aqui, e ganho comercial não é faturamento nem projeto concluído.
 *
 * Carregamento e erro da requisição são do `DashboardStates` da página (mesma chamada do painel). Sem `metrics`
 * (resposta sem os indicadores) a seção mostra o aviso de indisponibilidade; com tudo zerado, o estado vazio.
 */
export function CommercialSummary({ metrics }: { metrics?: CommercialMetrics | null }) {
  if (!metrics) {
    return (
      <DashboardSection title="Funil comercial" icon={Briefcase} description="Indicadores de vendas">
        <p role="alert" className="flex items-center gap-2 rounded-control border border-warning/40 bg-warning-subtle px-4 py-3 text-sm text-fg">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          Os indicadores comerciais não estão disponíveis no momento.
        </p>
      </DashboardSection>
    );
  }
  const inPeriod = [
    { label: 'Ganhos no período', value: metrics.wins, icon: CheckCircle2 },
    { label: 'Reaberturas no período', value: metrics.reopened, icon: RotateCcw },
    { label: 'Cancelamentos comerciais no período', value: metrics.cancelled, icon: Ban },
    { label: 'Perdidos no período', value: metrics.lost, icon: XCircle },
    { label: 'Propostas concluídas no período', value: metrics.proposalsCompleted, icon: FileCheck2 },
  ];
  const items = [...inPeriod, { label: 'Propostas em aberto agora', value: metrics.proposalsOpenNow, icon: FileClock }];
  const empty = items.every((item) => item.value === 0);
  return (
    <DashboardSection title="Funil comercial" icon={Briefcase} description="Indicadores de vendas no período selecionado">
      {empty ? (
        <SectionEmpty>Nenhum evento comercial no período e nenhuma proposta em aberto</SectionEmpty>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-control border border-border bg-surface-sunken/40 p-4">
              <dt className="flex items-center gap-2 text-xs text-fg-muted">
                <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
                {label}
              </dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums text-fg">{formatInt(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-3 text-xs text-fg-muted">
        Ganho comercial não é faturamento recebido nem projeto concluído. Reaberturas e cancelamentos são contados na
        data em que ocorreram; propostas em aberto mostram a situação de agora, sem filtro de período.
      </p>
    </DashboardSection>
  );
}
