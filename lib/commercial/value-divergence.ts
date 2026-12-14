import { differenceInCents, formatMoneyBRL, normalizeMoneyInput, parseCanonicalMoney, percentageChangeBasisPoints } from './money';

export interface PricingDivergence {
  confirmed: string;
  reference: string;
  /** Referência menos confirmado, em centavos (inteiro, sem ponto flutuante). */
  differenceCents: bigint;
}

/**
 * R8.10: compara o valor da proposta confirmado pela pessoa com o `finalPrice` da precificação vinculada.
 * Devolve `null` (sem aviso) se faltar um dos valores, se algum for inválido ou se forem iguais.
 * Só informa; nunca altera o valor confirmado.
 */
export function detectPricingDivergence(confirmedRaw: string | null | undefined, pricingFinalPrice: string | null | undefined): PricingDivergence | null {
  if (!confirmedRaw || !pricingFinalPrice) return null;
  const confirmed = normalizeMoneyInput(confirmedRaw);
  const reference = normalizeMoneyInput(pricingFinalPrice);
  if (!confirmed || !reference) return null;
  const confirmedCents = parseCanonicalMoney(confirmed);
  const referenceCents = parseCanonicalMoney(reference);
  if (confirmedCents === null || referenceCents === null || confirmedCents <= 0n || referenceCents <= 0n) return null;
  const difference = differenceInCents(confirmed, reference);
  if (difference === null || difference === 0n) return null;
  return { confirmed, reference, differenceCents: difference };
}

export function pricingDivergenceMessage(divergence: PricingDivergence): string {
  return `O valor confirmado (${formatMoneyBRL(parseCanonicalMoney(divergence.confirmed)!)}) difere do preço final da precificação vinculada (${formatMoneyBRL(parseCanonicalMoney(divergence.reference)!)}). O valor confirmado por você será mantido.`;
}

export const MONEY_INPUT_HINT = 'Digite em reais, com vírgula para os centavos. Exemplo: 1.234,56.';

export interface SuggestionConflict {
  typed: string;
  suggested: string;
  /** Texto para exibir: formatado em reais quando o valor é inequívoco; senão, o texto como foi digitado. */
  typedLabel: string;
  suggestedLabel: string;
}

const moneyLabel = (raw: string): string => {
  const normalized = normalizeMoneyInput(raw);
  const cents = normalized ? parseCanonicalMoney(normalized) : null;
  return cents === null ? raw.trim() : formatMoneyBRL(cents);
};

/**
 * R8.10 / D-24: compara o valor já digitado com o valor sugerido pela IA a partir do PDF.
 * Devolve `null` (pode aplicar a sugestão) se não há sugestão, se o campo está vazio ou se os dois são
 * iguais em centavos. Se não for possível provar que são iguais (inclusive formato ambíguo ou inválido
 * em qualquer lado), devolve o conflito: nada é convertido nem substituído em silêncio (D-18).
 */
export function detectSuggestionConflict(typedRaw: string | null | undefined, suggestedRaw: string | null | undefined): SuggestionConflict | null {
  const typed = (typedRaw ?? '').trim();
  const suggested = (suggestedRaw ?? '').trim();
  if (!typed || !suggested) return null;
  const typedNormalized = normalizeMoneyInput(typed);
  const suggestedNormalized = normalizeMoneyInput(suggested);
  const typedCents = typedNormalized ? parseCanonicalMoney(typedNormalized) : null;
  const suggestedCents = suggestedNormalized ? parseCanonicalMoney(suggestedNormalized) : null;
  if (typedCents !== null && suggestedCents !== null && typedCents === suggestedCents) return null;
  if (typedCents === null && suggestedCents === null && typed === suggested) return null;
  return { typed, suggested, typedLabel: moneyLabel(typed), suggestedLabel: moneyLabel(suggested) };
}

export interface ValueDifference {
  differenceCents: bigint;
  /** Ex.: "+R$ 500,00" ou "-R$ 500,00". */
  absoluteLabel: string;
  /** Ex.: "+5,26%"; `null` se o valor original for zero ou inválido. */
  percentLabel: string | null;
}

/** R10.5: diferença absoluta e percentual entre o valor original e o final, em inteiros. `null` se iguais ou inválidos. */
export function describeValueDifference(originalRaw: string | null | undefined, finalRaw: string | null | undefined): ValueDifference | null {
  const original = originalRaw ? normalizeMoneyInput(originalRaw) : null;
  const final = finalRaw ? normalizeMoneyInput(finalRaw) : null;
  if (!original || !final) return null;
  const difference = differenceInCents(original, final);
  if (difference === null || difference === 0n) return null;
  const basisPoints = percentageChangeBasisPoints(original, final);
  const sign = difference > 0n ? '+' : '-';
  const absolute = difference < 0n ? -difference : difference;
  const percentLabel = basisPoints === null
    ? null
    : `${sign}${(basisPoints / 100n).toString()},${(basisPoints % 100n).toString().padStart(2, '0')}%`;
  return { differenceCents: difference, absoluteLabel: `${sign}${formatMoneyBRL(absolute)}`, percentLabel };
}
