/** Variação entre o período atual e o anterior, em texto (puro). Só para indicadores "No período". */
export interface Variation {
  delta: number;
  direction: 'up' | 'down' | 'flat';
  /** Percentual inteiro; `null` quando o período anterior é 0 (sem base). */
  percent: number | null;
  text: string;
}
export function variation(value: number, previous: number): Variation {
  const delta = value - previous;
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const percent = previous > 0 ? Math.round((delta / previous) * 100) : null;
  const signed = `${delta > 0 ? '+' : ''}${delta}`;
  let text: string;
  if (direction === 'flat') text = 'sem variação';
  else if (percent === null) text = `${signed} (sem base de comparação)`;
  else text = `${signed} (${percent > 0 ? '+' : ''}${percent}%)`;
  return { delta, direction, percent, text };
}
