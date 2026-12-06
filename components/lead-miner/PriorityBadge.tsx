import React from 'react';
import { PRIORITY_LABEL, type PriorityCode } from '@/lib/leads/config';

/** Cores por prioridade, alinhadas ao mapa (Alta verde, Média âmbar, Baixa cinza, sem análise roxo). */
const STYLES: Record<PriorityCode | 'SEM', { className: string; dot: string }> = {
  ALTA: { className: 'bg-success-subtle text-success-soft border-success/40', dot: 'bg-success' },
  MEDIA: { className: 'bg-warning-subtle text-warning-soft border-warning/40', dot: 'bg-warning' },
  BAIXA: { className: 'bg-surface-hover/15 text-fg border-border-strong', dot: 'bg-surface-hover' },
  SEM: { className: 'bg-primary-subtle text-primary-soft border-primary/40', dot: 'bg-primary' },
};

export const NO_PRIORITY_LABEL = 'Sem análise';

/** Selo de Prioridade: sempre texto junto da cor (Req. 19.7). */
export const PriorityBadge: React.FC<{ prioridade: PriorityCode | null | undefined; className?: string }> = ({
  prioridade,
  className = '',
}) => {
  const key = prioridade ?? 'SEM';
  const style = STYLES[key];
  const label = prioridade ? PRIORITY_LABEL[prioridade] : NO_PRIORITY_LABEL;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold ${style.className} ${className}`}
    >
      <span className={`h-2 w-2 rounded-full ${style.dot}`} aria-hidden="true" />
      {label}
    </span>
  );
};

export default PriorityBadge;
