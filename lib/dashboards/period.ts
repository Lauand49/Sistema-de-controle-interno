/**
 * Periodo, Dia_Referencia e janelas dos painéis (puro e isomórfico).
 *
 * Todos os dias civis são calculados em America/Sao_Paulo via Intl, então o
 * resultado não depende de `process.env.TZ`. O Dia_Prazo (`dueDate`) é lido
 * pela parte de data em UTC, porque a API grava "AAAA-MM-DD" como meia-noite UTC.
 */

export const PERIODS = ['7d', '30d', '90d', 'tudo'] as const;
export type Periodo = (typeof PERIODS)[number];
export const DEFAULT_PERIODO: Periodo = '30d';
export const PERIOD_DAYS: Record<Exclude<Periodo, 'tudo'>, number> = { '7d': 7, '30d': 30, '90d': 90 };
export const TIME_ZONE = 'America/Sao_Paulo';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 'en-CA' formata como 'AAAA-MM-DD'. */
const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Partes de data e hora em São Paulo, para medir o deslocamento do fuso. */
const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** null/'' → '30d'; valor válido → ele; qualquer outro → null (rota responde 400). */
export function parsePeriodo(raw: string | null | undefined): Periodo | null {
  if (raw === null || raw === undefined || raw === '') return DEFAULT_PERIODO;
  return (PERIODS as readonly string[]).includes(raw) ? (raw as Periodo) : null;
}

/** Dia civil de um instante em São Paulo, 'AAAA-MM-DD' (Dia_Referencia). */
export function saoPauloDayKey(instant: Date): string {
  return dayKeyFormatter.format(instant);
}

/** Dia_Prazo: parte de data em UTC de `dueDate` ('AAAA-MM-DD'); a hora não altera o dia. */
export function dueDayKey(due: Date): string {
  return due.toISOString().slice(0, 10);
}

function parseDayKey(dayKey: string): [number, number, number] {
  const [y, m, d] = dayKey.split('-').map(Number);
  return [y, m, d];
}

/** Soma dias a uma chave 'AAAA-MM-DD' (aritmética em UTC, sem fuso). */
export function addDays(dayKey: string, days: number): string {
  const [y, m, d] = parseDayKey(dayKey);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Deslocamento de São Paulo em `ms` (hora local − hora UTC), em milissegundos. */
function saoPauloOffsetMs(ms: number): number {
  const parts: Record<string, number> = {};
  for (const p of partsFormatter.formatToParts(new Date(ms))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  const hour = parts.hour === 24 ? 0 : parts.hour;
  const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, hour, parts.minute, parts.second);
  // Ignora milissegundos: formatToParts não os expõe.
  return localAsUtc - (ms - (((ms % 1000) + 1000) % 1000));
}

/**
 * Primeiro instante cujo dia em São Paulo é `dayKey` (deslocamento lido via Intl.formatToParts).
 * Normalmente é 00:00 local; em dias de início do horário de verão (00:00 salta para 01:00,
 * a meia-noite não existe) é 01:00 local, o instante da transição.
 */
export function startOfSaoPauloDay(dayKey: string): Date {
  const [y, m, d] = parseDayKey(dayKey);
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - saoPauloOffsetMs(guess);
  // Segunda passada: cobre a fronteira de mudança de horário.
  const second = guess - saoPauloOffsetMs(first);
  // `second` é 00:00 local de `dayKey` se a meia-noite existe nesse dia.
  if (second + saoPauloOffsetMs(second) === guess) return new Date(second);

  // Meia-noite inexistente: os dois candidatos ficam um em cada lado da transição.
  // Busca binária pelo primeiro milissegundo que já pertence a `dayKey`.
  let lo = Math.min(first, second);
  let hi = Math.max(first, second);
  if (saoPauloDayKey(new Date(lo)) === dayKey || saoPauloDayKey(new Date(hi)) !== dayKey) {
    return new Date(second);
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (saoPauloDayKey(new Date(mid)) === dayKey) hi = mid;
    else lo = mid;
  }
  return new Date(hi);
}

export interface PeriodWindow {
  key: Periodo;
  from: Date | null;
  to: Date;
}

/** 'Nd': from = início do dia (N − 1) dias antes do Dia_Referencia; 'tudo': from = null; to = now. */
export function periodWindow(periodo: Periodo, now: Date): PeriodWindow {
  if (periodo === 'tudo') return { key: periodo, from: null, to: now };
  const firstDay = addDays(saoPauloDayKey(now), -(PERIOD_DAYS[periodo] - 1));
  return { key: periodo, from: startOfSaoPauloDay(firstDay), to: now };
}

export interface MetricContext {
  now: Date;
  /** Dia_Referencia. */
  todayKey: string;
  /** Meia-noite UTC do Dia_Referencia: dueDate < corte ⇔ Dia_Prazo < hoje. */
  overdueCutoff: Date;
  window: PeriodWindow;
}

export function buildMetricContext(now: Date, periodo: Periodo): MetricContext {
  const todayKey = saoPauloDayKey(now);
  return {
    now,
    todayKey,
    overdueCutoff: new Date(`${todayKey}T00:00:00.000Z`),
    window: periodWindow(periodo, now),
  };
}

/** (from === null || from ≤ t) && t ≤ to. */
export function inWindow(instant: Date, w: PeriodWindow): boolean {
  const t = instant.getTime();
  return (w.from === null || w.from.getTime() <= t) && t <= w.to.getTime();
}

// ─────────────── Área de análise (/paineis, Etapa 12): período personalizado e Periodo_Anterior ───────────────

export const ANALYSIS_PERIODS = ['7d', '30d', '90d', 'custom'] as const;
export type AnalysisPeriodKey = (typeof ANALYSIS_PERIODS)[number];
export const DEFAULT_ANALYSIS_PERIOD: AnalysisPeriodKey = '30d';
/** Duração máxima de um intervalo personalizado, em dias corridos (inclusive nas duas pontas). */
export const MAX_CUSTOM_DAYS = 366;

/** 'AAAA-MM-DD' que existe no calendário (rejeita 2026-02-30). */
export function isValidDayKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = parseDayKey(value);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Dias corridos de `de` a `ate`, contando as duas pontas (`de === ate` → 1). */
export function daysInclusive(de: string, ate: string): number {
  const [y1, m1, d1] = parseDayKey(de);
  const [y2, m2, d2] = parseDayKey(ate);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY_MS) + 1;
}

/** Último instante do dia civil `dayKey` em São Paulo (um milissegundo antes do início do dia seguinte). */
export function endOfSaoPauloDay(dayKey: string): Date {
  return new Date(startOfSaoPauloDay(addDays(dayKey, 1)).getTime() - 1);
}

/** Mensagem de erro (português) para um intervalo personalizado inválido; `null` se válido. */
export function customRangeError(de: string | undefined, ate: string | undefined): string | null {
  if (!de || !ate) return 'Informe as datas inicial e final do período personalizado.';
  if (!isValidDayKey(de) || !isValidDayKey(ate)) return 'Datas inválidas. Use o formato AAAA-MM-DD.';
  if (ate < de) return 'A data final não pode ser anterior à inicial.';
  if (daysInclusive(de, ate) > MAX_CUSTOM_DAYS) return `O período personalizado vai até ${MAX_CUSTOM_DAYS} dias.`;
  return null;
}

export interface DayRange {
  de: string;
  ate: string;
  days: number;
  /** Início do dia `de` em São Paulo. */
  from: Date;
  /** Último milissegundo do dia `ate` em São Paulo (janela fechada nas duas pontas). */
  to: Date;
}

export interface AnalysisWindow extends DayRange {
  key: AnalysisPeriodKey;
  /** Periodo_Anterior: mesma quantidade de dias, termina no dia anterior a `de`; `null` se não pedido. */
  previous: DayRange | null;
}

function dayRange(de: string, ate: string): DayRange {
  return { de, ate, days: daysInclusive(de, ate), from: startOfSaoPauloDay(de), to: endOfSaoPauloDay(ate) };
}

/**
 * Janela de análise em dias civis de São Paulo. Presets terminam HOJE e cobrem N dias; `custom` usa `de`/`ate`
 * (já validados por `customRangeError`). Com `comparar`, `previous` tem os mesmos dias e termina no dia anterior
 * a `de`: `previous.to + 1 ms === from`, sem sobreposição (janelas fechadas).
 */
export function analysisWindow(
  input: { periodo: AnalysisPeriodKey; de?: string; ate?: string; comparar?: boolean },
  now: Date,
): AnalysisWindow {
  let de: string;
  let ate: string;
  if (input.periodo === 'custom') {
    de = input.de as string;
    ate = input.ate as string;
  } else {
    ate = saoPauloDayKey(now);
    de = addDays(ate, -(PERIOD_DAYS[input.periodo] - 1));
  }
  const current = dayRange(de, ate);
  const previous = input.comparar ? dayRange(addDays(de, -current.days), addDays(de, -1)) : null;
  return { key: input.periodo, ...current, previous };
}

/**
 * Adapta a janela ao `PeriodWindow` das métricas oficiais (`inWindow`, `calculateCommercialMetrics`), que só
 * leem `from` e `to`. `key` é só rótulo ali.
 */
export function toPeriodWindow(range: DayRange): PeriodWindow {
  return { key: '30d', from: range.from, to: range.to };
}
