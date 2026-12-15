'use client';
import React, { Suspense } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { DashboardLoading } from '@/components/dashboards/DashboardStates';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { GeralView } from '@/components/paineis/GeralView';
import { PanelFrame } from '@/components/paineis/PanelFrame';
import type { GeralDTO } from '@/lib/paineis/types';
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
        {(data, query) => <GeralView data={data} query={query} />}
      </PanelFrame>
    </Suspense>
  );
}
