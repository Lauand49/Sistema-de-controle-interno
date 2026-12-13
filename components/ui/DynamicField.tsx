'use client';

import React from 'react';
import { Field } from '@/types';
import { AlertCircle, Sparkles } from 'lucide-react';
import { MONEY_INPUT_HINT } from '@/lib/ui/format';
import { CurrencyInput } from './CurrencyInput';
import { DateInput, Input, Select, Textarea } from './Input';

interface DynamicFieldProps {
  field: Field;
  value: string;
  onChange: (val: string) => void;
  isMissing?: boolean;
  disabled?: boolean;
  /** Aviso sob o campo (ex.: sugestão da IA a conferir). `review` = conferir; `blank` = não encontrado. */
  hint?: { tone: 'review' | 'blank'; text: string } | null;
}

export const DynamicField: React.FC<DynamicFieldProps> = ({
  field,
  value,
  onChange,
  isMissing = false,
  disabled = false,
  hint = null,
}) => {
  let parsedOptions: string[] = [];
  if (field.type === 'SELECT' && field.options) {
    try {
      parsedOptions = JSON.parse(field.options);
    } catch {
      parsedOptions = field.options.split(',').map((s) => s.trim());
    }
  }

  const inputId = `df-${field.id}`;
  const missingId = `${inputId}-missing`;
  const common = {
    id: inputId,
    disabled,
    invalid: isMissing,
    'aria-describedby': isMissing ? missingId : undefined,
  } as const;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="flex items-center gap-2 text-xs font-semibold text-fg">
          {field.label}
          {field.required && (
            <span className="text-[11px] font-semibold uppercase tracking-wide text-danger-soft bg-danger-subtle px-1.5 py-0.5 rounded">
              Obrigatório
            </span>
          )}
        </label>
        {isMissing && (
          <span id={missingId} role="alert" className="flex items-center gap-1 text-xs text-danger-soft font-semibold">
            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> Preenchimento necessário
          </span>
        )}
      </div>
      {field.type === 'TEXT' && (
        <Input {...common} type="text" value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={`Digite ${field.label.toLowerCase()}`} />
      )}
      {field.type === 'NUMBER' && (
        <Input {...common} type="number" value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="0" />
      )}
      {field.type === 'CURRENCY' && (
        <>
          <CurrencyInput
            {...common}
            warnAmbiguous
            aria-describedby={[isMissing ? missingId : null, `${inputId}-hint`].filter(Boolean).join(' ')}
            value={value || ''}
            onChange={onChange}
          />
          <p id={`${inputId}-hint`} className="text-xs text-fg-muted">{MONEY_INPUT_HINT}</p>
        </>
      )}
      {field.type === 'DATE' && <DateInput {...common} value={value || ''} onChange={(e) => onChange(e.target.value)} />}
      {field.type === 'SELECT' && (
        <Select {...common} value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">-- Selecione uma opção --</option>
          {parsedOptions.map((opt, idx) => (
            <option key={idx} value={opt}>
              {opt}
            </option>
          ))}
        </Select>
      )}
      {field.type === 'TEXTAREA' && (
        <Textarea {...common} value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={`Digite ${field.label.toLowerCase()}`} />
      )}
      {hint && (
        <p
          className={`flex items-start gap-1 text-xs font-medium ${hint.tone === 'review' ? 'text-warning-soft' : 'text-fg-muted'}`}
        >
          <Sparkles className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" /> {hint.text}
        </p>
      )}
    </div>
  );
};
