import React from 'react';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import type { ProjectSummaryDTO } from '@/lib/execucao/types';
import { StatusBadge } from './StatusBadge';

/** Valor previsto como veio da API; ausente vira texto neutro, sem inferir regra. */
export const ProjectSummaryCard: React.FC<{ project: ProjectSummaryDTO }> = ({ project }) => {
  const late = project.status === 'atrasado';
  return (
    <li className={`rounded-card border bg-surface-raised p-4 space-y-3 ${late ? 'border-danger/60' : 'border-border'}`}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg min-w-0 break-words">
          <Link
            href={`/projetos/${project.id}`}
            className="hover:text-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded-control"
          >
            {project.name}
          </Link>
        </h2>
        <StatusBadge status={project.status} className="shrink-0" />
      </div>
      {project.shortDescription && <p className="text-xs text-fg-muted line-clamp-3">{project.shortDescription}</p>}
      <dl className="text-xs">
        <dt className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">Valor previsto</dt>
        <dd className="text-fg mt-0.5">{project.predictedValue ?? 'Valor não informado'}</dd>
      </dl>
      {project.proposalPdf && (
        <p className="flex items-center gap-1.5 text-[11px] text-fg-muted">
          <FileText className="w-3.5 h-3.5 text-primary-soft" aria-hidden="true" />
          Proposta em PDF disponível
        </p>
      )}
    </li>
  );
};
