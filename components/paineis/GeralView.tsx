'use client';
import React, { useId, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BellRing, Briefcase } from 'lucide-react';
import { DashboardSection, FOCUS_RING, SectionEmpty } from '@/components/dashboards/DashboardSection';
import { serializePanelQuery, type PanelQuery } from '@/lib/paineis/params';
import { SCOPE_LABEL, type GeralDTO } from '@/lib/paineis/types';
import { IndicatorGrid } from './IndicatorGrid';
import { DeadlineStrip, DeliveriesChart, StatusChart } from './ProjectCharts';
import { ArrowLink, GanhoNote, LINK_CLASS, periodText } from './shared';

/** Quantos itens de "Atenção agora" aparecem antes de "Ver todos". */
export const ATTENTION_VISIBLE = 6;

/**
 * Visão Geral. Acima da dobra: indicadores de decisão, entregas por período e situação dos projetos; abaixo, os prazos,
 * "Atenção agora" (só o que a pessoa pode abrir, seis itens e "Ver todos") e, só se a API trouxer `commercial`, o resumo
 * comercial. Os cartões se alinham pelo topo.
 */
export function GeralView({ data, query }: { data: GeralDTO; query: PanelQuery }) {
  const periodLabel = periodText(data.period);
  const projetosQs = serializePanelQuery({ view: 'projetos', range: query.range, filters: {} }).toString();
  const projetosHref = `/paineis/projetos${projetosQs ? `?${projetosQs}` : ''}`;
  const { deliveriesSeries, statusDistribution } = data.charts;
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const items = data.attention.items;
  const shown = expanded ? items : items.slice(0, ATTENTION_VISIBLE);
  return (
    <div className="space-y-6">
      <IndicatorGrid indicators={data.indicators} period={data.period} />
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <DeliveriesChart series={deliveriesSeries} periodLabel={periodLabel} footer={<ArrowLink href={projetosHref}>Abrir Projetos</ArrowLink>} />
        </div>
        <div className="min-w-0">
          <StatusChart distribution={statusDistribution} emptyMessage="Nenhum projeto ainda." />
        </div>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <DeadlineStrip groups={data.deadlines.groups} emptyMessage="Nenhum projeto ativo." />
        </div>
        <DashboardSection title="Atenção agora" icon={BellRing} description="Itens que pedem uma ação sua" className="min-w-0">
          {items.length === 0 ? (
            <SectionEmpty>Nada pendente por aqui</SectionEmpty>
          ) : (
            <>
              <ul id={listId} className="divide-y divide-border">
                {shown.map((item, i) => (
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
              {items.length > ATTENTION_VISIBLE ? (
                <button type="button" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded((e) => !e)} className={`mt-2 ${LINK_CLASS}`}>
                  {expanded ? 'Mostrar menos' : `Ver todos (${items.length})`}
                </button>
              ) : null}
            </>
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
