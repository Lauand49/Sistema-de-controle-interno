'use client';
import React from 'react';
import { Textarea } from '@/components/ui/Input';
import { describeValueDifference, MONEY_INPUT_HINT } from '@/lib/commercial/value-divergence';
import { formatMoneyBRL, normalizeMoneyInput, parseCanonicalMoney } from '@/lib/commercial/money';

const label = (raw: string | null | undefined): string => {
  const normalized = raw ? normalizeMoneyInput(raw) : null;
  const cents = normalized ? parseCanonicalMoney(normalized) : null;
  return cents === null ? '—' : formatMoneyBRL(cents);
};

/**
 * R10.5/R10.6: valor original da proposta e valor final lado a lado, com a diferença absoluta e percentual.
 * Quando diferem e `onJustificationChange` é informado, pede a justificativa (a rota é a autoridade).
 * Só exibe e coleta o texto; nunca grava.
 */
export function ValueComparison({ original, final, justification = '', onJustificationChange, justificationLabel = 'Justificativa para a diferença de valor (obrigatória)', showMoneyHint = false }: {
  original: string | null | undefined;
  final: string | null | undefined;
  justification?: string;
  onJustificationChange?: (value: string) => void;
  justificationLabel?: string;
  showMoneyHint?: boolean;
}) {
  const difference = describeValueDifference(original, final);
  return (
    <div className="space-y-3" data-testid="value-comparison">
      <dl className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-control border border-border bg-surface px-3 py-2">
          <dt className="text-xs text-fg-muted">Valor original da proposta</dt>
          <dd className="font-semibold text-fg" data-testid="value-original">{label(original)}</dd>
        </div>
        <div className="rounded-control border border-border bg-surface px-3 py-2">
          <dt className="text-xs text-fg-muted">Valor final negociado</dt>
          <dd className="font-semibold text-fg" data-testid="value-final">{label(final)}</dd>
        </div>
      </dl>
      {showMoneyHint && <p className="text-xs text-fg-muted">{MONEY_INPUT_HINT}</p>}
      {difference && (
        <p role="status" data-testid="value-difference" className="text-xs text-fg-muted">
          Diferença: <strong className="text-fg">{difference.absoluteLabel}</strong>
          {difference.percentLabel && <> ({difference.percentLabel})</>}
        </p>
      )}
      {difference && onJustificationChange && (
        <label className="block space-y-1 text-sm text-fg">
          {justificationLabel}
          <Textarea value={justification} maxLength={1000} onChange={(event) => onJustificationChange(event.target.value)} />
        </label>
      )}
    </div>
  );
}
