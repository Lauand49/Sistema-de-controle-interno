'use client';
import React from 'react';
import Link from 'next/link';
import { ArrowRight, BellRing, Briefcase, CalendarClock, PackageCheck, PieChart } from 'lucide-react';
import { DeadlineTimeline } from '@/components/charts/DeadlineTimeline';
import { DonutChart, type DonutItem } from '@/components/charts/DonutChart';
import { LineSeries } from '@/components/charts/LineSeries';
import { DashboardSection, FOCUS_RING, SectionEmpty } from '@/components/dashboards/DashboardSection';
import { serializePanelQuery, type PanelQuery } from '@/lib/paineis/params';
import { STATUS_LABEL } from '@/lib/paineis/projetos-aggregate';
import { SCOPE_LABEL, type GeralDTO } from '@/lib/paineis/types';
import { IndicatorGrid } from './IndicatorGrid';
import { ArrowLink, GanhoNote, periodText } from './shared';
const STATUS_TONE: Record<string, DonutItem['tone']> = {
  aguardando_alocacao: 6,
  em_andamento: 5,
  atrasado: 'danger',
  concluido: 'success',
  cancelado: 4,
};
/**
 * Visão Geral. Acima da dobra: indicadores de decisão, entregas por período e situação dos projetos; abaixo, os prazos,
 * "Atenção agora" (só o que a pessoa pode abrir) e, só se a API trouxer `commercial`, o resumo comercial.
 */
export function GeralView({ data, query }: { data: GeralDTO; query: PanelQuery }) {
  const periodLabel = periodText(data.period);
  const projetosQs = serializePanelQuery({ view: 'projetos', range: query.range, filters: {} }).toString();
  const projetosHref = `/paineis/projetos${projetosQs ? `?${projetosQs}` : ''}`;
  const { deliveriesSeries, statusDistribution } = data.charts;
  return (
    <div className="space-y-6">
      <IndicatorGrid indicators={data.indicators} />
      <div className="grid gap-6 lg:grid-cols-3">
        <DashboardSection
          title="Entregas por período"
          icon={PackageCheck}
          description={`${SCOPE_LABEL.PERIODO}: projetos concluídos em ${periodLabel}`}
          className="min-w-0 lg:col-span-2"
          actions={<ArrowLink href={projetosHref}>Abrir Projetos</ArrowLink>}
        >
          <LineSeries
            title="Entregas por período"
            hideTitle
            scope="PERIODO"
            periodLabel={periodLabel}
            points={deliveriesSeries.buckets.map((b) => ({ key: b.start, label: b.label, value: b.count }))}
            pointHeader={deliveriesSeries.agrupar === 'mes' ? 'Mês' : 'Semana'}
            valueHeader="Projetos entregues"
            emptyMessage="Nenhuma entrega no período."
          />
        </DashboardSection>
        <DashboardSection title="Projetos por situação" icon={PieChart} description={`${SCOPE_LABEL.ATUAL}: todos os projetos`} className="min-w-0">
          <DonutChart
            title="Projetos por situação"
            hideTitle
            scope="ATUAL"
            totalLabel="Projetos"
            items={statusDistribution.items.map((i) => ({ key: i.key, label: STATUS_LABEL[i.key], value: i.count, tone: STATUS_TONE[i.key] ?? 6 }))}
            itemHeader="Situação"
            emptyMessage="Nenhum projeto ainda."
          />
        </DashboardSection>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <DashboardSection
          title="Próximos vencimentos"
          icon={CalendarClock}
          description={`${SCOPE_LABEL.ATUAL}: projetos ativos pelo prazo mais próximo`}
          className="min-w-0 lg:col-span-2"
        >
          <DeadlineTimeline
            title="Próximos vencimentos"
            hideTitle
            scope="ATUAL"
            groups={data.deadlines.groups.map((g) => ({ key: g.key, label: g.label, count: g.count, tone: g.key === 'atrasado' ? 'danger' : 'default' }))}
            emptyMessage="Nenhum projeto ativo."
          />
        </DashboardSection>
        <DashboardSection title="Atenção agora" icon={BellRing} description="Itens que pedem uma ação sua" className="min-w-0">
          {data.attention.items.length === 0 ? (
            <SectionEmpty>Nada pendente por aqui</SectionEmpty>
          ) : (
            <ul className="divide-y divide-border">
              {data.attention.items.map((item, i) => (
                <li key={`${item.kind}-${item.href}-${i}`}>
                  <Link href={item.href} className={`flex min-h-10 items-center justify-between gap-3 rounded-control py-2 hover:bg-surface-hover ${FOCUS_RING}`}>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-fg" title={item.title}>
                        {item.title}
                      </span>
                      {item.detail ? <span className="block truncate text-xs text-fg-muted">{item.detail}</span> : null}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>
      </div>
      {data.commercial ? (
        <DashboardSection
          title="Resumo comercial"
          icon={Briefcase}
          description={`${SCOPE_LABEL.PERIODO} (${periodLabel}) e situação atual das propostas`}
          actions={<ArrowLink href={data.commercial.href}>Abrir Negócios</ArrowLink>}
        >
          <div className="space-y-3">
            <IndicatorGrid indicators={data.commercial.indicators.map(({ note: _note, ...i }) => i)} />
            <GanhoNote note={data.commercial.note} />
          </div>
        </DashboardSection>
      ) : null}
    </div>
  );
}
