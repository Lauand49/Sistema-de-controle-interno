export const MAX_JUSTIFICATION_LENGTH = 1_000;

export function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function validateJustification(value: string): string | null {
  if (value.trim().length === 0) return 'A justificativa é obrigatória.';
  if (value.length > MAX_JUSTIFICATION_LENGTH) return 'A justificativa deve ter no máximo 1.000 caracteres.';
  return null;
}

export function isValidCurrencyField(value: string): boolean {
  return /^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value);
}

export function validateCommercialFieldValue(type: string, value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return 'O valor informado tem formato inválido.';
  if (type === 'DATE' && !isValidCalendarDate(value)) return 'Informe uma data válida no formato AAAA-MM-DD.';
  if (type === 'CURRENCY' && !isValidCurrencyField(value)) return 'Informe um número válido usando ponto decimal.';
  return null;
}
