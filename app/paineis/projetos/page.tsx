'use client';
import React, { Suspense } from 'react';
import { ClipboardList, FolderKanban } from 'lucide-react';
import { DashboardSection } from '@/components/dashboards/DashboardSection';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { DashboardLoading } from '@/components/dashboards/DashboardStates';
import { DeadlineGroups } from '@/components/paineis/DeadlineGroups';
import { IndicatorGrid } from '@/components/paineis/IndicatorGrid';
import { PanelFrame } from '@/components/paineis/PanelFrame';
import { StatCard } from '@/components/ui/Display';
import { formatBRL } from '@/lib/ui/format';
import { formatInt } from '@/lib/dashboards/format';
import { SCOPE_LABEL, type ProjetosDTO } from '@/lib/paineis/types';

const STATUS_LABEL: Record<string, string> = {
  aguardando_alocacao: 'Aguardando alocação',
  em_andamento: 'Em andamento',
  atrasado: 'Atrasados',
  concluido: 'Concluídos',
  cancelado: 'Cancelados',
};

/** Visão Projetos: indicadores, prazos e situação (Etapa 12; gráficos e filtros no Lote 2). */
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
        {(data) => {
          const { scope: _scope, ...counts } = data.statusCounts;
          return (
            <div className="space-y-6">
              <IndicatorGrid indicators={data.indicators} tone={{ projetosAtrasados: 'danger' }} />
              <DeadlineGroups groups={data.deadlines.groups} />
              <DashboardSection title="Projetos por situação" icon={ClipboardList} description={`${SCOPE_LABEL.ATUAL}`}>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {Object.entries(counts).map(([key, value]) => (
                    <li key={key}>
                      <StatCard label={STATUS_LABEL[key] ?? key} value={formatInt(value)} tone={key === 'atrasado' ? 'danger' : 'default'} className="h-full" />
                    </li>
                  ))}
                </ul>
              </DashboardSection>
              {data.detail ? (
                <DashboardSection title="Detalhe dos seus projetos" icon={ClipboardList} description="Só dos projetos que você pode ver em detalhe">
                  <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
                    <li>
                      <StatCard label="Etapas atrasadas" value={formatInt(data.detail.lateStages)} tone="danger" hint={SCOPE_LABEL.ATUAL} className="h-full" />
                    </li>
                    <li>
                      <StatCard label="Pendências do cliente" value={formatInt(data.detail.openClientPendencies)} tone="warning" hint={SCOPE_LABEL.ATUAL} className="h-full" />
                    </li>
                    <li>
                      <StatCard
                        label={data.detail.completedValue.label}
                        value={formatBRL(data.detail.completedValue.total)}
                        hint={`${SCOPE_LABEL.PERIODO} · ${formatInt(data.detail.completedValue.projects)} projetos`}
                        className="h-full"
                      />
                    </li>
                  </ul>
                  <p className="mt-3 text-xs text-fg-muted">{data.detail.completedValue.note}</p>
                </DashboardSection>
              ) : null}
            </div>
          );
        }}
      </PanelFrame>
    </Suspense>
  );
}
