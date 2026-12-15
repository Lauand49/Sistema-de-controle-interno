'use client';
import React, { useId } from 'react';
import { Select } from '@/components/ui/Input';
/** Filtro de lista única: rótulo visível e "Todos" para não filtrar. */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
  allLabel = 'Todos',
}: {
  label: string;
  value: string | undefined;
  options: readonly { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
  allLabel?: string;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-fg-muted">
        {label}
      </label>
      <Select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)} className="max-w-full">
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {value !== undefined && !options.some((o) => o.value === value) ? <option value={value}>{value}</option> : null}
      </Select>
    </div>
  );
}
