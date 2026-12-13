'use client';

import React from 'react';
import { Kanban } from 'lucide-react';
import { formatInt } from '@/lib/dashboards/format';
import type { PhaseCountDTO } from '@/lib/dashboards/types';
import { BarChart } from '@/components/charts/BarChart';
import { DashboardSection, SectionEmpty } from './DashboardSection';

export interface PipePhasesItem {
  id: string;
  name: string;
  /** Unidade dona do funil (painel do membro). */
  unitName?: string;
  phases: PhaseCountDTO[];
}

/**
 * Cards por fase de cada funil (Situação atual), com as fases na ordem de `order`, incluindo fases com zero
 * cards (Req. 4.2, 5.2, 8.3; R3.1). As contagens vêm do servidor, que não conta Card cancelado em Etapa de GANHO.
 * O gráfico escreve nome e número de cada fase em texto e traz a tabela equivalente (R5).
 */
export function PipePhases({
  pipes,
  title = 'Funis',
  emptyMessage = 'Nenhum funil nesta unidade',
}: {
  pipes: PipePhasesItem[];
  title?: string;
  emptyMessage?: string;
}) {
  return (
    <DashboardSection title={title} icon={Kanban} description="Quantidade atual de cards em cada fase">
      {pipes.length === 0 ? (
        <SectionEmpty>{emptyMessage}</SectionEmpty>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {pipes.map((pipe) => (
            <PipeCard key={pipe.id} pipe={pipe} />
          ))}
        </div>
      )}
    </DashboardSection>
  );
}

function PipeCard({ pipe }: { pipe: PipePhasesItem }) {
  const phases = [...pipe.phases].sort((a, b) => a.order - b.order);
  const total = phases.reduce((s, p) => s + p.cards, 0);
  return (
    <div className="min-w-0 rounded-control border border-border bg-surface-sunken/40 p-4">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="truncate text-sm font-semibold text-fg">
          {pipe.name}
          {pipe.unitName ? <span className="ml-2 text-xs font-normal text-fg-muted">{pipe.unitName}</span> : null}
        </h3>
        <span className="shrink-0 text-xs text-fg-muted">{formatInt(total)} cards</span>
      </div>
      <BarChart
        title={`Cards por fase: ${pipe.name}`}
        hideTitle
        ordered
        scope="ATUAL"
        itemHeader="Fase"
        valueHeader="Cards"
        emptyMessage="Nenhuma fase neste funil"
        items={phases.map((phase) => ({
          key: phase.id,
          label: phase.name,
          value: phase.cards,
          note: phase.isFinal ? '(fase final)' : undefined,
        }))}
      />
    </div>
  );
}
