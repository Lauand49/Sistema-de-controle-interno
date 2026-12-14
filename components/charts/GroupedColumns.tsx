'use client';
import React, { useEffect, useRef, useState } from 'react';
import { FOCUS, SOLID_BG, fmtInt, niceIntegerTicks, type SolidTone } from './chart-kit';

export interface GroupedSeriesDef {
  key: string;
  label: string;
  tone: SolidTone;
}
export interface GroupedBucket {
  /** Chave do bucket (por exemplo o primeiro dia, AAAA-MM-DD). */
  key: string;
  label: string;
  /** Intervalo por extenso (ex.: "19/05/2026 a 25/05/2026"); só tooltip. */
  context?: string;
  /** Valor por chave de série; chave ausente vale 0. */
  values: Record<string, number>;
}
export interface GroupedSelection {
  serie?: string;
  bucket?: string;
}

const PLOT_H = 'h-44';
/** Largura mínima de cada grupo, em px: três colunas no computador, uma no celular. */
const GROUP_W_WIDE = 88;
const GROUP_W_NARROW = 56;

/** `true` em telas abaixo de 640 px (sem `matchMedia`, como no servidor, vale `false`). */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return narrow;
}

/**
 * Colunas agrupadas (não empilhadas) por bucket, uma coluna por série na ordem de `series`, em preenchimento sólido.
 * Eixo inteiro a partir de zero (`niceIntegerTicks`), com o topo sempre acima do maior valor para caber o número da
 * coluna mais alta; o valor de toda coluna positiva é escrito acima dela. Título, escopo e totais ficam na moldura
 * (`ChartFrame`). Abaixo de 640 px mostra uma série por vez, com seletor rotulado e a MESMA escala das três.
 * Com `onSelect`, cada coluna positiva é um `<button>` (aria-pressed) e o rótulo do bucket seleciona o grupo todo;
 * `←`/`→` movem o foco entre as colunas. A faixa rola dentro do próprio contêiner quando não cabe.
 */
export function GroupedColumns({
  ariaLabel,
  buckets,
  series,
  onSelect,
  selected = null,
  arrowKeys = true,
  emptyMessage = 'Nada para exibir',
  className = '',
}: {
  ariaLabel: string;
  buckets: readonly GroupedBucket[];
  series: readonly GroupedSeriesDef[];
  onSelect?: (selection: GroupedSelection) => void;
  selected?: GroupedSelection | null;
  arrowKeys?: boolean;
  emptyMessage?: string;
  className?: string;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const [mobileSerie, setMobileSerie] = useState<string | undefined>(undefined);
  const activeKey = series.some((s) => s.key === mobileSerie) ? mobileSerie : series[0]?.key;
  const shown = narrow ? series.filter((s) => s.key === activeKey) : series;
  // Escala única: o maior valor entre TODAS as séries, mesmo quando só uma está visível.
  const maxValue = buckets.reduce((m, b) => series.reduce((mm, s) => Math.max(mm, b.values[s.key] ?? 0), m), 0);
  const { ticks, max } = niceIntegerTicks(maxValue);
  const groupW = narrow ? GROUP_W_NARROW : GROUP_W_WIDE;
  const isSelected = (serie: string | undefined, bucket: string) =>
    selected !== null && selected.bucket === bucket && selected.serie === serie;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!arrowKeys || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    const cells = Array.from(strip.current?.querySelectorAll<HTMLButtonElement>('button[data-cell]') ?? []);
    const index = cells.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const next = cells[index + (event.key === 'ArrowRight' ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  if (buckets.length === 0) return <p className={`text-sm text-fg-muted ${className}`}>{emptyMessage}</p>;

  return (
    <div className={`min-w-0 ${className}`}>
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted" aria-label="Legenda">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-sm ${SOLID_BG[s.tone]}`} />
            {s.label}
          </li>
        ))}
      </ul>
      {narrow && series.length > 1 ? (
        <div role="group" aria-label="Série exibida" className="mb-2 flex flex-wrap gap-1.5">
          {series.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={s.key === activeKey}
              onClick={() => setMobileSerie(s.key)}
              className={`min-h-10 rounded-control border border-border-strong px-3 text-sm font-medium text-fg-muted hover:text-fg aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-soft ${FOCUS}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex w-full min-w-0">
        <div className="w-9 shrink-0 pt-6" aria-hidden="true">
          <div className={`relative ${PLOT_H} text-sm text-fg-muted`}>
            {ticks.map((t) => (
              <span key={t} className="absolute right-1 translate-y-1/2 tabular-nums leading-none" style={{ bottom: `${(t / max) * 100}%` }}>
                {fmtInt(t)}
              </span>
            ))}
          </div>
        </div>
        <div
          ref={strip}
          role="group"
          aria-label={ariaLabel}
          tabIndex={onSelect ? undefined : 0}
          onKeyDown={onKeyDown}
          className={`min-w-0 flex-1 overflow-x-auto overscroll-x-contain rounded-control pb-1 pt-6 ${FOCUS}`}
        >
          <div className="relative" style={{ minWidth: buckets.length * groupW }}>
            <div className={`absolute inset-x-0 top-0 ${PLOT_H}`} aria-hidden="true">
              {ticks.map((t) => (
                <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? 'border-border-strong' : 'border-border'}`} style={{ bottom: `${(t / max) * 100}%` }} />
              ))}
            </div>
            <ol className="relative flex">
              {buckets.map((b) => (
                <li key={b.key} className="flex min-w-0 flex-1 flex-col items-center" title={b.context ? `${b.label}: ${b.context}` : undefined}>
                  <div className={`flex ${PLOT_H} w-full items-stretch justify-center gap-1 px-1`}>
                    {shown.map((s) => {
                      const value = b.values[s.key] ?? 0;
                      const cellLabel = `${s.label}, ${b.label}: ${fmtInt(value)}`;
                      const width = narrow ? 'w-10' : 'w-6';
                      if (value <= 0) return <span key={s.key} className={`${width} shrink-0`} aria-hidden="true" />;
                      const body = (
                        <span className="relative flex h-full w-full flex-col justify-end">
                          <span className="flex w-full flex-col items-center" style={{ height: `${(value / max) * 100}%` }}>
                            <span className="-mt-5 h-5 whitespace-nowrap text-sm font-medium leading-5 tabular-nums text-fg">{fmtInt(value)}</span>
                            <span aria-hidden="true" className={`mt-auto w-full flex-1 rounded-t-sm ${SOLID_BG[s.tone]}`} />
                          </span>
                        </span>
                      );
                      return onSelect ? (
                        <button
                          key={s.key}
                          type="button"
                          data-cell=""
                          aria-label={cellLabel}
                          title={cellLabel}
                          aria-pressed={isSelected(s.key, b.key)}
                          onClick={() => onSelect({ serie: s.key, bucket: b.key })}
                          className={`${width} shrink-0 rounded-control hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}
                        >
                          {body}
                        </button>
                      ) : (
                        <div key={s.key} role="img" aria-label={cellLabel} title={cellLabel} className={`${width} shrink-0`}>
                          {body}
                        </div>
                      );
                    })}
                  </div>
                  {onSelect ? (
                    <button
                      type="button"
                      data-cell=""
                      aria-label={`Todas as séries, ${b.label}`}
                      aria-pressed={isSelected(undefined, b.key)}
                      onClick={() => onSelect({ bucket: b.key })}
                      className={`mt-1 min-h-8 rounded-control px-1.5 text-sm text-fg-muted hover:bg-surface-hover hover:text-fg aria-pressed:bg-primary-subtle aria-pressed:text-primary-soft ${FOCUS}`}
                    >
                      {b.label}
                    </button>
                  ) : (
                    <span className="mt-1 text-sm text-fg-muted">{b.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
