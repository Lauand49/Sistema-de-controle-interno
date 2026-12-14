'use client';
import React from 'react';
import Link from 'next/link';
import { ArrowRight, Info, Trophy } from 'lucide-react';
import { formatDayKey } from '@/lib/dashboards/format';
import type { PanelRangeDTO } from '@/lib/paineis/types';
import { cn } from '@/lib/ui/format';
export const LINK_CLASS =
  'inline-flex min-h-10 items-center gap-1 rounded-control text-sm font-semibold text-primary-soft hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';
/** "19/05/2026 a 15/06/2026": o período da consulta, sempre em texto. */
export function periodText(period: Pick<PanelRangeDTO, 'de' | 'ate'>): string {
  return `${formatDayKey(period.de)} a ${formatDayKey(period.ate)}`;
}
/**
 * Ganho comercial não é faturamento: rótulo, ícone e nota em texto, em tom de sucesso e com o selo "Não é faturamento"
 * (o aviso nunca depende só da cor).
 */
export function GanhoNote({ note, className }: { note: string; className?: string }) {
  return (
    <div className={cn('flex items-start gap-3 rounded-card border border-success/40 bg-success-subtle p-3 text-success-soft', className)}>
      <Trophy className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 text-xs">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          Ganho comercial
          <span className="inline-flex items-center gap-1 rounded-full border border-success/40 px-2 py-0.5 text-[11px]">
            <Info className="h-3 w-3" aria-hidden="true" />
            Não é faturamento
          </span>
        </p>
        <p className="mt-1">{note}</p>
      </div>
    </div>
  );
}
export function ArrowLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={LINK_CLASS}>
      {children}
      <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  );
}
/** Escolha entre duas ou três opções (ex.: Semana/Mês): botões com `aria-pressed`, estado também em texto. */
export function SegmentedToggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-control border border-border-strong bg-surface-sunken p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className="min-h-10 rounded-control px-3 text-xs font-semibold text-fg-muted hover:text-fg aria-pressed:bg-primary-subtle aria-pressed:text-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
