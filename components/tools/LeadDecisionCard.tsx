'use client';

import React, { useState } from 'react';
import {
  Building2,
  User,
  Phone,
  Tag,
  Check,
  X,
  FileText,
  AlertTriangle,
  ChevronDown,
  Sparkles, Lock } from 'lucide-react';
import { Input } from '@/components/ui/Input';

export interface TriageLead {
  id: string;
  companyName: string;
  contactName?: string | null;
  contactInfo?: string | null;
  segment?: string | null;
  actionPlan: string;
  notes?: string | null;
  status: string;
}

interface LeadDecisionCardProps {
  lead: TriageLead;
  currentIndex: number;
  totalCount: number;
  readOnly?: boolean;
  onApprove: (lead: TriageLead) => void;
  onDiscard: (lead: TriageLead, reason: string) => void;
}

const DEFAULT_DISCARD_REASONS = [
  'Sem perfil / Fora de escopo',
  'Contato inválido / Não atende',
  'Empresa inativa / Fechada',
  'Fora da região atendida',
  'Já atendido anteriormente',
];

export const LeadDecisionCard: React.FC<LeadDecisionCardProps> = ({
  lead,
  currentIndex,
  totalCount,
  readOnly = false,
  onApprove,
  onDiscard,
}) => {
  const [discardReason, setDiscardReason] = useState<string>('');
  const [isDiscardOpen, setIsDiscardOpen] = useState<boolean>(false);
  const [animationClass, setAnimationClass] = useState<string>('');

  const handleApproveClick = () => {
    setAnimationClass('translate-x-16 opacity-0 rotate-3 transition-all duration-200');
    setTimeout(() => {
      onApprove(lead);
      setAnimationClass('');
    }, 200);
  };

  const handleDiscardClick = (reasonToUse?: string) => {
    const finalReason = reasonToUse || discardReason || 'Sem perfil comercial identificado';
    setAnimationClass('-translate-x-16 opacity-0 -rotate-3 transition-all duration-200');
    setTimeout(() => {
      onDiscard(lead, finalReason);
      setAnimationClass('');
      setIsDiscardOpen(false);
      setDiscardReason('');
    }, 200);
  };

  return (
    <div className={`w-full max-w-xl mx-auto transition-transform ${animationClass}`}>
      <div className="relative rounded-3xl bg-surface-raised/90 border border-border shadow-overlay p-7 flex flex-col space-y-6">
        {/* Top Header Badge & Counter */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse" />
            <span className="text-xs font-semibold uppercase tracking-wider text-primary-soft">
              Decisão de Prospecção
            </span>
          </div>

          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-hover/80 border border-border-strong text-xs font-semibold text-fg">
            <span>Lead</span>
            <strong className="text-fg">{currentIndex + 1}</strong>
            <span className="text-fg-muted">/</span>
            <span>{totalCount}</span>
          </div>
        </div>

        {/* Company and Segment Info */}
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-3.5 rounded-card bg-primary-subtle text-primary-soft border border-primary/30 shadow-inner">
                <Building2 className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-2xl font-semibold text-fg tracking-tight leading-tight">
                  {lead.companyName}
                </h3>
                {lead.segment ? (
                  <span className="inline-flex items-center gap-1 mt-1 text-xs font-semibold text-primary-soft bg-primary-subtle border border-primary/30 px-2.5 py-0.5 rounded-full">
                    <Tag className="w-3 h-3" /> {lead.segment}
                  </span>
                ) : (
                  <span className="text-xs text-fg-muted italic">Segmento não informado</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Contact Info Section */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-card bg-surface-sunken/70 border border-border/60">
          <div className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted flex items-center gap-1">
              <User className="w-3 h-3 text-primary-soft" /> Contato / Decisor
            </span>
            <p className="text-sm font-medium text-fg truncate">
              {lead.contactName || <span className="text-fg-subtle italic">Não identificado</span>}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted flex items-center gap-1">
              <Phone className="w-3 h-3 text-primary-soft" /> Telefone / E-mail
            </span>
            <p className="text-sm font-medium text-fg truncate">
              {lead.contactInfo || <span className="text-fg-subtle italic">Sem contato direto</span>}
            </p>
          </div>
        </div>

        {/* Context / Initial Notes */}
        {(lead.actionPlan || lead.notes) && (
          <div className="p-4 rounded-card bg-surface-sunken/40 border border-border/50 space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted flex items-center gap-1">
              <FileText className="w-3 h-3 text-primary-soft" /> Contexto / Anotações Iniciais
            </span>
            <p className="text-xs text-fg leading-relaxed">
              {lead.notes || lead.actionPlan}
            </p>
          </div>
        )}

        {isDiscardOpen ? (
          <div className="p-4 rounded-card bg-danger-subtle border border-danger/30 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-danger-soft flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-danger-soft" /> Motivo do Descarte:
              </span>
              <button
                onClick={() => setIsDiscardOpen(false)}
                className="text-[11px] text-fg-muted hover:text-fg"
              >
                Cancelar
              </button>
            </div>

            {/* Quick Reason Pills */}
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_DISCARD_REASONS.map((reason) => (
                <button
                  key={reason}
                  onClick={() => handleDiscardClick(reason)}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-danger-subtle hover:bg-danger-subtle text-danger-soft border border-danger/30 transition-colors text-left"
                >
                  {reason}
                </button>
              ))}
            </div>

            <div className="flex gap-2 pt-1">
              <Input
                type="text"
                value={discardReason}
                onChange={(e) => setDiscardReason(e.target.value)}
                placeholder="Ou digite uma justificativa personalizada..."
                className="flex-1"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleDiscardClick();
                  }
                }}
              />
              <button
                onClick={() => handleDiscardClick()}
                className="px-3 py-1.5 rounded-control bg-danger hover:bg-danger/90 text-primary-foreground text-xs font-semibold transition-colors shrink-0"
              >
                Confirmar
              </button>
            </div>
          </div>
        ) : null}

        {/* Action Decision Buttons */}
        {readOnly ? (
          <div className="pt-2">
            <div className="p-3.5 rounded-card bg-surface-sunken/80 border border-border text-center space-y-1">
              <span className="text-xs font-semibold text-warning-soft flex items-center justify-center gap-1.5">
                <Lock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" aria-hidden="true" />Triagem em Modo Somente Leitura
              </span>
              <p className="text-[11px] text-fg-muted">
                Aprovação e descarte de leads são restritos à equipe de <strong>Negócios</strong> e Presidência.
              </p>
            </div>
          </div>
        ) : (
          <div className="pt-2 grid grid-cols-2 gap-4">
            {/* Discard Button (esquerda) */}
            <button
              onClick={() => {
                if (!isDiscardOpen) {
                  setIsDiscardOpen(true);
                } else {
                  handleDiscardClick();
                }
              }}
              className="group relative flex items-center justify-center gap-3 py-3.5 px-5 rounded-card font-semibold text-sm bg-danger-subtle hover:bg-danger-subtle text-danger-soft border border-danger/30 hover:border-danger/40 shadow-card transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <div className="p-1.5 rounded-control bg-danger-subtle text-danger-soft group-hover:bg-danger/90 group-hover:text-primary-foreground transition-colors">
                <X className="w-4 h-4" />
              </div>
              <span>Descartar</span>
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-danger-subtle text-danger-soft border border-danger/30">
                ←
              </span>
            </button>

            {/* Approve Button (direita) */}
            <button
              onClick={handleApproveClick}
              className="group relative flex items-center justify-center gap-3 py-3.5 px-5 rounded-card font-semibold text-sm bg-success-subtle hover:bg-success-subtle text-success-soft border border-success/30 hover:border-success/40 shadow-card transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <div className="p-1.5 rounded-control bg-success-subtle text-success-soft group-hover:bg-success/90 group-hover:text-primary-foreground transition-colors">
                <Check className="w-4 h-4" />
              </div>
              <span>Manter & Aprovar</span>
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-success-subtle text-success-soft border border-success/30">
                →
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
