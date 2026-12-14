/** Tarefa 2.12: lib/commercial/validators.ts (R3.9, R3.10, R4.5, R14.7). */
import { describe, expect, it } from 'vitest';
import {
  MAX_JUSTIFICATION_LENGTH,
  isValidCalendarDate,
  isValidCurrencyField,
  isValidTime,
  validateCommercialFieldValue,
  validateJustification,
} from '@/lib/commercial/validators';

describe('isValidCalendarDate (AAAA-MM-DD existente no calendário)', () => {
  it('29/02 existe só em ano bissexto', () => {
    expect(isValidCalendarDate('2028-02-29')).toBe(true); // bissexto
    expect(isValidCalendarDate('2027-02-29')).toBe(false); // não bissexto
    expect(isValidCalendarDate('2000-02-29')).toBe(true); // divisível por 400
    expect(isValidCalendarDate('2100-02-29')).toBe(false); // século não divisível por 400
  });

  it('31 de mês de 30 dias e dia/mês fora do intervalo são recusados', () => {
    expect(isValidCalendarDate('2027-04-31')).toBe(false);
    expect(isValidCalendarDate('2027-06-31')).toBe(false);
    expect(isValidCalendarDate('2027-05-31')).toBe(true);
    expect(isValidCalendarDate('2027-13-01')).toBe(false);
    expect(isValidCalendarDate('2027-00-10')).toBe(false);
    expect(isValidCalendarDate('2027-01-00')).toBe(false);
    expect(isValidCalendarDate('2027-01-32')).toBe(false);
  });

  it('só aceita o formato AAAA-MM-DD com zeros à esquerda', () => {
    expect(isValidCalendarDate('31/04/2027')).toBe(false);
    expect(isValidCalendarDate('29/02/2028')).toBe(false);
    expect(isValidCalendarDate('2027-4-1')).toBe(false);
    expect(isValidCalendarDate('27-04-01')).toBe(false);
    expect(isValidCalendarDate(' 2027-04-01')).toBe(false);
    expect(isValidCalendarDate('2027-04-01 ')).toBe(false);
    expect(isValidCalendarDate('2027-04-01T10:00')).toBe(false);
    expect(isValidCalendarDate('')).toBe(false);
    expect(isValidCalendarDate('abc')).toBe(false);
  });
});

describe('isValidTime (HH:MM de 00:00 a 23:59)', () => {
  it('aceita os limites do dia', () => {
    expect(isValidTime('00:00')).toBe(true);
    expect(isValidTime('09:05')).toBe(true);
    expect(isValidTime('23:59')).toBe(true);
  });

  it('recusa 24:00, minutos fora do intervalo e formatos sem zero à esquerda', () => {
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('12:60')).toBe(false);
    expect(isValidTime('9:5')).toBe(false);
    expect(isValidTime('9:05')).toBe(false);
    expect(isValidTime('09:5')).toBe(false);
    expect(isValidTime('0905')).toBe(false);
    expect(isValidTime('09:05:00')).toBe(false);
    expect(isValidTime(' 09:05')).toBe(false);
    expect(isValidTime('')).toBe(false);
  });
});

describe('validateJustification (obrigatória, até 1.000 caracteres)', () => {
  it('aceita de 1 a 1.000 caracteres', () => {
    expect(MAX_JUSTIFICATION_LENGTH).toBe(1000);
    expect(validateJustification('a')).toBeNull();
    expect(validateJustification('a'.repeat(1000))).toBeNull();
    expect(validateJustification('Cliente pediu desconto após reunião de ajuste')).toBeNull();
  });

  it('recusa 1.001 caracteres com mensagem em português', () => {
    expect(validateJustification('a'.repeat(1001))).toBe('A justificativa deve ter no máximo 1.000 caracteres.');
  });

  it.each([
    ['vazia', ''],
    ['só espaços', '     '],
    ['só tabulação', '\t\t'],
    ['só quebra de linha', '\n'],
    ['quebra de linha Windows', '\r\n'],
    ['mistura de espaço, tabulação e quebra de linha', ' \t\r\n \t'],
  ])('recusa justificativa %s', (_name, value) => {
    expect(validateJustification(value)).toBe('A justificativa é obrigatória.');
  });

  it('texto com espaços nas pontas e conteúdo no meio é aceito', () => {
    expect(validateJustification('  motivo  ')).toBeNull();
  });
});

describe('campos CURRENCY e DATE (R3.9, R3.10)', () => {
  it('isValidCurrencyField aceita número com ponto decimal', () => {
    for (const ok of ['0', '10', '1234.5', '1234.56', '-5.00', '0.99']) expect(isValidCurrencyField(ok)).toBe(true);
    for (const bad of ['1.234,56', '12,5', 'R$ 10', '', '1.', '.5', '010', '1.234', '1e3', 'abc', ' 10']) expect(isValidCurrencyField(bad)).toBe(false);
  });

  it('validateCommercialFieldValue: vazio é aceito; texto inválido devolve mensagem em português', () => {
    expect(validateCommercialFieldValue('CURRENCY', '')).toBeNull();
    expect(validateCommercialFieldValue('CURRENCY', null)).toBeNull();
    expect(validateCommercialFieldValue('DATE', undefined)).toBeNull();
    expect(validateCommercialFieldValue('CURRENCY', '1234.56')).toBeNull();
    expect(validateCommercialFieldValue('CURRENCY', '1.234,56')).toBe('Informe um número válido usando ponto decimal.');
    expect(validateCommercialFieldValue('DATE', '2028-02-29')).toBeNull();
    expect(validateCommercialFieldValue('DATE', '2027-02-29')).toBe('Informe uma data válida no formato AAAA-MM-DD.');
    expect(validateCommercialFieldValue('DATE', '31/04/2027')).toBe('Informe uma data válida no formato AAAA-MM-DD.');
    expect(validateCommercialFieldValue('CURRENCY', 10)).toBe('O valor informado tem formato inválido.');
  });

  it('outros tipos de campo não são restringidos por este validador', () => {
    expect(validateCommercialFieldValue('TEXT', 'qualquer coisa')).toBeNull();
    expect(validateCommercialFieldValue('SELECT', 'x')).toBeNull();
  });
});
