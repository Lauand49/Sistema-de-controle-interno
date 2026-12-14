'use client';

import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Card as CardType } from '@/types';
import { pluralize } from '@/lib/ui/format';
import { DollarSign, Building2, User, Sparkles, Ban } from 'lucide-react';

interface KanbanCardProps {
  card: CardType;
  onClick: (card: CardType) => void;
  isDragOverlay?: boolean;
  isHighlighted?: boolean;
  readOnly?: boolean;
}

export const KanbanCard: React.FC<KanbanCardProps> = ({
  card,
  onClick,
  isDragOverlay = false,
  isHighlighted = false,
  readOnly = false,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: card.id,
    data: { card },
    disabled: readOnly,
  });

  // "Abrir no Funil": traz o card destacado para a área visível (etapas empilhadas + faixa horizontal da etapa).
  const nodeRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (isHighlighted && !isDragOverlay) nodeRef.current?.scrollIntoView?.({ block: 'center', inline: 'center' });
  }, [isHighlighted, isDragOverlay]);
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
  };

  const currencyVal = card.values?.find(
    (v) => v.field?.type === 'CURRENCY' && v.value
  );
  const companyVal = card.values?.find(
    (v) => v.field?.name === 'company_name' && v.value
  );

  const isFromLeadSheet =
    card.activities?.some(
      (a) =>
        a.description?.toLowerCase().includes('planilha') ||
        a.metadata?.includes('LEAD_SHEET')
    ) || card.description?.includes('Lead importado');

  const pointerStartRef = React.useRef({ x: 0, y: 0 });

  const handlePointerDown = (e: React.PointerEvent) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleClick = (e: React.MouseEvent) => {
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    // If pointer moved more than 5px, it was a drag, not a click!
    if (dx > 5 || dy > 5) {
      e.stopPropagation();
      return;
    }
    onClick(card);
  };

  return (
    <div
      ref={(node) => {
        nodeRef.current = node;
        setNodeRef(node);
      }}
      style={style}
      {...attributes}
      {...(readOnly ? {} : listeners)}
      onPointerDown={(e) => {
        handlePointerDown(e);
        if (!readOnly) {
          listeners?.onPointerDown?.(e);
        }
      }}
      onClick={handleClick}
      className={`group relative w-60 sm:w-64 shrink-0 snap-start bg-surface-raised/90 border rounded-control p-4 shadow-card transition-all cursor-pointer ${
        isHighlighted
          ? 'ring-2 ring-focus border-primary/40 shadow-card bg-surface-raised animate-pulse'
          : 'border-border/80 hover:border-primary/40 hover:shadow-card'
      } ${
        isDragOverlay ? 'shadow-overlay ring-2 ring-focus scale-105 z-50 bg-surface-raised border-primary/40' : ''
      }`}
    >
      {/* Lead Sheet Origin Badge */}
      {isFromLeadSheet && (
        <div className="mb-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-primary-subtle text-primary-soft border border-primary/30 shadow-sm">
            <Sparkles className="w-3 h-3 text-primary-soft" /> Lead Triado na Planilha
          </span>
        </div>
      )}

      {/* Fechamento comercial cancelado (Card segue em Ganho, fora do ganho vigente) */}
      {card.cancelledAt && (
        <div className="mb-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-danger-subtle text-danger-soft border border-danger/30">
            <Ban className="w-3 h-3" aria-hidden="true" /> Cancelado
          </span>
        </div>
      )}

      {/* Title */}
      <h4 className="text-sm font-semibold text-fg group-hover:text-primary-soft transition-colors line-clamp-2 leading-snug">
        {card.title}
      </h4>

      {/* Description / Company Name */}
      {companyVal ? (
        <p className="text-xs font-semibold text-primary-soft mt-1.5 flex items-center gap-1.5">
          <Building2 className="w-3.5 h-3.5 text-primary-soft shrink-0" />
          <span className="truncate">{companyVal.value}</span>
        </p>
      ) : card.description ? (
        <p className="text-xs text-fg-muted mt-1.5 line-clamp-2">
          {card.description}
        </p>
      ) : null}

      {/* Value Badge if available */}
      {currencyVal && (
        <div className="mt-3 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary-subtle text-primary-soft border border-primary/30 shadow-sm">
          <DollarSign className="w-3 h-3 text-primary-soft" />
          R$ {Number(currencyVal.value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
        </div>
      )}

      {/* Footer info: Assignee + Field Count */}
      <div className="mt-3.5 pt-2.5 border-t border-border/80 flex items-center justify-between text-xs text-fg-muted">
        <div className="flex items-center gap-1.5">
          {card.assignee ? (
            <div className="flex items-center gap-1.5 text-fg">
              {card.assignee.avatar ? (
                <img
                  src={card.assignee.avatar}
                  alt={card.assignee.name}
                  className="w-5 h-5 rounded-full object-cover ring-1 ring-focus"
                />
              ) : (
                <div className="w-5 h-5 rounded-full bg-primary-subtle border border-primary/30 flex items-center justify-center text-[11px] font-semibold text-primary-soft">
                  {card.assignee.name.charAt(0)}
                </div>
              )}
              <span className="font-medium text-[11px] truncate max-w-[110px]" title={card.assignee.name}>
                {card.assignee.name}
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-fg-muted italic">Sem responsável</span>
          )}
        </div>

        <span className="text-[11px] font-semibold text-primary-soft bg-primary-subtle border border-primary/30 px-2 py-0.5 rounded-md">
          {pluralize((card.values ?? []).filter((v) => v.value).length, 'campo preenchido', 'campos preenchidos')}
        </span>
      </div>
    </div>
  );
};
