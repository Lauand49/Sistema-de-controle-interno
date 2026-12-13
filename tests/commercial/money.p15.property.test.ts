// Feature: fluxo-comercial-funil-dashboard, Property 15: Conversão de valor textual é só do inequívoco
/**
 * Property 15: para qualquer string, a conversão para numérico só produz resultado quando a string é exatamente
 * um número no formato "1234.56" (ponto decimal, duas casas, sinal opcional); qualquer outra entrada devolve
 * "sem conversão segura". Inclui o round-trip: valor válido convertido e formatado volta ao mesmo número.
 * **Validates: Requirements 10.4, 10.14, 16.10**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatMoneyBRL, isPositiveMoney, normalizeMoneyInput, parseCanonicalMoney } from '@/lib/commercial/money';

const isAsciiDigits = (text: string) => text.length > 0 && [...text].every((char) => char >= '0' && char <= '9');

/** Oráculo por varredura de caracteres (sem expressão regular, para não repetir o código testado). */
function expectedCents(text: string): bigint | null {
  const negative = text.startsWith('-');
  const body = negative ? text.slice(1) : text;
  const dot = body.indexOf('.');
  if (dot < 1) return null;
  const whole = body.slice(0, dot);
  const fraction = body.slice(dot + 1);
  if (!isAsciiDigits(whole) || fraction.length !== 2 || !isAsciiDigits(fraction)) return null;
  if (whole.length > 1 && whole.startsWith('0')) return null;
  const cents = BigInt(whole) * 100n + BigInt(fraction);
  return negative ? -cents : cents;
}

const arbCents = fc.bigInt({ min: 0n, max: 10n ** 15n });
const canonical = (cents: bigint, negative = false): string => {
  const text = `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
  return negative ? `-${text}` : text;
};

/** Textos "quase" monetários, onde mora a ambiguidade (vírgula, milhar, símbolo, espaço, sinal, expoente). */
const arbMoneyLikeText = fc.stringOf(fc.constantFrom(...'0123456789'.split(''), '.', ',', '-', '+', ' ', 'R', '$', 'e', '\n', '\t', '٣'), { maxLength: 14 });

describe('Property 15: Conversão de valor textual é só do inequívoco', () => {
  it('para qualquer texto, parseCanonicalMoney converte se e somente se for exatamente "inteiro.dd"', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 16 }), arbMoneyLikeText, fc.fullUnicodeString({ maxLength: 10 })), (text) => {
        expect(parseCanonicalMoney(text)).toBe(expectedCents(text));
      }),
      { numRuns: 100 },
    );
  });

  it('todo valor no formato "1234.56" converte para os centavos exatos, com ou sem sinal', () => {
    fc.assert(
      fc.property(arbCents, fc.boolean(), (cents, negative) => {
        const text = canonical(cents, negative);
        expect(parseCanonicalMoney(text)).toBe(negative ? -cents : cents);
      }),
      { numRuns: 100 },
    );
  });

  it('qualquer deformação de um valor válido (vírgula, milhar, símbolo, espaço, casas) deixa de converter', () => {
    fc.assert(
      fc.property(
        arbCents,
        fc.constantFrom<(text: string) => string>(
          (t) => t.replace('.', ','),
          (t) => `R$ ${t}`,
          (t) => ` ${t}`,
          (t) => `${t} `,
          (t) => `${t}\n`,
          (t) => `+${t}`,
          (t) => t.slice(0, -1),
          (t) => `${t}0`,
          (t) => t.replace('.', ''),
          (t) => `0${t}`,
          (t) => `${t}e0`,
        ),
        (cents, mutate) => {
          expect(parseCanonicalMoney(mutate(canonical(cents)))).toBeNull();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('isPositiveMoney vale exatamente quando a conversão existe e é maior que zero', () => {
    fc.assert(
      fc.property(fc.oneof(arbMoneyLikeText, arbCents.map((cents) => canonical(cents)), arbCents.map((cents) => canonical(cents, true))), (text) => {
        const cents = expectedCents(text);
        expect(isPositiveMoney(text)).toBe(cents !== null && cents > 0n);
      }),
      { numRuns: 100 },
    );
  });

  it('round-trip: valor válido convertido e formatado em reais volta ao mesmo número', () => {
    fc.assert(
      fc.property(arbCents, (cents) => {
        const text = canonical(cents);
        const parsed = parseCanonicalMoney(text);
        expect(parsed).toBe(cents);
        const formatted = formatMoneyBRL(parsed!);
        const normalized = normalizeMoneyInput(formatted);
        expect(normalized).toBe(text);
        expect(parseCanonicalMoney(normalized!)).toBe(cents);
      }),
      { numRuns: 100 },
    );
  });
});
