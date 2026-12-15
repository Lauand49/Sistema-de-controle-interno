'use client';
import React, { Suspense } from 'react';
import { Briefcase } from 'lucide-react';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { DashboardLoading } from '@/components/dashboards/DashboardStates';
import { NegociosView } from '@/components/paineis/NegociosView';
import { PanelFrame } from '@/components/paineis/PanelFrame';
import type { NegociosDTO } from '@/lib/paineis/types';
/** Visão Negócios: propostas, ganhos e perdas, pipeline, conversão e volume de leads (Etapa 12). */
export default function PainelNegociosPage() {
  return (
    <Suspense
      fallback={
        <DashboardShell title="Negócios" icon={Briefcase} showPeriod={false}>
          <DashboardLoading />
        </DashboardShell>
      }
    >
      <PanelFrame<NegociosDTO> view="negocios" title="Negócios" subtitle="Propostas, ganhos e perdas do funil comercial" icon={Briefcase}>
        {(data, query) => <NegociosView data={data} query={query} />}
      </PanelFrame>
    </Suspense>
  );
}
