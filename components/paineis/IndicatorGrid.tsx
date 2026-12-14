import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CalendarRange,
  CircleX,
  Clock,
  FileCheck2,
  FileText,
  FolderKanban,
  Minus,
  PackageCheck,
  Trophy,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { formatInt } from '@/lib/dashboards/format';
import { variation } from '@/lib/paineis/variation';
import { SCOPE_LABEL, type IndicatorDTO, type PanelPeriodDTO } from '@/lib/paineis/types';
import { cn } from '@/lib/ui/format';
import { periodText } from './shared';
type Tone = 'default' | 'danger' | 'warning' | 'success' | 'info' | 'primary';
/** Faixa lateral e chip do ícone por tom (só tokens; o tom `default` é neutro). */
const RAIL: Record<Tone, string> = {
  default: 'bg-border-strong',
  danger: 'bg-danger',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
  primary: 'bg-primary',
};
const CHIP: Record<Tone, string> = {
  default: 'bg-surface-hover text-fg-muted',
  danger: 'bg-danger-subtle text-danger-soft',
  warning: 'bg-warning-subtle text-warning-soft',
  success: 'bg-success-subtle text-success-soft',
  info: 'bg-info-subtle text-info-soft',
  primary: 'bg-primary-subtle text-primary-soft',
};
const VALUE: Record<Tone, string> = {
  default: 'text-fg',
  danger: 'text-danger-soft',
  warning: 'text-warning-soft',
  success: 'text-success-soft',
  info: 'text-info-soft',
  primary: 'text-primary-soft',
};
/** Ícone e tom padrão de cada indicador (a página pode trocar o tom). */
const META: Record<string, { icon: LucideIcon; tone: Tone }> = {
  projetosAtivos: { icon: FolderKanban, tone: 'default' },
  projetosAtrasados: { icon: AlertTriangle, tone: 'danger' },
  projetosEntregues: { icon: PackageCheck, tone: 'success' },
  vencimentosProximos: { icon: CalendarClock, tone: 'warning' },
  propostasAbertas: { icon: FileText, tone: 'info' },
  propostasConcluidas: { icon: FileCheck2, tone: 'info' },
  ganhos: { icon: Trophy, tone: 'success' },
  perdas: { icon: CircleX, tone: 'danger' },
};
const VARIATION_ICON = { up: TrendingUp, down: TrendingDown, flat: Minus } as const;
/**
 * Indicadores do topo. Cada cartão diz em texto se é "Situação atual" ou "No período". Só os indicadores
 * "No período" mostram a variação sobre o período anterior (quando há comparação); a situação atual nunca mostra.
 * A variação é direção e valor, sem juízo de cor (mais perdas ou mais atrasos não são "verdes" nem "vermelhos" por si).
 * Notas de texto (ex.: ganho comercial não é faturamento) aparecem abaixo.
 */
export function IndicatorGrid({ indicators, tone, period }: { indicators: IndicatorDTO[]; tone?: Record<string, Tone>; period?: PanelPeriodDTO }) {
  const notes = indicators.filter((i) => i.note);
  const comparing = period?.previous && indicators.some((i) => i.scope === 'PERIODO' && i.previous !== undefined) ? period : null;
  return (
    <div className="space-y-2">
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        {indicators.map((i) => {
          const meta = META[i.key] ?? { icon: FolderKanban, tone: 'default' as Tone };
          const t = tone?.[i.key] ?? meta.tone;
          const Icon = meta.icon;
          const ScopeIcon = i.scope === 'ATUAL' ? Clock : CalendarRange;
          const v = i.scope === 'PERIODO' && i.previous !== undefined ? variation(i.value, i.previous) : null;
          const VIcon = v ? VARIATION_ICON[v.direction] : null;
          return (
            <li key={i.key} data-indicator={i.key}>
              <div className="relative flex h-full flex-col overflow-hidden rounded-card border border-border bg-surface-raised p-4 pl-5 shadow-card">
                <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', RAIL[t])} />
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{i.label}</p>
                  <span aria-hidden="true" className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-control', CHIP[t])}>
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
                <p className={cn('mt-1 text-3xl font-semibold tabular-nums', VALUE[t])}>{formatInt(i.value)}</p>
                <p className="mt-1 flex items-center gap-1 text-[11px] text-fg-muted">
                  <ScopeIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {SCOPE_LABEL[i.scope]}
                </p>
                {v && VIcon ? (
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-fg-muted">
                    <span>Período anterior: {formatInt(i.previous as number)}</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-fg">
                      <VIcon className="h-3 w-3" aria-hidden="true" />
                      Variação {v.text}
                    </span>
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {comparing?.previous ? (
        <p className="text-sm text-fg-muted" data-testid="comparison-ranges">
          Comparação: período atual <span className="font-medium text-fg">{periodText(comparing)}</span> e período anterior{' '}
          <span className="font-medium text-fg">{periodText(comparing.previous)}</span>.
        </p>
      ) : null}
      {notes.map((i) => (
        <p key={i.key} className="text-xs text-fg-muted">
          <span className="font-semibold text-fg">{i.label}:</span> {i.note}
        </p>
      ))}
    </div>
  );
}
