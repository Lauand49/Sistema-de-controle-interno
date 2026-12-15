'use client';
import React from 'react';
import { FOCUS, SOLID_BG, fmtInt } from './chart-kit';

export type PairSeries = 'onTime' | 'late';
export interface PairedGroup {
  key: string;
  label: string;
  onTime: number;
  late: number;
}
const SERIES: { id: PairSeries; label: string; bg: string }[] = [
  { id: 'onTime', label: 'No prazo', bg: SOLID_BG.primary },
  { id: 'late', label: 'Atrasadas', bg: SOLID_BG.danger },
];

/** Dois barras por grupo (No prazo × Atrasadas) na mesma escala a partir de zero em todos os grupos, com valores ao lado. */
export function PairedBars({
  groups,
  ariaLabel,
  onSelect,
  onSelectGroup,
  selected = null,
}: {
  groups: readonly PairedGroup[];
  ariaLabel: string;
  onSelect?: (group: PairedGroup, series: PairSeries) => void;
  /** Se informado, o nome do grupo vira um botão (recorte do grupo inteiro). */
  onSelectGroup?: (group: PairedGroup) => void;
  /** Grupo (e série, ou o grupo inteiro se omitida) aberto no detalhe. */
  selected?: { key: string; series?: PairSeries } | null;
}) {
  const scale = Math.max(1, ...groups.flatMap((g) => [g.onTime, g.late]));
  return (
    <ul aria-label={ariaLabel} className="space-y-3">
      {groups.map((g) => (
        <li key={g.key}>
          {onSelectGroup && g.onTime + g.late > 0 ? (
            <button
              type="button"
              aria-pressed={selected?.key === g.key && selected.series === undefined}
              onClick={() => onSelectGroup(g)}
              className={`block w-full rounded-control px-1 py-0.5 text-left hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}
            >
              <span className="line-clamp-2 break-words text-sm font-medium text-fg">{g.label}</span>
            </button>
          ) : (
            <p className="line-clamp-2 break-words px-1 text-sm font-medium text-fg">{g.label}</p>
          )}
          <div className="mt-1 space-y-1">
            {SERIES.map((s) => {
              const v = g[s.id];
              const row = (
                <span className="grid w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2 text-left">
                  <span className="text-sm text-fg-muted">{s.label}</span>
                  <span className="block h-3.5" aria-hidden="true">
                    {v > 0 && <span className={`block h-full rounded-r-sm ${s.bg}`} style={{ width: `${(v / scale) * 100}%` }} />}
                  </span>
                  <span className="min-w-8 text-right text-sm font-medium tabular-nums text-fg">{fmtInt(v)}</span>
                </span>
              );
              return onSelect && v > 0 ? (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`${g.label}, ${s.label}: ${v}`}
                  aria-pressed={selected?.key === g.key && selected.series === s.id}
                  onClick={() => onSelect(g, s.id)}
                  className={`block w-full rounded-control px-1 py-0.5 hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}
                >
                  {row}
                </button>
              ) : (
                <div key={s.id} className="px-1 py-0.5">
                  {row}
                </div>
              );
            })}
          </div>
        </li>
      ))}
    </ul>
  );
}
