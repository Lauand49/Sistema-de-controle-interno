'use client';
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { detectPricingDivergence, pricingDivergenceMessage } from '@/lib/commercial/value-divergence';

/** Aviso informativo (R8.10). Não altera nem bloqueia nada; sem precificação ou sem valor, não renderiza. */
export function PricingDivergenceNotice({ confirmedValue, pricingFinalPrice }: { confirmedValue: string | null | undefined; pricingFinalPrice: string | null | undefined }) {
  const divergence = detectPricingDivergence(confirmedValue, pricingFinalPrice);
  if (!divergence) return null;
  return (
    <p role="status" data-testid="pricing-divergence" className="flex items-start gap-2 rounded-control border border-warning/40 bg-warning-subtle px-3 py-2 text-xs text-warning-soft">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{pricingDivergenceMessage(divergence)}</span>
    </p>
  );
}
