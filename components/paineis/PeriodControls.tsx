'use client';
import React, { useEffect, useId, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { DateInput, Select } from '@/components/ui/Input';
import { customRangeError, type AnalysisPeriodKey } from '@/lib/dashboards/period';
import type { RangeParams } from '@/lib/paineis/params';

const OPTIONS: { value: AnalysisPeriodKey; label: string }[] = [
  { value: '7d', label: 'Últimos 7 dias' },
  { value: '30d', label: 'Últimos 30 dias' },
  { value: '90d', label: 'Últimos 90 dias' },
  { value: 'custom', label: 'Personalizado' },
];

/**
 * Período (7, 30, 90 dias ou intervalo) e comparação com o período anterior. Tudo vai para a URL: o intervalo
 * personalizado só é aplicado com "Aplicar", depois de validado (as datas valem em America/Sao_Paulo).
 */
export function PeriodControls({ range, onChange }: { range: RangeParams; onChange: (range: RangeParams) => void }) {
  const id = useId();
  const [mode, setMode] = useState<AnalysisPeriodKey>(range.periodo);
  const [de, setDe] = useState(range.de ?? '');
  const [ate, setAte] = useState(range.ate ?? '');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setMode(range.periodo);
    setDe(range.de ?? '');
    setAte(range.ate ?? '');
    setError(null);
  }, [range.periodo, range.de, range.ate]);

  const choose = (value: AnalysisPeriodKey) => {
    setMode(value);
    if (value !== 'custom') onChange({ periodo: value, comparar: range.comparar });
  };
  const apply = () => {
    const problem = customRangeError(de, ate);
    setError(problem);
    if (!problem) onChange({ periodo: 'custom', de, ate, comparar: range.comparar });
  };
  const toggleCompare = (checked: boolean) => {
    onChange({ ...range, comparar: checked });
  };
  return (
    <div role="group" aria-label="Período" className="flex flex-wrap items-end gap-3 rounded-card border border-border bg-surface-raised p-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-periodo`} className="flex items-center gap-1.5 text-xs font-medium text-fg-muted">
          <CalendarRange className="h-3.5 w-3.5 text-primary-soft" aria-hidden="true" />
          Período
        </label>
        <Select id={`${id}-periodo`} value={mode} onChange={(e) => choose(e.target.value as AnalysisPeriodKey)}>
          {OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>
      {mode === 'custom' ? (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-de`} className="text-xs font-medium text-fg-muted">
              De
            </label>
            <DateInput id={`${id}-de`} value={de} onChange={(e) => setDe(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-ate`} className="text-xs font-medium text-fg-muted">
              Até
            </label>
            <DateInput id={`${id}-ate`} value={ate} onChange={(e) => setAte(e.target.value)} />
          </div>
          <Button variant="secondary" onClick={apply}>
            Aplicar
          </Button>
        </>
      ) : null}
      <div className="flex flex-col">
        <label className="flex min-h-10 items-center gap-2 text-sm text-fg">
          <input
            type="checkbox"
            checked={range.comparar}
            onChange={(e) => toggleCompare(e.target.checked)}
            aria-describedby={`${id}-comparar`}
            className="h-4 w-4 accent-primary"
          />
          Comparar com o período anterior
        </label>
        <p id={`${id}-comparar`} className="text-xs text-fg-muted">
          A variação aparece só nos indicadores &quot;No período&quot;; a situação atual não tem período anterior.
        </p>
      </div>
      {error ? (
        <p role="alert" className="w-full text-xs text-danger-soft">
          {error}
        </p>
      ) : null}
    </div>
  );
}
