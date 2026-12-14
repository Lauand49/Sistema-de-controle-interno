/** Utilidades de apresentação (sem dependências de React). */
import { normalizeMoneyInput } from '@/lib/commercial/money';

/** Junta classes ignorando valores falsos. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** "1 funil", "3 funis". Zero usa o plural, como em português ("0 pendentes"). */
export function pluralize(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

const brl = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Valor gravado ("4", "1234.5") → "4,00", "1.234,50". Texto que não é número volta como veio.
 * Só exibição: o valor gravado NÃO muda.
 */
export function formatBRL(stored: string | null | undefined): string {
  if (stored === null || stored === undefined || stored.trim() === '') return '';
  const n = Number(stored);
  return Number.isFinite(n) ? brl.format(n) : stored;
}

export { MONEY_INPUT_HINT } from '@/lib/commercial/value-divergence';

const AMBIGUOUS_MONEY_WARNING =
  'Formato de valor ambíguo. Confira antes de salvar: use vírgula para os centavos, como em 1.234,56.';

/**
 * Aviso para texto monetário digitado que não é inequívoco (R10.14, D-18). Usa a mesma regra de
 * `normalizeMoneyInput`; devolve `null` quando o texto está vazio ou é inequívoco.
 * Só informa: nunca converte nem altera o valor gravado. "1.234" sem vírgula é ambíguo
 * (mil duzentos e trinta e quatro ou um e meio centavo?), apesar de o normalizador de mil aceitá-lo.
 */
export function moneyInputWarning(typed: string | null | undefined): string | null {
  const text = (typed ?? '').trim();
  if (text === '') return null;
  if (/^\d{1,3}(?:\.\d{3})+$/.test(text.replace(/^R\$\s*/i, ''))) return AMBIGUOUS_MONEY_WARNING;
  return normalizeMoneyInput(text) === null ? AMBIGUOUS_MONEY_WARNING : null;
}

/**
 * Texto digitado → formato gravado (ponto decimal, como `<input type="number">` entregava).
 * "4,5" → "4.5"; "1.234,56" → "1234.56"; "12.5" → "12.5"; letras são descartadas.
 */
export function normalizeDecimalInput(typed: string): string {
  const cleaned = typed.replace(/[^\d.,-]/g, '');
  const sign = cleaned.startsWith('-') ? '-' : '';
  const body = cleaned.replace(/-/g, '');
  if (body.includes(',')) {
    const [int, ...rest] = body.split(',');
    return `${sign}${int.replace(/\./g, '')}${rest.length ? `.${rest.join('').replace(/\./g, '')}` : ''}`;
  }
  return `${sign}${body}`;
}
