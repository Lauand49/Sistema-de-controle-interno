/**
 * Buckets de tempo das séries da área de análise (puro e isomórfico).
 *
 * Os buckets cobrem o período de ponta a ponta, sem buracos: um bucket sem eventos existe e vale 0.
 * - `semana`: blocos de 7 dias que começam em `de` (mesma convenção de `wonSeries`); o último pode ser parcial.
 * - `mes`: meses do calendário; o primeiro começa em `de` e o último termina em `ate` (podem ser parciais).
 * Todos os dias são dias civis de America/Sao_Paulo (chaves AAAA-MM-DD).
 */
import { addDays, daysInclusive, saoPauloDayKey } from '@/lib/dashboards/period';
import { formatDayKey } from '@/lib/dashboards/format';
import type { Agrupar } from './params';

export interface TimeBucket {
  /** Primeiro dia do bucket já cortado pelo período (chave usada em `bucket=` na URL). */
  start: string;
  /** Último dia do bucket já cortado pelo período. */
  end: string;
  label: string;
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function monthLabel(dayKey: string): string {
  const [y, m] = dayKey.split('-');
  return `${MESES[Number(m) - 1]}/${y.slice(2)}`;
}

/** Último dia do mês de `dayKey`. */
function endOfMonth(dayKey: string): string {
  const [y, m] = dayKey.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return addDays(next, -1);
}

export function buildBuckets(de: string, ate: string, agrupar: Agrupar): TimeBucket[] {
  const out: TimeBucket[] = [];
  if (ate < de) return out;
  let start = de;
  while (start <= ate) {
    let end: string;
    let label: string;
    if (agrupar === 'semana') {
      end = addDays(start, 6);
      label = formatDayKey(start).slice(0, 5);
    } else {
      end = endOfMonth(start);
      label = monthLabel(start);
    }
    if (end > ate) end = ate;
    out.push({ start, end, label });
    start = addDays(end, 1);
  }
  return out;
}

/** Índice do bucket que contém o dia, ou -1 se estiver fora do período. */
export function bucketIndex(buckets: readonly TimeBucket[], dayKey: string): number {
  for (let i = 0; i < buckets.length; i++) {
    if (dayKey >= buckets[i].start && dayKey <= buckets[i].end) return i;
  }
  return -1;
}

export function bucketIndexOfInstant(buckets: readonly TimeBucket[], instant: Date): number {
  return bucketIndex(buckets, saoPauloDayKey(instant));
}

/** Agrupamento automático das séries sem escolha na URL (Projetos): semanas até 98 dias, meses acima disso. */
export function autoAgrupar(de: string, ate: string): Agrupar {
  return daysInclusive(de, ate) <= 98 ? 'semana' : 'mes';
}
