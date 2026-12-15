'use client';
import React, { Suspense } from 'react';
import { FolderKanban } from 'lucide-react';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { DashboardLoading } from '@/components/dashboards/DashboardStates';
import { PanelFrame } from '@/components/paineis/PanelFrame';
import { ProjetosView } from '@/components/paineis/ProjetosView';
import type { ProjetosDTO } from '@/lib/paineis/types';
/** Visão Projetos: prazos por setor, vencimentos, entregas e situação (Etapa 12). */
export default function PainelProjetosPage() {
  return (
    <Suspense
      fallback={
        <DashboardShell title="Projetos" icon={FolderKanban} showPeriod={false}>
          <DashboardLoading />
        </DashboardShell>
      }
    >
      <PanelFrame<ProjetosDTO> view="projetos" title="Projetos" subtitle="Prazos, situação e entregas" icon={FolderKanban}>
        {(data, query) => <ProjetosView data={data} query={query} />}
      </PanelFrame>
    </Suspense>
  );
}
