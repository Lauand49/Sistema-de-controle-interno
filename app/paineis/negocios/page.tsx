'use client';
import React, { Suspense } from 'react';
import { Briefcase } from 'lucide-react';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { DashboardLoading } from '@/components/dashboards/DashboardStates';
import { IndicatorGrid } from '@/components/paineis/IndicatorGrid';
import { PanelFrame } from '@/components/paineis/PanelFrame';
import type { NegociosDTO } from '@/lib/paineis/types';

/** Visão Negócios: indicadores comerciais oficiais (Etapa 12; gráficos e filtros no Lote 2). */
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
        {(data) => <IndicatorGrid indicators={data.indicators} />}
      </PanelFrame>
    </Suspense>
  );
}
