'use client';
import React from 'react';
import { FOCUS, SOLID_BG, fmtInt, niceIntegerTicks, type SolidTone } from './chart-kit';

export interface ColumnItem {
  key: string;
  /** Rótulo do eixo horizontal (data), na horizontal. */
  label: string;
  /** Contexto extra (ex.: "12/05 a 18/05"); só aparece como tooltip e no nome acessível. */
  context?: string;
  value: number;
}

const PLOT_H = 'h-44';

/** Colunas verticais simples: valor acima de toda coluna positiva, eixo inteiro desde zero, sem rolagem horizontal. */
export function ColumnChart({
  items,
  tone = 'primary',
  ariaLabel,
  onSelect,
  selectedKey = null,
}: {
  items: readonly ColumnItem[];
  tone?: SolidTone;
  ariaLabel: string;
  /** Se informado, toda coluna positiva vira um botão. */
  onSelect?: (item: ColumnItem) => void;
  /** Coluna aberta no detalhe (`aria-pressed`). */
  selectedKey?: string | null;
}) {
  const { ticks, max } = niceIntegerTicks(Math.max(0, ...items.map((i) => i.value)));
  const labelEvery = items.length > 12 ? Math.ceil(items.length / 6) : 1;
  return (
    <div role="group" aria-label={ariaLabel} className="w-full min-w-0">
      {/* mt-6 reserva o espaço do rótulo da coluna mais alta, mesmo quando ela chega perto do topo. */}
      <div className="mt-6 flex w-full min-w-0">
        <div className={`relative ${PLOT_H} w-9 shrink-0 text-sm text-fg-muted`} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="absolute right-1 translate-y-1/2 tabular-nums leading-none" style={{ bottom: `${(t / max) * 100}%` }}>
              {fmtInt(t)}
            </span>
          ))}
        </div>
        <div className={`relative ${PLOT_H} min-w-0 flex-1`}>
          {ticks.map((t) => (
            <div key={t} aria-hidden="true" className={`absolute inset-x-0 border-t ${t === 0 ? 'border-border-strong' : 'border-border'}`} style={{ bottom: `${(t / max) * 100}%` }} />
          ))}
          <ul className="absolute inset-0 flex min-w-0 items-stretch">
            {items.map((it) => {
              const positive = it.value > 0;
              const col = (
                <>
                  <span className="relative flex h-full w-full flex-col justify-end">
                    {positive && (
                      <span className="flex w-full flex-col items-center" style={{ height: `${(it.value / max) * 100}%` }}>
                        <span className="-mt-5 h-5 text-sm font-medium leading-5 tabular-nums text-fg">{fmtInt(it.value)}</span>
                        <span className={`mt-auto w-3/5 max-w-10 flex-1 rounded-t-sm ${SOLID_BG[tone]}`} aria-hidden="true" />
                      </span>
                    )}
                  </span>
                </>
              );
              const name = `${it.label}${it.context ? ` (${it.context})` : ''}: ${it.value}`;
              return (
                <li key={it.key} className="relative min-w-0 flex-1" title={it.context ? `${it.label}: ${it.context}` : undefined}>
                  {onSelect && positive ? (
                    <button
                      type="button"
                      aria-label={name}
                      aria-pressed={selectedKey === it.key}
                      onClick={() => onSelect(it)}
                      className={`block h-full w-full rounded-control hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}
                    >
                      {col}
                    </button>
                  ) : (
                    col
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <div className="flex w-full min-w-0">
        <div className="w-9 shrink-0" aria-hidden="true" />
        <ul className="mt-1 flex min-w-0 flex-1" aria-hidden="true">
          {items.map((it, i) => (
            <li key={it.key} className="min-w-0 flex-1 text-center text-sm text-fg-muted">
              {i % labelEvery === 0 ? <span className="block whitespace-nowrap">{it.label}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
