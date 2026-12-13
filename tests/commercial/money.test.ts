/** Tarefa 2.10: lib/commercial/money.ts (R10.2, R10.4, R10.5, R10.14, R16.10). */
import { describe, expect, it } from 'vitest';
import {
  differenceInCents,
  formatMoneyBRL,
  isPositiveMoney,
  normalizeMoneyInput,
  parseCanonicalMoney,
  percentageChangeBasisPoints,
} from '@/lib/commercial/money';

describe('parseCanonicalMoney: só o formato inequívoco "1234.56"', () => {
  it.each([
    ['1234.56', 123456n],
    ['0.01', 1n],
    ['0.00', 0n],
    ['10.00', 1000n],
    ['-5.50', -550n],
    ['999999999999.99', 99999999999999n],
  ])('"%s" converte', (text, cents) => {
    expect(parseCanonicalMoney(text)).toBe(cents);
  });

  it.each([
    ['1.234,56', 'separador de milhar brasileiro'],
    ['12,5', 'vírgula decimal'],
    ['R$ 10', 'símbolo da moeda'],
    ['R$ 10,00', 'moeda e vírgula'],
    ['', 'vazio'],
    ['   ', 'só espaços'],
    ['abc', 'texto'],
    ['10', 'sem casas decimais'],
    ['12.5', 'uma casa decimal'],
    ['12.345', 'três casas decimais (parece milhar)'],
    ['1,234.56', 'padrão americano com vírgula de milhar'],
    ['+10.00', 'sinal positivo explícito'],
    ['010.00', 'zero à esquerda'],
    ['.50', 'sem parte inteira'],
    ['10.', 'sem decimais após o ponto'],
    [' 10.00', 'espaço antes'],
    ['10.00 ', 'espaço depois'],
    ['10.00\n', 'quebra de linha depois'],
    ['1e3', 'notação científica'],
    ['١٢.٣٤', 'dígitos não ASCII'],
    ['--5.00', 'sinal duplo'],
  ])('"%s" não converte (%s)', (text) => {
    expect(parseCanonicalMoney(text)).toBeNull();
  });
});

describe('isPositiveMoney: zero e negativo recusados no Fechamento', () => {
  it('aceita só valor maior que zero com duas casas', () => {
    expect(isPositiveMoney('0.01')).toBe(true);
    expect(isPositiveMoney('1234.56')).toBe(true);
    expect(isPositiveMoney('0.00')).toBe(false);
    expect(isPositiveMoney('-0.00')).toBe(false);
    expect(isPositiveMoney('-10.00')).toBe(false);
    expect(isPositiveMoney('10')).toBe(false);
    expect(isPositiveMoney('10,00')).toBe(false);
    expect(isPositiveMoney('')).toBe(false);
    expect(isPositiveMoney('abc')).toBe(false);
  });
});

describe('differenceInCents e percentageChangeBasisPoints (R10.5)', () => {
  it('diferença absoluta entre o valor original e o final, com sinal', () => {
    expect(differenceInCents('1000.00', '900.00')).toBe(-10000n);
    expect(differenceInCents('1000.00', '1250.50')).toBe(25050n);
    expect(differenceInCents('1000.00', '1000.00')).toBe(0n);
  });

  it('devolve null se algum dos valores não for inequívoco', () => {
    expect(differenceInCents('1000,00', '900.00')).toBeNull();
    expect(differenceInCents('1000.00', 'abc')).toBeNull();
    expect(percentageChangeBasisPoints('x', '1.00')).toBeNull();
    expect(percentageChangeBasisPoints('1.00', '')).toBeNull();
  });

  it('percentual absoluto em pontos-base (100 = 1%), por aritmética inteira', () => {
    expect(percentageChangeBasisPoints('1000.00', '900.00')).toBe(1000n); // 10%
    expect(percentageChangeBasisPoints('1000.00', '1100.00')).toBe(1000n); // 10%, subir ou descer dá o mesmo módulo
    expect(percentageChangeBasisPoints('1000.00', '1000.00')).toBe(0n);
    expect(percentageChangeBasisPoints('200.00', '300.00')).toBe(5000n); // 50%
  });

  it('arredonda para o ponto-base mais próximo (meio para cima)', () => {
    expect(percentageChangeBasisPoints('300.00', '301.00')).toBe(33n); // 0,3333%
    expect(percentageChangeBasisPoints('300.00', '302.00')).toBe(67n); // 0,6667%
    expect(percentageChangeBasisPoints('20000.00', '20001.00')).toBe(1n); // 0,005% → 0,5 bp → 1
  });

  it('original zero não tem percentual', () => {
    expect(percentageChangeBasisPoints('0.00', '10.00')).toBeNull();
  });

  it('o percentual nunca é negativo, nem com original negativo (contrato "absoluto")', () => {
    expect(percentageChangeBasisPoints('-100.00', '-50.00')).toBe(5000n);
    expect(percentageChangeBasisPoints('-100.00', '-150.00')).toBe(5000n);
  });

  it('valores grandes não perdem precisão (sem float)', () => {
    expect(differenceInCents('90071992547409.93', '90071992547409.94')).toBe(1n);
  });
});

describe('formatMoneyBRL', () => {
  it('formata em reais com milhar em ponto e centavos em vírgula', () => {
    expect(formatMoneyBRL(123456n)).toBe('R$ 1.234,56');
    expect(formatMoneyBRL(5n)).toBe('R$ 0,05');
    expect(formatMoneyBRL(0n)).toBe('R$ 0,00');
    expect(formatMoneyBRL(100000000n)).toBe('R$ 1.000.000,00');
  });

  it('negativos levam o sinal antes do símbolo', () => {
    expect(formatMoneyBRL(-150n)).toBe('-R$ 1,50');
  });
});

describe('normalizeMoneyInput (digitação da pessoa; separado de parseCanonicalMoney)', () => {
  it('converte as formas inequívocas para o formato do banco', () => {
    expect(normalizeMoneyInput('R$ 1.234,56')).toBe('1234.56');
    expect(normalizeMoneyInput('1234.56')).toBe('1234.56');
    expect(normalizeMoneyInput('10')).toBe('10.00');
    expect(normalizeMoneyInput('0,5')).toBe('0.50');
  });

  it('recusa o que não for número monetário', () => {
    expect(normalizeMoneyInput('')).toBeNull();
    expect(normalizeMoneyInput('   ')).toBeNull();
    expect(normalizeMoneyInput('abc')).toBeNull();
    expect(normalizeMoneyInput('1,234.56')).toBeNull();
    expect(normalizeMoneyInput('1,2,3')).toBeNull();
  });
});
