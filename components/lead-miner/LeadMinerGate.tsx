'use client';
import { ButtonLink } from '@/components/ui/Button';

import React from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { useProfile } from '@/contexts/ProfileContext';
import { canUseNegociosTools } from '@/lib/permissions';

export const LEAD_MINER_ACCESS_DENIED =
  'Acesso negado — o Minerador de Leads é exclusivo de Negócios e da Presidência.';

/**
 * Portão de acesso das telas do Minerador de Leads (Req. 19.4).
 * Enquanto a sessão carrega mostra um skeleton; sem `canUseNegociosTools` exibe a mensagem
 * de acesso negado e NÃO monta os filhos, portanto nenhuma requisição às rotas do minerador.
 */
export const LeadMinerGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentProfile, loading } = useProfile();

  if (loading) {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="space-y-4 animate-pulse">
        <span className="sr-only">Carregando…</span>
        <div className="h-8 w-64 rounded-control bg-surface-hover" />
        <div className="h-40 rounded-card border border-border bg-surface-raised/60" />
        <div className="h-40 rounded-card border border-border bg-surface-raised/60" />
      </div>
    );
  }

  if (!canUseNegociosTools(currentProfile)) {
    return (
      <div
        role="alert"
        className="mx-auto flex max-w-lg flex-col items-center gap-5 rounded-card border border-border bg-surface-raised/60 p-8 text-center"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-card border border-warning/30 bg-warning-subtle text-warning-soft">
          <Lock className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="text-base font-semibold text-fg">{LEAD_MINER_ACCESS_DENIED}</p>
        <ButtonLink size="md" href="/tools">
          Voltar para Ferramentas
        </ButtonLink>
      </div>
    );
  }

  return <>{children}</>;
};

export default LeadMinerGate;
