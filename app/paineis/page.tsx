'use client';
import React, { Suspense } from 'react';
import Link from 'next/link';
import { ArrowRight, BellRing, Briefcase, LayoutDashboard } from 'lucide-react';
import { DashboardSection, FOCUS_RING, SectionEmpty } from '@/components/dashboards/DashboardSection';
import { DashboardLoading } from '@/components/dashboards/DashboardStates';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { IndicatorGrid } from '@/components/paineis/IndicatorGrid';
import { DeadlineGroups } from '@/components/paineis/DeadlineGroups';
import { PanelFrame } from '@/components/paineis/PanelFrame';
import { SCOPE_LABEL, type GeralDTO } from '@/lib/paineis/types';

/** Visão Geral: estado dos projetos e o que exige ação da pessoa (Etapa 12). */
export default function PainelGeralPage() {
  return (
    <Suspense
      fallback={
        <DashboardShell title="Painéis" icon={LayoutDashboard} showPeriod={false}>
          <DashboardLoading />
        </DashboardShell>
      }
    >
      <PanelFrame<GeralDTO> view="geral" title="Visão geral" subtitle="Projetos e o que precisa da sua atenção" icon={LayoutDashboard}>
        {(data) => (
          <div className="space-y-6">
            <IndicatorGrid indicators={data.indicators} tone={{ projetosAtrasados: 'danger' }} />
            <DeadlineGroups groups={data.deadlines.groups} />
            <DashboardSection title="Atenção agora" icon={BellRing} description="Itens que pedem uma ação sua">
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
            {data.commercial ? (
              <DashboardSection
                title="Resumo comercial"
                icon={Briefcase}
                description={`${SCOPE_LABEL.PERIODO} e situação atual das propostas`}
                actions={
                  <Link href={data.commercial.href} className={`inline-flex min-h-10 items-center gap-1 rounded-control text-sm font-semibold text-primary-soft hover:text-fg ${FOCUS_RING}`}>
                    Abrir Negócios
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              >
                <IndicatorGrid indicators={data.commercial.indicators} />
              </DashboardSection>
            ) : null}
          </div>
        )}
      </PanelFrame>
    </Suspense>
  );
}
