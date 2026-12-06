import React from 'react';
import { AlertTriangle, CheckCircle2, CircleDot, Hourglass, PlayCircle, ShieldCheck, UserCog, type LucideIcon } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Display';
import { formatDayKey } from '@/lib/dashboards/format';
import type { ProjectStageDTO, StageAuthorityDTO, StageStatusDTO } from '@/lib/execucao/types';

export const STAGE_STATUS_META: Record<StageStatusDTO, { label: string; icon: LucideIcon; tone: BadgeTone }> = {
  PENDENTE: { label: 'Pendente', icon: Hourglass, tone: 'neutral' },
  LIBERADA: { label: 'Liberada', icon: CircleDot, tone: 'primary' },
  INICIADA: { label: 'Iniciada', icon: PlayCircle, tone: 'info' },
  CONCLUIDA: { label: 'Concluída', icon: CheckCircle2, tone: 'success' },
};

const AUTHORITY_TONE: Record<StageAuthorityDTO['status'], BadgeTone> = {
  MANAGED: 'neutral',
  COVERED: 'warning',
  DELEGATED: 'warning',
  UNMANAGED: 'danger',
};

/** Aviso exibido quando a unidade está sem gerente. Sinal de interface: nada é persistido (P-14). */
export const unmanagedWarning = (unitName: string) => `Designe um(a) gerente para ${unitName} para continuar`;

/**
 * Selo de autoridade da etapa. Cargo oficial e rótulo de exercício são mostrados separados,
 * lado a lado, para cada pessoa que responde pela unidade (D-44).
 */
export const AuthoritySeal: React.FC<{ authority: StageAuthorityDTO; unitName: string; showWarning: boolean }> = ({
  authority,
  unitName,
  showWarning,
}) => {
  const unmanaged = authority.status === 'UNMANAGED';
  return (
    <div className="space-y-1.5">
      <Badge tone={AUTHORITY_TONE[authority.status]} icon={unmanaged ? AlertTriangle : ShieldCheck}>
        {authority.label}
      </Badge>
      {authority.people.length > 0 && (
        <ul className="space-y-1" aria-label={`Quem responde por ${unitName}`}>
          {authority.people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <UserCog className="w-3.5 h-3.5 text-fg-muted" aria-hidden="true" />
              <span className="font-medium text-fg">{p.name}</span>
              {p.officialTitle && (
                <span className="text-fg-muted">
                  Cargo oficial: <span className="text-fg">{p.officialTitle}</span>
                </span>
              )}
              {p.actingLabel && (
                <span className="text-fg-muted">
                  Exercício: <span className="text-fg">{p.actingLabel}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {unmanaged && showWarning && (
        <p role="status" className="flex items-start gap-1.5 text-xs text-danger-soft">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          {unmanagedWarning(unitName)}
        </p>
      )}
    </div>
  );
};

const DeadlineLine: React.FC<{ d: ProjectStageDTO['dueDate'] }> = ({ d }) => (
  <dl className="grid grid-cols-3 gap-2 text-xs">
    <div>
      <dt className="text-[11px] text-fg-muted">Original</dt>
      <dd className="text-fg">{formatDayKey(d.original)}</dd>
    </div>
    <div>
      <dt className="text-[11px] text-fg-muted">Vigente</dt>
      <dd className="text-fg">{formatDayKey(d.current)}</dd>
    </div>
    <div>
      <dt className="text-[11px] text-fg-muted">Efetivo</dt>
      <dd className={d.isLate ? 'text-danger-soft font-semibold' : 'text-fg'}>
        {formatDayKey(d.effective)}
        {d.isLate && ' (atrasado)'}
      </dd>
    </div>
  </dl>
);

export const StageTimeline: React.FC<{ stages: ProjectStageDTO[]; projectClosed: boolean }> = ({ stages, projectClosed }) => {
  const ordered = [...stages].sort((a, b) => a.order - b.order);
  return (
    <ol className="space-y-3" aria-label="Etapas do projeto">
      {ordered.map((s) => {
        const meta = STAGE_STATUS_META[s.status];
        return (
          <li
            key={s.id}
            className={`rounded-card border bg-surface-raised p-4 space-y-3 ${s.dueDate.isLate && s.status !== 'CONCLUIDA' ? 'border-danger/60' : 'border-border'}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-fg">
                Etapa {s.order} · {s.unit.name}
              </h3>
              <Badge tone={meta.tone} icon={meta.icon}>
                {meta.label}
              </Badge>
            </div>
            <p className="text-xs text-fg-muted">
              Tamanho planejado: {s.plannedSize}
              {s.actualSize !== null && ` · Tamanho realizado: ${s.actualSize}`}
            </p>
            <DeadlineLine d={s.dueDate} />
            {s.deliverable && (
              <p className="text-xs text-fg-muted">
                Entrega: <span className="text-fg break-words">{s.deliverable}</span>
              </p>
            )}
            <AuthoritySeal
              authority={s.authority}
              unitName={s.unit.name}
              showWarning={!projectClosed && s.status !== 'CONCLUIDA'}
            />
          </li>
        );
      })}
    </ol>
  );
};
