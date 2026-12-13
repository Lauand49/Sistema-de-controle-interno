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

/** Normaliza entradas inequívocas em reais para o formato decimal canônico usado no banco. */
export function normalizeMoneyInput(raw: string): string | null {
  let value = raw.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!value) return null;
  if (value.includes(',')) {
    if (!/^\d{1,3}(?:\.\d{3})*,\d{1,2}$/.test(value) && !/^\d+,\d{1,2}$/.test(value)) return null;
    const [whole, fraction] = value.replace(/\./g, '').split(',');
    value = `${whole}.${fraction.padEnd(2, '0')}`;
  } else if (/^\d+$/.test(value)) {
    value = `${value}.00`;
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(value)) {
    value = `${value.replace(/\./g, '')}.00`;
  } else if (/^\d+\.\d{1,2}$/.test(value)) {
    const [whole, fraction] = value.split('.');
    value = `${whole}.${fraction.padEnd(2, '0')}`;
  }
  return parseCanonicalMoney(value) === null ? null : value;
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
  const base = before < 0n ? -before : before;
  return (absoluteDelta * 10_000n + base / 2n) / base;
}
