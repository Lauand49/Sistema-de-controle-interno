'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { ChevronLeft, ChevronRight, Plus, Settings2, ShieldAlert } from 'lucide-react';
import { Phase, Card } from '@/types';
import { KanbanCard } from './KanbanCard';
import { pluralize } from '@/lib/ui/format';
import { Button } from '../ui/Button';

interface KanbanColumnProps {
  phase: Phase;
  onCardClick: (card: Card) => void;
  onAddCardClick: (phaseId: string) => void;
  onAddFieldClick: (phaseId: string) => void;
  highlightCardId?: string | null;
  readOnly?: boolean;
}

/**
 * Etapa do funil: seção de largura total, empilhada verticalmente com as demais etapas. Os cards ficam lado a lado
 * numa FAIXA HORIZONTAL própria (rolagem independente por etapa) que rola para o lado quando os cards passam do
 * espaço. Setas e degradês indicam que há mais cards; a faixa é focável (setas do teclado rolam) e a rolagem
 * vertical da roda do mouse continua rolando a página. A seção inteira é a área de soltura do arrastar e soltar.
 */
export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  phase,
  onCardClick,
  onAddCardClick,
  onAddFieldClick,
  highlightCardId,
  readOnly = false,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: phase.id, data: { phase }, disabled: readOnly });
  const cardIds = phase.cards.map((c) => c.id);
  const requiredCount = phase.fields.filter((f) => f.required).length;

  const rowRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const updateEdge = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    updateEdge();
    const el = rowRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateEdge);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateEdge, phase.cards.length]);
  const scrollRow = (dir: -1 | 1) => {
    const el = rowRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  const overflowing = edge.left || edge.right;

  return (
    <section
      ref={setNodeRef}
      aria-label={`Etapa ${phase.name}`}
      className={`flex flex-col w-full min-w-0 rounded-card bg-surface-raised border border-border transition-colors ${
        isOver && !readOnly ? 'ring-2 ring-focus bg-primary-subtle border-primary/40 shadow-card ' : ''
      }`}
    >
      {/* Cabeçalho da etapa */}
      <div className="px-3.5 h-14 border-b border-border/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: phase.color || 'rgb(var(--primary))' }} aria-hidden="true" />
          <h3 className="font-semibold text-sm text-fg truncate" title={phase.name}>
            {phase.name}
          </h3>
          <span
            className="text-xs font-semibold text-primary-soft bg-primary-subtle border border-primary/30 px-2 py-0.5 rounded-full shrink-0"
            aria-label={pluralize(phase.cards.length, 'card', 'cards')}
          >
            {phase.cards.length}
          </span>
        </div>
        {!readOnly && (
          <div className="flex items-center shrink-0">
            <button
              onClick={() => onAddFieldClick(phase.id)}
              title="Adicionar campo configurável nesta fase"
              aria-label={`Adicionar campo na fase ${phase.name}`}
              className="w-10 h-10 inline-flex items-center justify-center text-fg-muted hover:text-primary-soft rounded-lg hover:bg-surface-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Settings2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <Button
              variant="secondary"
              size="sm"
              icon={Plus}
              onClick={() => onAddCardClick(phase.id)}
              title="Adicionar novo card nesta fase"
              aria-label={`Adicionar card na fase ${phase.name}`}
            >
              <span className="hidden sm:inline">Adicionar card</span>
            </Button>
          </div>
        )}
      </div>

      {/* Campos da fase (altura fixa: todas as etapas alinham) */}
      <div className="px-3.5 h-9 bg-surface-sunken/60 border-b border-border/40 flex items-center justify-between gap-2 text-[11px] text-fg-muted whitespace-nowrap">
        <span className="truncate">{pluralize(phase.fields.length, 'campo configurado', 'campos configurados')}</span>
        {requiredCount > 0 && (
          <span
            className="flex items-center gap-1 font-semibold text-warning-soft bg-warning-subtle px-2 py-0.5 rounded border border-warning/30 shrink-0"
            title={pluralize(requiredCount, 'campo obrigatório', 'campos obrigatórios') + ' para avançar de fase'}
          >
            <ShieldAlert className="w-3 h-3" aria-hidden="true" /> {requiredCount} obrig.
          </span>
        )}
      </div>

      {/* Faixa horizontal de cards */}
      <div className="relative">
        <div
          ref={rowRef}
          onScroll={updateEdge}
          role="region"
          aria-label={`Cards da etapa ${phase.name}${overflowing ? ' (role para o lado para ver mais)' : ''}`}
          tabIndex={0}
          className="flex gap-3 overflow-x-auto overflow-y-hidden snap-x snap-proximity scroll-smooth overscroll-x-contain px-3 pt-3 pb-4 min-h-[11rem] items-stretch focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
        >
          <SortableContext items={cardIds} strategy={horizontalListSortingStrategy}>
            {phase.cards.map((card) => (
              <KanbanCard
                key={card.id}
                card={card}
                onClick={onCardClick}
                isHighlighted={card.id === highlightCardId}
                readOnly={readOnly}
              />
            ))}
          </SortableContext>
          {phase.cards.length === 0 && (
            <div className="flex-1 min-w-[12rem] border-2 border-dashed border-border/80 rounded-control flex flex-col items-center justify-center text-xs text-fg-muted p-4 text-center">
              <span>Nenhum projeto nesta fase</span>
              {!readOnly && <span className="text-[11px] text-primary-soft mt-1 font-medium">Arraste um card para cá</span>}
            </div>
          )}
        </div>

        {/* Indicadores de que há mais cards: degradê + seta (rolam a faixa) */}
        {edge.left && (
          <>
            <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-surface-raised to-transparent" aria-hidden="true" />
            <button
              type="button"
              onClick={() => scrollRow(-1)}
              aria-label={`Ver cards anteriores da etapa ${phase.name}`}
              className="absolute left-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded-full bg-surface-raised border border-border-strong text-fg hover:bg-surface-hover shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          </>
        )}
        {edge.right && (
          <>
            <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-surface-raised to-transparent" aria-hidden="true" />
            <button
              type="button"
              onClick={() => scrollRow(1)}
              aria-label={`Ver mais cards da etapa ${phase.name}`}
              className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded-full bg-surface-raised border border-border-strong text-fg hover:bg-surface-hover shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {edge.right && (
        <p className="px-3.5 pb-2 -mt-1 text-[11px] text-primary-soft font-medium" aria-hidden="true">
          Há mais cards: role para o lado →
        </p>
      )}

    </section>
  );
};
