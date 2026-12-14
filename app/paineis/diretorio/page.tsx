'use client';
import { ButtonLink } from '@/components/ui/Button';
import React, { Suspense } from 'react';
import Link from 'next/link';
import { Building2, ChevronRight, Crown, Layers, LayoutDashboard, UserRound, Users } from 'lucide-react';
import { DashboardShell } from '@/components/dashboards/DashboardShell';
import { DashboardError, DashboardStates } from '@/components/dashboards/DashboardStates';
import { DashboardSection, FOCUS_RING, SectionEmpty } from '@/components/dashboards/DashboardSection';
import { MemberSearchList } from '@/components/dashboards/MemberSearchList';
import { useDashboard } from '@/components/dashboards/useDashboard';
import { PeriodSelector, usePeriodo } from '@/components/dashboards/PeriodSelector';
import { CommercialSummary } from '@/components/dashboards/CommercialSummary';
import { ExecutionDashboardSection } from '@/components/execucao/ExecutionDashboardSection';
import { LoadingState } from '@/components/ui/Display';
import { useProfile } from '@/contexts/ProfileContext';
import { canViewUnitDashboard, isGlobal } from '@/lib/permissions';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { dashboardPages, dashboardUrls } from '@/lib/dashboards/client-api';
import type { HubDTO, UnitDashboardDTO, UnitRef } from '@/lib/dashboards/types';

/**
 * Tela_Hub: lista os painéis que o usuário da sessão pode abrir (Req. 9.1–9.3).
 * A API decide as permissões; a tela só exibe o que recebeu.
 */
export default function PaineisHubPage() {
  const { state, reload } = useDashboard<HubDTO>(dashboardUrls.hub());
  const { currentProfile } = useProfile();
  // A interface só orienta: cada API decide a permissão de novo no servidor.
  const showPresidency = isGlobal(currentProfile);

  return (
    <DashboardShell
      title="Diretório"
      subtitle="Painéis de departamentos, setores e membros"
      icon={LayoutDashboard}
      showPeriod={false}
      actions={
        state.status === 'ok' ? (
          <ButtonLink size="md" href={dashboardPages.member(state.data.me.id)}>
            <UserRound className="h-4 w-4" aria-hidden="true" />
            Meu painel
          </ButtonLink>
        ) : null
      }
    >
      <DashboardStates state={state} onRetry={reload}>
        {(data) => (
          <div className="space-y-6">
            {showPresidency ? (
              <Suspense fallback={<LoadingState label="Carregando visão da Presidência…" />}>
                <PresidencyView showCommercial={canViewUnitDashboard(currentProfile, COMMERCIAL_CONFIG.salesUnitCode)} />
              </Suspense>
            ) : null}
            <UnitSection
              title="Departamentos"
              icon={Building2}
              units={data.departments}
              emptyText="Nenhum painel de departamento disponível"
            />
            <UnitSection
              title="Setores"
              icon={Layers}
              units={data.sectors}
              emptyText="Nenhum painel de setor disponível"
            />
            {data.members !== null ? (
              <DashboardSection title="Membros" icon={Users} description="Painéis individuais dos membros ativos">
                <MemberSearchList members={data.members} />
              </DashboardSection>
            ) : null}
          </div>
        )}
      </DashboardStates>
    </DashboardShell>
  );
}

function UnitSection({
  title,
  icon,
  units,
  emptyText,
}: {
  title: string;
  icon: typeof Building2;
  units: UnitRef[];
  emptyText: string;
}) {
  return (
    <DashboardSection title={title} icon={icon}>
      {units.length === 0 ? (
        <SectionEmpty>{emptyText}</SectionEmpty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {units.map((unit) => (
            <li key={unit.code}>
              <Link
                href={dashboardPages.unit(unit.code)}
                className={`group flex items-center justify-between gap-3 rounded-card border border-border bg-surface-sunken/40 px-4 py-3 transition-colors hover:border-primary/40 hover:bg-surface-raised ${FOCUS_RING}`}
              >
                <span className="truncate text-sm font-semibold text-fg">{unit.name}</span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-fg-muted transition-colors group-hover:text-primary-soft"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </DashboardSection>
  );
}

/**
 * Visão da Presidência (R4.3): reúne os indicadores comerciais da unidade de vendas e a execução de projetos, com o
 * mesmo seletor de período. Usa as mesmas APIs dos painéis (`/api/dashboards/units/[code]` e `/api/dashboards/execucao`).
 */
function PresidencyView({ showCommercial }: { showCommercial: boolean }) {
  const headingId = React.useId();
  return (
    <div role="region" aria-labelledby={headingId} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="flex items-center gap-2 text-lg font-semibold text-fg">
          <Crown className="h-5 w-5 text-primary-soft" aria-hidden="true" />
          Visão da Presidência
        </h2>
        <PeriodSelector />
      </div>
      {showCommercial ? <PresidencyCommercial /> : null}
      <ExecutionDashboardSection showPeriodSelector={false} />
    </div>
  );
}

function PresidencyCommercial() {
  const { periodo, ready } = usePeriodo();
  const code = COMMERCIAL_CONFIG.salesUnitCode;
  const { state, reload } = useDashboard<UnitDashboardDTO>(ready ? dashboardUrls.unit(code, periodo) : null);
  if (state.status === 'loading') return <LoadingState label="Carregando indicadores comerciais…" />;
  if (state.status !== 'ok') {
    return <DashboardError message="Não foi possível carregar os indicadores comerciais." onRetry={reload} />;
  }
  return <CommercialSummary metrics={state.data.commercial} periodo={state.data.period.key} />;
}
