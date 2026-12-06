import React from 'react';
import { Bot, ListChecks } from 'lucide-react';
import type { EvaluationDto } from '@/lib/leads/evaluation';
import { evaluationSourceLabel } from '@/lib/leads/evaluation';

/** Selo de origem: "Avaliado por IA" ou "Avaliação por regras (sem IA)". */
export const EvaluationBadge: React.FC<{ fonte: EvaluationDto['fonte'] }> = ({ fonte }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
      fonte === 'IA'
        ? 'border-primary/30 bg-primary-subtle text-primary-soft'
        : 'border-border-strong bg-surface-hover/60 text-fg'
    }`}
  >
    {fonte === 'IA' ? <Bot className="h-3 w-3" aria-hidden="true" /> : <ListChecks className="h-3 w-3" aria-hidden="true" />}
    {evaluationSourceLabel(fonte)}
  </span>
);

/** Resumo + sugestão de ação (ou aviso de que ainda não foi avaliado). */
export const EvaluationView: React.FC<{ avaliacao: EvaluationDto | null; className?: string }> = ({
  avaliacao,
  className = '',
}) => {
  if (!avaliacao) return <span className="text-xs text-fg-muted">Ainda não avaliado</span>;
  return (
    <div className={`space-y-1 ${className}`}>
      <p className="text-xs text-fg">{avaliacao.resumo}</p>
      <p className="text-xs text-fg-muted">
        <span className="font-semibold text-fg">Sugestão: </span>
        {avaliacao.sugestao}
      </p>
      <EvaluationBadge fonte={avaliacao.fonte} />
    </div>
  );
};

export default EvaluationView;
