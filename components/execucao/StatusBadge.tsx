import React from 'react';
import { AlertTriangle, CheckCircle2, CircleSlash, Hourglass, PlayCircle, type LucideIcon } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Display';
import type { StatusGeral } from '@/lib/execucao/types';

/** Rótulo, ícone e tom de cada Status_Geral. O significado nunca depende só da cor (R8.8). */
export const STATUS_GERAL_META: Record<StatusGeral, { label: string; icon: LucideIcon; tone: BadgeTone }> = {
  aguardando_alocacao: { label: 'Aguardando alocação', icon: Hourglass, tone: 'neutral' },
  em_andamento: { label: 'Em andamento', icon: PlayCircle, tone: 'info' },
  atrasado: { label: 'Atrasado', icon: AlertTriangle, tone: 'danger' },
  concluido: { label: 'Concluído', icon: CheckCircle2, tone: 'success' },
  cancelado: { label: 'Cancelado', icon: CircleSlash, tone: 'neutral' },
};

export const STATUS_GERAL_ORDER: StatusGeral[] = ['atrasado', 'em_andamento', 'aguardando_alocacao', 'concluido', 'cancelado'];

export const StatusBadge: React.FC<{ status: StatusGeral; className?: string }> = ({ status, className }) => {
  const meta = STATUS_GERAL_META[status];
  if (!meta) return null;
  const late = status === 'atrasado';
  return (
    <Badge
      tone={meta.tone}
      icon={meta.icon}
      className={late ? `text-xs ring-2 ring-danger/50 ${className ?? ''}` : className}
    >
      {meta.label}
    </Badge>
  );
};
