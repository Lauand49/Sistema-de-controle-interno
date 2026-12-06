const CANONICAL_TWO_DECIMALS = /^-?(?:0|[1-9]\d*)\.\d{2}$/;

/** Converts only an unambiguous decimal string to integer cents. */
export function parseCanonicalMoney(value: string): bigint | null {
  if (!CANONICAL_TWO_DECIMALS.test(value)) return null;
  const negative = value.startsWith('-');
  const unsigned = negative ? value.slice(1) : value;
  const [whole, fraction] = unsigned.split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction);
  return negative ? -cents : cents;
}

export function isPositiveMoney(value: string): boolean {
  const cents = parseCanonicalMoney(value);
  return cents !== null && cents > 0n;
}

export function formatMoneyBRL(cents: bigint): string {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  const formattedWhole = new Intl.NumberFormat('pt-BR').format(whole);
  return `${negative ? '-' : ''}R$ ${formattedWhole},${fraction}`;
}

export function differenceInCents(original: string, current: string): bigint | null {
  const before = parseCanonicalMoney(original);
  const after = parseCanonicalMoney(current);
  return before === null || after === null ? null : after - before;
}

/** Returns the absolute percentage change in basis points (100 = 1%). */
export function percentageChangeBasisPoints(original: string, current: string): bigint | null {
  const before = parseCanonicalMoney(original);
  const after = parseCanonicalMoney(current);
  if (before === null || after === null || before === 0n) return null;
  const delta = after - before;
  const absoluteDelta = delta < 0n ? -delta : delta;
  return (absoluteDelta * 10_000n + before / 2n) / before;
}
