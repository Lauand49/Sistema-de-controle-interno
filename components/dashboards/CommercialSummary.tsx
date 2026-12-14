import React from 'react';
import { CheckCircle2, RotateCcw, Ban, XCircle, FileCheck2, FileClock, Briefcase, AlertTriangle } from 'lucide-react';
import { PERIOD_LABEL, formatInt } from '@/lib/dashboards/format';
import type { CommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import type { WonWeek } from '@/lib/dashboards/commercial-series';
import type { Periodo } from '@/lib/dashboards/period';
import { WeeklySeries } from '@/components/charts/WeeklySeries';
import { DashboardSection, SectionEmpty } from './DashboardSection';

/**
 * Indicadores do funil comercial da unidade de vendas (Req. 15.1, 15.9, 15.10). Só contagens: nenhum valor de
 * proposta ou de ganho aparece aqui, e ganho comercial não é faturamento nem projeto concluído.
 *
 * Carregamento e erro da requisição são do `DashboardStates` da página (mesma chamada do painel). Sem `metrics`
 * (resposta sem os indicadores) a seção mostra o aviso de indisponibilidade; com tudo zerado, o estado vazio.
 *
 * Série semanal de ganhos (Atividade no período, R3.3 a R3.5): vem pronta do servidor (`wonSeries`, soma = ganhos).
 * Omitida no período "tudo" ou sem ganhos no período, com o motivo em texto.
 */
export const WON_SERIES_ALL_PERIOD_MESSAGE = 'Escolha 7, 30 ou 90 dias para ver os ganhos por semana';
export const WON_SERIES_NO_WINS_MESSAGE = 'Sem ganhos no período';

export function CommercialSummary({
  metrics,
  periodo,
}: {
  metrics?: (CommercialMetrics & { wonSeries?: WonWeek[] | null }) | null;
  /** Período aplicado; define o rótulo da série e o motivo da omissão. */
  periodo?: Periodo;
}) {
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
      <WonSeriesBlock metrics={metrics} periodo={periodo} />
      <p className="mt-3 text-xs text-fg-muted">
        Ganho comercial não é faturamento recebido nem projeto concluído. Reaberturas e cancelamentos são contados na
        data em que ocorreram; propostas em aberto mostram a situação de agora, sem filtro de período.
      </p>
    </DashboardSection>
  );
}

function WonSeriesBlock({
  metrics,
  periodo,
}: {
  metrics: CommercialMetrics & { wonSeries?: WonWeek[] | null };
  periodo?: Periodo;
}) {
  const title = 'Ganhos comerciais por semana';
  const periodLabel = periodo ? PERIOD_LABEL[periodo] : 'período selecionado';
  let reason: string | null = null;
  if (periodo === 'tudo') reason = WON_SERIES_ALL_PERIOD_MESSAGE;
  else if (metrics.wonSeries && metrics.wonSeries.length > 0) reason = null;
  else if (metrics.wins === 0) reason = WON_SERIES_NO_WINS_MESSAGE;
  else return null;
  return (
    <div className="mt-4 rounded-control border border-border bg-surface-sunken/40 p-4">
      {reason ? (
        <>
          <h3 className="text-sm font-semibold text-fg">{title}</h3>
          <p className="mt-1 text-xs text-fg-muted">{reason}</p>
        </>
      ) : (
        <WeeklySeries title={title} periodLabel={periodLabel} weeks={metrics.wonSeries ?? []} valueHeader="Ganhos" />
      )}
    </div>
  );
}
