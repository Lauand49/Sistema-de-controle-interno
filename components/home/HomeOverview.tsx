'use client';

import React, { useId } from 'react';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ClipboardList,
  FileText,
  FolderKanban,
  Kanban,
  Send,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, StatCard } from '@/components/ui/Display';
import { Button } from '@/components/ui/Button';
import { useDashboard } from '@/components/dashboards/useDashboard';
import { PERIOD_LABEL, formatDayKey, formatInt } from '@/lib/dashboards/format';
import type { Periodo } from '@/lib/dashboards/period';
import type { HomeDTO } from '@/lib/home/types';

export const homeUrl = (periodo: Periodo) => `/api/home?periodo=${encodeURIComponent(periodo)}`;

const CURRENT = 'Situação atual';
const inPeriod = (periodo: Periodo) => `No período: ${PERIOD_LABEL[periodo].toLowerCase()}`;

const meetingFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const MEETING_LABEL: Record<'RD' | 'RP', string> = { RD: 'Reunião de diagnóstico', RP: 'Reunião de proposta' };
const PROJECT_REASON: Record<'ETAPA_ATRASADA' | 'PENDENCIA_CLIENTE', string> = {
  ETAPA_ATRASADA: 'Etapa atrasada',
  PENDENCIA_CLIENTE: 'Pendência do cliente aberta',
};

const LINK = 'rounded-control text-sm font-medium text-primary-soft hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/** Indicadores e seções de ação da Home, lidos de `GET /api/home` (Req. 1, 2). */
export function HomeOverview({ periodo }: { periodo: Periodo | null }) {
  const { state, reload } = useDashboard<HomeDTO>(periodo ? homeUrl(periodo) : null);

  if (state.status === 'loading' || periodo === null) return <LoadingState label="Carregando a página inicial…" />;
  if (state.status !== 'ok') {
    return (
      <ErrorState
        title="Não foi possível carregar a página inicial."
        description={state.status === 'error' ? state.message : 'Você não tem acesso a estes dados.'}
        action={
          <Button variant="secondary" onClick={reload}>
            Tentar de novo
          </Button>
        }
      />
    );
  }

  const data = state.data;
  return (
    <div className="space-y-6">
      <section aria-label="Indicadores" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Cards ativos" icon={Kanban} value={formatInt(data.activeCards)} hint={CURRENT} />
        {data.commercial && (
          <>
            <StatCard label="Propostas em aberto" icon={TrendingUp} value={formatInt(data.commercial.proposalsOpen)} hint={CURRENT} />
            <StatCard
              label="Ganhos comerciais"
              icon={Trophy}
              tone="success"
              value={formatInt(data.commercial.won)}
              hint={`${inPeriod(periodo)}. Ganho comercial, não é faturamento.`}
            />
          </>
        )}
        {data.pendingLeads !== null && (
          <StatCard label="Leads em triagem" icon={Users} value={formatInt(data.pendingLeads)} hint={CURRENT} />
        )}
        <StatCard label="Solicitações pendentes" icon={Send} value={formatInt(data.pendingRequests)} hint={CURRENT} />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ActionSection title="Próximas reuniões" icon={CalendarClock} scope="Próximos 14 dias">
          {data.upcomingMeetings.length === 0 ? (
            <EmptyState title="Nenhuma reunião marcada para os próximos 14 dias." />
          ) : (
            <ItemList>
              {data.upcomingMeetings.map((m) => (
                <Item key={`${m.cardId}-${m.type}-${m.scheduledAt}`} href={m.href} title={m.cardTitle} detail={`${MEETING_LABEL[m.type]} · ${meetingFormatter.format(new Date(m.scheduledAt))}`} />
              ))}
            </ItemList>
          )}
        </ActionSection>

        <ActionSection title="Propostas pendentes" icon={FileText} scope={CURRENT}>
          {data.pendingProposals.length === 0 ? (
            <EmptyState title="Nenhuma proposta pendente." />
          ) : (
            <ItemList>
              {data.pendingProposals.map((p) => (
                <Item key={p.cardId} href={p.href} title={p.cardTitle} detail={p.phaseName} />
              ))}
            </ItemList>
          )}
        </ActionSection>

        <ActionSection
          title="Minhas tarefas atrasadas"
          icon={ClipboardList}
          scope={CURRENT}
          action={
            <Link href="/tasks" className={LINK}>
              Ver tarefas
            </Link>
          }
        >
          {data.overdueTasks.length === 0 ? (
            <EmptyState title="Nenhuma tarefa atrasada." />
          ) : (
            <ItemList>
              {data.overdueTasks.map((t) => (
                <Item key={t.id} href={t.href} title={t.title} detail={`Prazo: ${formatDayKey(t.dueDate)}`} />
              ))}
            </ItemList>
          )}
        </ActionSection>

        {(data.projectsUnavailable || data.projectsNeedingAttention !== null) && (
          <ActionSection title="Projetos que precisam de atenção" icon={FolderKanban} scope={CURRENT}>
            {data.projectsUnavailable ? (
              <ErrorState
                icon={AlertTriangle}
                tone="warning"
                title="Não foi possível carregar os projetos agora."
                description="O restante da página continua válido."
                action={
                  <Button variant="secondary" onClick={reload}>
                    Tentar de novo
                  </Button>
                }
              />
            ) : data.projectsNeedingAttention!.length === 0 ? (
              <EmptyState title="Nenhum projeto com etapa atrasada ou pendência do cliente." />
            ) : (
              <ItemList>
                {data.projectsNeedingAttention!.map((p) => (
                  <Item key={p.projectId} href={p.href} title={p.name} detail={PROJECT_REASON[p.reason]} />
                ))}
              </ItemList>
            )}
          </ActionSection>
        )}
      </div>
    </div>
  );
}

function ActionSection({
  title,
  icon: Icon,
  scope,
  action,
  children,
}: {
  title: string;
  icon: LucideIcon;
  scope: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-card border border-border bg-surface-raised p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-primary-soft" aria-hidden="true" />
          <h2 id={id} className="truncate text-base font-semibold text-fg" title={title}>
            {title}
          </h2>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-fg-muted">{scope}</span>
          {action}
        </div>
      </div>
      {children}
    </section>
  );
}

function ItemList({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-border">{children}</ul>;
}

function Item({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <li className="min-w-0">
      <Link
        href={href}
        className="flex min-h-10 items-center justify-between gap-3 rounded-control px-2 py-2 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-fg" title={title}>
            {title}
          </span>
          <span className="block truncate text-xs text-fg-muted" title={detail}>
            {detail}
          </span>
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      </Link>
    </li>
  );
}
