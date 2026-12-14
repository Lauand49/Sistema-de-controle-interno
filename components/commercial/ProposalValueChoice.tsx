'use client';
import React from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { ProposalValueConflict } from '@/lib/proposal-extraction';

/**
 * R8.10 / D-24: o PDF sugeriu um valor diferente do já digitado. Nada é substituído até a pessoa escolher.
 * A escolha só mexe no formulário; o valor é gravado depois, pelo botão de salvar ou de confirmar da janela.
 */
export function ProposalValueChoice({ conflict, onKeep, onUse }: { conflict: ProposalValueConflict | null; onKeep: () => void; onUse: () => void }) {
  if (!conflict) return null;
  return (
    <div role="alert" data-testid="proposal-value-choice" className="space-y-3 rounded-control border border-warning/40 bg-warning-subtle px-3 py-3 text-sm text-warning-soft">
      <p className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>A IA sugeriu, a partir do PDF, um valor diferente do que você digitou. Escolha qual manter antes de continuar.</span>
      </p>
      <dl className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-control border border-border bg-surface px-3 py-2">
          <dt className="text-xs text-fg-muted">Valor digitado</dt>
          <dd className="font-semibold text-fg" data-testid="typed-value">{conflict.typedLabel}</dd>
        </div>
        <div className="rounded-control border border-border bg-surface px-3 py-2">
          <dt className="text-xs text-fg-muted">Valor sugerido pela IA (a conferir)</dt>
          <dd className="font-semibold text-fg" data-testid="suggested-value">{conflict.suggestedLabel}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={onKeep}>Manter o valor digitado</Button>
        <Button size="sm" variant="primary" onClick={onUse}>Usar o valor sugerido</Button>
      </div>
    </div>
  );
}
