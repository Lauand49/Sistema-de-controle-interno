'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarClock, CircleDollarSign, Gauge, PauseCircle, RefreshCw } from 'lucide-react';
import { BarChart } from '@/components/charts/BarChart';
import { PeriodSelector, usePeriodo } from '@/components/dashboards/PeriodSelector';
import { DashboardSection, SectionEmpty } from '@/components/dashboards/DashboardSection';
import { Badge, ErrorState, LoadingState, StatCard } from '@/components/ui/Display';
import { Button } from '@/components/ui/Button';
import { STATUS_GERAL_META, STATUS_GERAL_ORDER } from '@/components/execucao/StatusBadge';
import { PERIOD_LABEL, formatDayKey, formatInt } from '@/lib/dashboards/format';
import { saoPauloDayKey, type Periodo } from '@/lib/dashboards/period';
import type { StatusGeral } from '@/lib/execucao/types';

/** Formato da resposta de GET /api/dashboards/execucao (só o que a tela usa). */
export interface ExecutionDashboardView {
  statusCounts: Record<StatusGeral, number>;
  total: number;
  completedValue: { total: string; projects: number };
  detail: {
    byUnit: Array<{ code: string; name: string; activeStages: number; lateStages: number }>;
    byDeadline: { atrasado: number; hoje: number; proximos7Dias: number; depois: number };
    lateStages: Array<{
      projectId: string;
      projectName: string;
      unit: { code: string; name: string };
      order: number;
      effectiveDueDate: string;
    }>;
    /** Pendências do cliente abertas (ausente em respostas antigas). */
    clientPendencies?: Array<{
      projectId: string;
      projectName: string;
      unit: { code: string; name: string };
      startedAt: string;
      reason: string;
    }>;
  } | null;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ok'; data: ExecutionDashboardView }
  | { status: 'error'; temporary: boolean; message: string };

const TEMPORARY_MESSAGE = 'O painel de execução está temporariamente indisponível. Tente novamente em instantes.';

const DEADLINE_LABELS: Array<[keyof NonNullable<ExecutionDashboardView['detail']>['byDeadline'], string]> = [
  ['atrasado', 'Atrasados'],
  ['hoje', 'Vencem hoje'],
  ['proximos7Dias', 'Próximos 7 dias'],
  ['depois', 'Depois'],
];

/** "1500.00" → "R$ 1.500,00", sem passar por número de ponto flutuante. */
export function formatDecimalBRL(value: string): string {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!m) return 'R$ 0,00';
  const grouped = m[2].replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `R$ ${m[1]}${grouped},${(m[3] ?? '').padEnd(2, '0')}`;
}

function isView(body: unknown): body is ExecutionDashboardView {
  const b = body as Partial<ExecutionDashboardView> | null;
  return !!b && typeof b === 'object' && !!b.statusCounts && typeof b.total === 'number' && !!b.completedValue;
}

function useExecutionDashboard(periodo: Periodo | null) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setState({ status: 'loading' });
    if (periodo === null) return;
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(`/api/dashboards/execucao?periodo=${encodeURIComponent(periodo)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (res.status === 503) {
          setState({ status: 'error', temporary: true, message: TEMPORARY_MESSAGE });
          return;
        }
        const body: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!res.ok || !isView(body)) {
          setState({ status: 'error', temporary: false, message: 'Não foi possível carregar o painel de execução.' });
          return;
        }
        setState({ status: 'ok', data: body });
      } catch {
        if (controller.signal.aborted) return;
        setState({
          status: 'error',
          temporary: false,
          message: 'Não foi possível carregar o painel de execução. Verifique a conexão.',
        });
      }
    })();
    return () => controller.abort();
  }, [periodo, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, reload };
}

function Content({ showPeriodSelector }: { showPeriodSelector: boolean }) {
  const { periodo, ready } = usePeriodo();
  const { state, reload } = useExecutionDashboard(ready ? periodo : null);

  return (
    <DashboardSection
      title="Execução de projetos"
      icon={Gauge}
      description="Projetos por situação, prazos e valor de projetos concluídos."
      actions={showPeriodSelector ? <PeriodSelector /> : undefined}
    >
      {state.status === 'loading' ? (
        <LoadingState label="Carregando execução de projetos…" />
      ) : state.status === 'error' ? (
        <ErrorState
          tone={state.temporary ? 'warning' : 'danger'}
          title={state.temporary ? 'Indisponível no momento' : 'Erro ao carregar'}
          description={state.message}
          action={
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={reload}>
              Tentar novamente
            </Button>
          }
        />
      ) : (
        <Loaded data={state.data} periodo={periodo} />
      )}
    </DashboardSection>
  );
}

function Loaded({ data, periodo }: { data: ExecutionDashboardView; periodo: Periodo }) {
  const { detail } = data;
  const completed = data.completedValue;

  return (
    <div className="space-y-6">
      {data.total === 0 ? (
        <SectionEmpty>Nenhum projeto em execução ainda.</SectionEmpty>
      ) : (
        <div className="rounded-card border border-border bg-surface-raised p-4">
          <BarChart
            title="Projetos por situação"
            scope="ATUAL"
            itemHeader="Situação"
            valueHeader="Projetos"
            items={STATUS_GERAL_ORDER.map((s) => {
              const value = data.statusCounts[s] ?? 0;
              return { key: s, label: STATUS_GERAL_META[s].label, value, tone: s === 'atrasado' && value > 0 ? 'danger' : 'default' };
            })}
          />
        </div>
      )}

      <div className="rounded-card border border-border bg-surface-raised p-4">
        <StatCard
          className="border-0 bg-transparent p-0"
          icon={CircleDollarSign}
          label="Valor de projetos concluídos"
          value={formatDecimalBRL(completed.total)}
          hint={`${formatInt(completed.projects)} ${completed.projects === 1 ? 'projeto concluído' : 'projetos concluídos'} · ${PERIOD_LABEL[periodo]}`}
          tone="primary"
        />
        <p className="mt-3 text-xs text-fg-muted">
          Soma do valor final negociado de cada projeto na data de conclusão, contado uma vez. Não é faturamento emitido
          nem pagamento recebido, e é separado dos ganhos comerciais do funil de vendas.
        </p>
      </div>

      {detail ? (
        <div className="space-y-6">
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
              <CalendarClock className="h-4 w-4 text-primary-soft" aria-hidden="true" />
              Projetos por prazo
            </h3>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {DEADLINE_LABELS.map(([key, label]) => (
                <li key={key}>
                  <StatCard
                    label={label}
                    value={formatInt(detail.byDeadline[key] ?? 0)}
                    tone={key === 'atrasado' && detail.byDeadline[key] > 0 ? 'danger' : 'default'}
                  />
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-fg">Etapas ativas por unidade</h3>
            {detail.byUnit.length === 0 ? (
              <SectionEmpty>Nenhuma etapa ativa no momento.</SectionEmpty>
            ) : (
              <div className="overflow-x-auto rounded-card border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-surface-sunken/40 text-xs text-fg-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">Unidade</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Etapas ativas</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Etapas atrasadas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {detail.byUnit.map((u) => (
                      <tr key={u.code}>
                        <th scope="row" className="px-3 py-2 font-medium text-fg">{u.name}</th>
                        <td className="px-3 py-2 text-fg">{formatInt(u.activeStages)}</td>
                        <td className="px-3 py-2 text-fg">
                          {u.lateStages > 0 ? (
                            <Badge tone="danger" icon={AlertTriangle}>{formatInt(u.lateStages)}</Badge>
                          ) : (
                            formatInt(0)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
              <AlertTriangle className="h-4 w-4 text-danger-soft" aria-hidden="true" />
              Etapas atrasadas
            </h3>
            {detail.lateStages.length === 0 ? (
              <SectionEmpty>Nenhuma etapa atrasada.</SectionEmpty>
            ) : (
              <ul className="divide-y divide-border rounded-card border border-border">
                {detail.lateStages.map((s) => (
                  <li
                    key={`${s.projectId}-${s.order}-${s.unit.code}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <span className="min-w-0">
                      <Link
                        href={`/projetos/${encodeURIComponent(s.projectId)}`}
                        className="font-medium text-primary-soft hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      >
                        {s.projectName}
                      </Link>
                      <span className="text-fg-muted"> · {s.unit.name} · etapa {s.order}</span>
                    </span>
                    <Badge tone="danger" icon={AlertTriangle}>Prazo {formatDayKey(s.effectiveDueDate)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <ClientPendencies items={detail.clientPendencies ?? []} />
        </div>
      ) : null}
    </div>
  );
}

const LINK_CLASS =
  'font-medium text-primary-soft hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/** Pendências do cliente abertas: projeto (link), unidade, início e motivo (R4.2). */
function ClientPendencies({ items }: { items: NonNullable<NonNullable<ExecutionDashboardView['detail']>['clientPendencies']> }) {
  return (
    <div>
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
        <PauseCircle className="h-4 w-4 text-warning-soft" aria-hidden="true" />
        Pendências do cliente em aberto
      </h3>
      {items.length === 0 ? (
        <SectionEmpty>Nenhuma pendência do cliente em aberto.</SectionEmpty>
      ) : (
        <ul className="divide-y divide-border rounded-card border border-border">
          {items.map((p, i) => (
            <li key={`${p.projectId}-${p.startedAt}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0">
                <Link href={`/projetos/${encodeURIComponent(p.projectId)}`} className={LINK_CLASS}>
                  {p.projectName}
                </Link>
                <span className="text-fg-muted"> · {p.unit.name}</span>
                {p.reason ? (
                  <span className="block truncate text-xs text-fg-muted" title={p.reason}>
                    {p.reason}
                  </span>
                ) : null}
              </span>
              <Badge tone="warning" icon={PauseCircle}>Desde {formatDayKey(saoPauloDayKey(new Date(p.startedAt)))}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Seção "Execução de projetos" (R10). Lê `?periodo=` da URL (mesmo `PeriodSelector` dos painéis). Em páginas que já
 * têm o seletor (painel da unidade), passe `showPeriodSelector={false}`.
 */
export function ExecutionDashboardSection({ showPeriodSelector = true }: { showPeriodSelector?: boolean }) {
  return (
    <Suspense fallback={<LoadingState label="Carregando execução de projetos…" />}>
      <Content showPeriodSelector={showPeriodSelector} />
    </Suspense>
  );
}
