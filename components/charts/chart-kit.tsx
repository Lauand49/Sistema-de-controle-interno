'use client';
/**
 * Peças comuns dos gráficos da área de análise (sem biblioteca de gráficos; ver docs/HANDOFF.md, Etapa 12).
 *
 * Cada série tem uma cor de token (`chart-1` a `chart-6`, ou `danger`) E um padrão de preenchimento diferente (sólido,
 * listras, pontos, grade...), para o gráfico continuar legível sem depender de cor. Os padrões são `<pattern>` SVG com
 * `currentColor`, então acompanham o tema. Nada de hex nem de cor fixa.
 */
import React, { useId } from 'react';
import { chartScopeText, type ChartScope } from './ChartScope';

export type SeriesTone = 1 | 2 | 3 | 4 | 5 | 6 | 'danger' | 'success';

export const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';
/** Classes completas (o Tailwind só gera o que aparece por inteiro no código). */
const TONE_TEXT: Record<SeriesTone, string> = {
  1: 'text-chart-1',
  2: 'text-chart-2',
  3: 'text-chart-3',
  4: 'text-chart-4',
  5: 'text-chart-5',
  6: 'text-chart-6',
  danger: 'text-danger',
  success: 'text-success',
};
const TONES: readonly SeriesTone[] = [1, 2, 3, 4, 5, 6, 'danger', 'success'];

/** Id único por gráfico, sem os dois-pontos que o `useId` do React gera (ruins dentro de `url(#...)`). */
export function useChartId(): string {
  return `ch${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

function PatternShape({ tone }: { tone: SeriesTone }) {
  switch (tone) {
    case 1:
      return null;
    case 2:
      return <path d="M2 0V6M5 0V6" stroke="currentColor" strokeWidth="1.2" />;
    case 3:
      return <circle cx="3" cy="3" r="1.3" fill="currentColor" />;
    case 4:
      return <path d="M0 3H6M3 0V6" stroke="currentColor" strokeWidth="1.1" />;
    case 5:
      return <path d="M0 2H6M0 5H6" stroke="currentColor" strokeWidth="1.2" />;
    case 6:
      return <path d="M0 6L3 0L6 6" stroke="currentColor" strokeWidth="1.1" fill="none" />;
    case 'danger':
      return <path d="M-1 1L1 -1M0 6L6 0M5 7L7 5" stroke="currentColor" strokeWidth="1.3" />;
    case 'success':
      return <path d="M-1 5L1 7M0 0L6 6M5 -1L7 1" stroke="currentColor" strokeWidth="1.3" />;
  }
}

/** Definições dos padrões; renderize uma vez por gráfico, com o id de `useChartId`. */
export function PatternDefs({ id }: { id: string }) {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
      <defs>
        {TONES.map((tone) => (
          <pattern key={String(tone)} id={`${id}-${tone}`} width="6" height="6" patternUnits="userSpaceOnUse" className={TONE_TEXT[tone]}>
            <rect width="6" height="6" fill="currentColor" fillOpacity={tone === 1 ? 1 : 0.28} />
            <PatternShape tone={tone} />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}

/** Preenchimento com o padrão da série; estica para o contêiner. */
export function Fill({ id, tone, className = '' }: { id: string; tone: SeriesTone; className?: string }) {
  return (
    <svg className={`block h-full w-full ${className}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect width="100%" height="100%" fill={`url(#${id}-${tone})`} />
    </svg>
  );
}

/** Quadradinho da legenda, com o mesmo padrão da série. */
export function Swatch({ id, tone }: { id: string; tone: SeriesTone }) {
  return (
    <svg
      className="h-3 w-3 shrink-0 rounded-sm border border-border-strong"
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="12" height="12" fill={`url(#${id}-${tone})`} />
    </svg>
  );
}

/** Tabela equivalente só para leitor de tela. O `sr-only` fica no div: uma `<table>` ignora `width: 1px` e alargava a página. */
export function SrTable({
  caption,
  scope,
  periodLabel,
  headers,
  rows,
}: {
  caption: string;
  scope: ChartScope;
  periodLabel?: string;
  headers: readonly string[];
  rows: readonly { key: string; header: string; cells: readonly (string | number)[] }[];
}) {
  return (
    <div className="sr-only">
      <table>
        <caption>
          {caption}. {chartScopeText(scope, periodLabel)}
        </caption>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={`${h}-${i}`} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.header}</th>
              {r.cells.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function pct(value: number, total: number): string {
  return total > 0 ? `${Math.round((value / total) * 100)}%` : '0%';
}

/**
 * Eixo inteiro para gráficos de contagem. Devolve de 3 a 5 linhas de grade (contando o zero), de passo inteiro (1, 2, 5
 * vezes uma potência de 10), com o topo SEMPRE maior que o maior valor, para sobrar espaço ao rótulo da coluna mais alta.
 */
export function niceIntegerTicks(maxValue: number): { ticks: number[]; max: number; step: number } {
  const m = Number.isFinite(maxValue) && maxValue > 0 ? Math.ceil(maxValue) : 0;
  for (let pow = 1; ; pow *= 10) {
    for (const mult of [1, 2, 5]) {
      const step = mult * pow;
      const top = Math.max((Math.floor(m / step) + 1) * step, 2 * step);
      const intervals = top / step;
      if (intervals >= 2 && intervals <= 4) {
        return { ticks: Array.from({ length: intervals + 1 }, (_, i) => i * step), max: top, step };
      }
    }
  }
}
/** Número no padrão pt-BR (milhar com ponto). */
export function fmtInt(n: number): string {
  return n.toLocaleString('pt-BR');
}
/** Cores de preenchimento sólido, só tokens: roxo (entregas, seleção), azul (propostas), verde (ganhos), vermelho (atraso, perda). */
export type SolidTone = 'primary' | 'info' | 'success' | 'danger';
export const SOLID_BG: Record<SolidTone, string> = {
  primary: 'bg-primary',
  info: 'bg-info',
  success: 'bg-success',
  danger: 'bg-danger',
};
