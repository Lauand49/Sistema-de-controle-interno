'use client';
/**
 * Gráficos de projetos usados pelas visões Geral e Projetos (Lote 4): entregas por período (colunas), projetos por
 * situação (barras horizontais) e próximos vencimentos (faixa de contadores). Cada um traz total no cabeçalho, escopo,
 * "Ver dados" e valores em texto; a seleção (lista do recorte) só existe quando `onSelect` é passado.
 */
import React from 'react';
import { ChartFrame, type DataTableSpec } from '@/components/charts/ChartFrame';
import { ColumnChart, type ColumnItem } from '@/components/charts/ColumnChart';
import { CounterStrip } from '@/components/charts/CounterStrip';
import { HorizontalBars } from '@/components/charts/HorizontalBars';
import { SectionEmpty } from '@/components/dashboards/DashboardSection';
import { formatDayKey } from '@/lib/dashboards/format';
import type { Prazo } from '@/lib/paineis/params';
import { PRAZO_ORDER, STATUS_LABEL, type DeadlineBucketsDTO, type DeliveriesSeriesDTO, type StatusDistributionDTO } from '@/lib/paineis/projetos-aggregate';

const range = (start: string, end: string) => `${formatDayKey(start)} a ${formatDayKey(end)}`;

/** "1 entrega no período", "N entregas no período", "0 entregas no período". */
export function deliveriesTotalLabel(total: number): string {
  return total === 1 ? 'entrega no período' : 'entregas no período';
}

export function DeliveriesChart({
  series,
  periodLabel,
  selectedKey,
  onSelect,
  footer,
}: {
  series: DeliveriesSeriesDTO;
  periodLabel: string;
  selectedKey?: string | null;
  /** Só colunas com valor positivo são acionáveis. */
  onSelect?: (bucketStart: string) => void;
  footer?: React.ReactNode;
}) {
  const mes = series.agrupar === 'mes';
  const items: ColumnItem[] = series.buckets.map((b) => ({ key: b.start, label: b.label, context: range(b.start, b.end), value: b.count }));
  const dataTable: DataTableSpec = {
    headers: [mes ? 'Mês' : 'Semana', 'Intervalo', 'Projetos entregues'],
    rows: series.buckets.map((b) => ({ key: b.start, cells: [b.label, range(b.start, b.end), b.count] })),
  };
  return (
    <ChartFrame
      title="Entregas por período"
      scope="PERIODO"
      periodLabel={periodLabel}
      total={{ value: series.total, label: deliveriesTotalLabel(series.total) }}
      dataTable={dataTable}
    >
      {items.length === 0 ? (
        <SectionEmpty>Nenhuma entrega no período.</SectionEmpty>
      ) : (
        <>
          <ColumnChart
            items={items}
            ariaLabel={`Entregas por período, uma coluna por ${mes ? 'mês' : 'semana'}`}
            selectedKey={selectedKey}
            onSelect={onSelect ? (it) => onSelect(it.key) : undefined}
          />
          <p className="mt-2 text-sm text-fg-muted">
            {mes
              ? 'Cada coluna é um mês do calendário; o primeiro e o último podem ser parciais.'
              : 'Cada coluna é uma semana (7 dias) que começa na data indicada; a última pode ter menos dias.'}{' '}
            Passe o mouse ou abra &quot;Ver dados&quot; para ver o intervalo exato.
          </p>
        </>
      )}
      {footer ? <div className="mt-3">{footer}</div> : null}
    </ChartFrame>
  );
}

export function StatusChart({
  distribution,
  selectedKey,
  onSelect,
  emptyMessage,
}: {
  distribution: StatusDistributionDTO;
  selectedKey?: string | null;
  onSelect?: (key: StatusDistributionDTO['items'][number]['key']) => void;
  emptyMessage: string;
}) {
  const { total } = distribution;
  const dataTable: DataTableSpec = {
    headers: ['Situação', 'Projetos'],
    rows: distribution.items.map((i) => ({ key: i.key, cells: [STATUS_LABEL[i.key], i.count] })),
  };
  return (
    <ChartFrame title="Projetos por situação" scope="ATUAL" total={{ value: total, label: total === 1 ? 'projeto' : 'projetos' }} dataTable={dataTable}>
      {total === 0 ? (
        <SectionEmpty>{emptyMessage}</SectionEmpty>
      ) : (
        <HorizontalBars
          ariaLabel="Projetos por situação"
          items={distribution.items.map((i) => ({
            key: i.key,
            label: STATUS_LABEL[i.key],
            value: i.count,
            highlight: i.key === 'atrasado',
            selected: selectedKey === i.key,
            onSelect: onSelect && i.count > 0 ? () => onSelect(i.key) : undefined,
          }))}
        />
      )}
    </ChartFrame>
  );
}

/** Rótulos da faixa. "Hoje" e "Próximos 7 dias" são faixas separadas; o indicador de 7 dias soma as duas. */
export const STRIP_LABEL: Record<Prazo, string> = {
  atrasado: 'Atrasados',
  hoje: 'Hoje',
  '7d': 'Próximos 7 dias',
  '30d': '8 a 30 dias',
  depois: 'Depois de 30 dias',
};

export function DeadlineStrip({
  groups,
  selectedKey,
  onSelect,
  emptyMessage,
}: {
  groups: DeadlineBucketsDTO['groups'];
  selectedKey?: string | null;
  onSelect?: (key: Prazo) => void;
  emptyMessage: string;
}) {
  const count = (key: Prazo) => groups.find((g) => g.key === key)?.count ?? 0;
  const total = PRAZO_ORDER.reduce((sum, k) => sum + count(k), 0);
  const dataTable: DataTableSpec = {
    headers: ['Faixa de prazo', 'Projetos'],
    rows: PRAZO_ORDER.map((k) => ({ key: k, cells: [STRIP_LABEL[k], count(k)] })),
  };
  return (
    <ChartFrame
      title="Próximos vencimentos"
      scope="ATUAL"
      total={{ value: total, label: total === 1 ? 'projeto ativo com prazo' : 'projetos ativos com prazo' }}
      dataTable={dataTable}
    >
      {total === 0 ? (
        <SectionEmpty>{emptyMessage}</SectionEmpty>
      ) : (
        <>
          <CounterStrip
            ariaLabel="Próximos vencimentos por faixa de prazo"
            items={PRAZO_ORDER.map((k) => ({
              key: k,
              label: STRIP_LABEL[k],
              value: count(k),
              danger: k === 'atrasado',
              selected: selectedKey === k,
              onSelect: onSelect && count(k) > 0 ? () => onSelect(k) : undefined,
            }))}
          />
          <p className="mt-3 text-sm text-fg-muted" data-testid="deadline-legend">
            &quot;Próximos 7 dias&quot; começa amanhã: quem vence hoje fica em &quot;Hoje&quot;. O indicador &quot;Vencem em até 7 dias&quot; soma Hoje e
            Próximos 7 dias ({count('hoje') + count('7d')}) e não inclui Atrasados.
          </p>
        </>
      )}
    </ChartFrame>
  );
}
