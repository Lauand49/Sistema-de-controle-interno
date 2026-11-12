'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { ChevronLeft, ChevronRight, Plus, Settings2, ShieldAlert } from 'lucide-react';
import { Phase, Card } from '@/types';
import { KanbanCard } from './KanbanCard';
import { pluralize } from '@/lib/ui/format';

interface KanbanColumnProps {
  phase: Phase;
  onCardClick: (card: Card) => void;
  onAddCardClick: (phaseId: string) => void;
  onAddFieldClick: (phaseId: string) => void;
  highlightCardId?: string | null;
  isFitMode?: boolean;
  readOnly?: boolean;
}

/**
 * Etapa do funil: painel de largura fixa (as etapas ficam lado a lado) com os cards em UMA FAIXA HORIZONTAL
 * própria, que rola para o lado quando os cards passam do espaço. Setas e degradês indicam que há mais cards;
 * a faixa é focável (setas do teclado rolam) e continua propagando a rolagem horizontal para o quadro.
 */
export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  phase,
  onCardClick,
  onAddCardClick,
  onAddFieldClick,
  highlightCardId,
  isFitMode = false,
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
      className={`flex flex-col ${
        isFitMode ? 'flex-1 basis-0 min-w-[min(26rem,88vw)]' : 'w-[min(26rem,88vw)] shrink-0'
      } self-start rounded-card bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm transition-all ${
        isOver && !readOnly ? 'ring-2 ring-purple-500 bg-purple-950/20 border-purple-500/50 shadow-lg shadow-purple-900/20' : ''
      }`}
    >
      {/* Cabeçalho da etapa */}
      <div className="px-3.5 h-14 border-b border-slate-800/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-3 h-3 rounded-full shrink-0 shadow-sm" style={{ backgroundColor: phase.color || '#7c3aed' }} aria-hidden="true" />
          <h3 className="font-bold text-sm text-slate-100 truncate" title={phase.name}>
            {phase.name}
          </h3>
          <span
            className="text-xs font-bold text-purple-300 bg-purple-950/80 border border-purple-800/60 px-2 py-0.5 rounded-full shrink-0"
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
              className="w-10 h-10 inline-flex items-center justify-center text-slate-400 hover:text-purple-300 rounded-lg hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Settings2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              onClick={() => onAddCardClick(phase.id)}
              title="Adicionar novo card nesta fase"
              aria-label={`Adicionar card na fase ${phase.name}`}
              className="w-10 h-10 inline-flex items-center justify-center text-slate-400 hover:text-purple-300 rounded-lg hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Campos da fase (altura fixa: todas as etapas alinham) */}
      <div className="px-3.5 h-9 bg-slate-950/60 border-b border-slate-800/40 flex items-center justify-between gap-2 text-[11px] text-slate-400 whitespace-nowrap">
        <span className="truncate">{pluralize(phase.fields.length, 'campo configurado', 'campos configurados')}</span>
        {requiredCount > 0 && (
          <span
            className="flex items-center gap-1 font-bold text-amber-300 bg-amber-950/40 px-2 py-0.5 rounded border border-amber-800/40 shrink-0"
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
          className="flex gap-3 overflow-x-auto overflow-y-hidden snap-x snap-proximity scroll-smooth px-3 pt-3 pb-4 min-h-[13rem] items-stretch focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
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
            <div className="flex-1 min-w-[12rem] border-2 border-dashed border-slate-800/80 rounded-xl flex flex-col items-center justify-center text-xs text-slate-400 p-4 text-center">
              <span>Nenhum projeto nesta fase</span>
              {!readOnly && <span className="text-[11px] text-purple-300 mt-1 font-medium">Arraste um card para cá</span>}
            </div>
          )}
        </div>

        {/* Indicadores de que há mais cards: degradê + seta (rolam a faixa) */}
        {edge.left && (
          <>
            <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-slate-900 to-transparent" aria-hidden="true" />
            <button
              type="button"
              onClick={() => scrollRow(-1)}
              aria-label={`Ver cards anteriores da etapa ${phase.name}`}
              className="absolute left-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded-full bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          </>
        )}
        {edge.right && (
          <>
            <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-slate-900 to-transparent" aria-hidden="true" />
            <button
              type="button"
              onClick={() => scrollRow(1)}
              aria-label={`Ver mais cards da etapa ${phase.name}`}
              className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded-full bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {edge.right && (
        <p className="px-3.5 pb-2 -mt-1 text-[11px] text-purple-300 font-medium" aria-hidden="true">
          Há mais cards: role para o lado →
        </p>
      )}

      {!readOnly && (
        <div className="p-2.5 border-t border-slate-800/80">
          <button
            onClick={() => onAddCardClick(phase.id)}
            className="w-full min-h-10 py-2 px-3 text-xs font-semibold text-slate-300 hover:text-white hover:bg-purple-950/40 hover:border-purple-600/50 rounded-xl border border-dashed border-slate-800 flex items-center justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <Plus className="w-3.5 h-3.5 text-purple-400" aria-hidden="true" /> Adicionar card
          </button>
        </div>
      )}
    </section>
  );
};
