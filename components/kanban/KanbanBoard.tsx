'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  DndContext,
  DragOverlay,
  closestCorners,
  pointerWithin,
  rectIntersection,
  CollisionDetection,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragStartEvent,
  DragEndEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { Pipe, Phase, Card, User, Field } from '@/types';
import { KanbanColumn } from './KanbanColumn';
import { KanbanCard } from './KanbanCard';
import { CardDetailModal } from '../modals/CardDetailModal';
import { CreateCardModal } from '../modals/CreateCardModal';
import { CreateFieldModal } from '../modals/CreateFieldModal';
import { PhaseTransitionModal } from '../modals/PhaseTransitionModal';
import { ClosedDealContractModal } from '../modals/ClosedDealContractModal';
import { ReversalModals } from '../commercial/ReversalModals';
import { decideKanbanDrop } from '@/lib/commercial/kanban-move';
import { canClassifyStages } from '@/lib/stage-type';
import { toast } from 'sonner';

interface KanbanBoardProps {
  pipe: Pipe;
  users: User[];
  onRefresh: () => void;
  highlightCardId?: string | null;
  readOnly?: boolean;
}

// Composite collision detection strategy:
// 1. pointerWithin: accurately targets column or card directly under mouse cursor
// 2. rectIntersection: fallback when cursor is near edges
// 3. closestCorners: standard fallback
const collisionDetectionStrategy: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) {
    return pointerCollisions;
  }
  const rectCollisions = rectIntersection(args);
  if (rectCollisions.length > 0) {
    return rectCollisions;
  }
  return closestCorners(args);
};

/** Fase de ganho (Fechado/Ganho), que dispara a solicitação de contrato. */
const isWonPhase = (p: Phase) => {
  const n = p.name.toLowerCase();
  return n.includes('fechado') || n.includes('ganho');
};

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  pipe,
  users,
  onRefresh,
  highlightCardId,
  readOnly = false,
}) => {
  const [phases, setPhases] = useState<Phase[]>(pipe.phases);
  const [activeCard, setActiveCard] = useState<Card | null>(null);

  // Modals state
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [createCardPhaseId, setCreateCardPhaseId] = useState<string | null>(null);
  const [createFieldPhaseId, setCreateFieldPhaseId] = useState<string | null>(null);

  // Phase Gate Transition Modal state
  const [transitionGate, setTransitionGate] = useState<{
    card: Card;
    sourcePhase: Phase;
    targetPhase: Phase;
  } | null>(null);

  const [closedDealCard, setClosedDealCard] = useState<Card | null>(null);

  // Card em GANHO arrastado para trás: Reabertura com justificativa (R12.14). `targetPhase` é a Etapa onde foi solto.
  const [reopenDrop, setReopenDrop] = useState<{ card: Card; sourcePhase: Phase; targetPhase: Phase } | null>(null);

  // Track if highlightCardId has already opened the modal once
  const hasOpenedHighlightRef = useRef(false);

  // Update phases state when pipe prop changes
  useEffect(() => {
    setPhases(pipe.phases);
  }, [pipe]);

  // Auto open modal when highlightCardId is passed (only once per mount/highlight)
  useEffect(() => {
    if (highlightCardId && phases.length > 0 && !hasOpenedHighlightRef.current) {
      for (const phase of phases) {
        const found = phase.cards.find((c) => c.id === highlightCardId);
        if (found) {
          hasOpenedHighlightRef.current = true;
          setSelectedCard(found);
          break;
        }
      }
    }
  }, [highlightCardId, phases]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5, // 5px movement required before drag starts to avoid accidental drags when clicking cards
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    if (readOnly) {
      toast.info('Modo somente leitura: alterações desabilitadas neste setor.');
      return;
    }
    const { active } = event;
    const card = active.data.current?.card as Card;
    if (card) {
      setActiveCard(card);
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveCard(null);

    if (!over) return;

    const activeCardId = active.id as string;
    const overId = over.id as string;

    // Find source phase & card
    let sourcePhase: Phase | undefined;
    let draggedCard: Card | undefined;

    for (const p of phases) {
      const found = p.cards.find((c) => c.id === activeCardId);
      if (found) {
        sourcePhase = p;
        draggedCard = found;
        break;
      }
    }

    if (!sourcePhase || !draggedCard) return;

    // Determine target phase accurately from collision target
    let targetPhase: Phase | undefined = over.data?.current?.phase;

    // Direct match with phase id
    if (!targetPhase) {
      targetPhase = phases.find((p) => p.id === overId);
    }

    // Dropped onto a card that has phaseId in data
    const overCardPhaseId = over.data?.current?.card?.phaseId;
    if (!targetPhase && overCardPhaseId) {
      targetPhase = phases.find((p) => p.id === overCardPhaseId);
    }

    // Over might be a card id inside a phase
    if (!targetPhase) {
      for (const p of phases) {
        if (p.cards.some((c) => c.id === overId)) {
          targetPhase = p;
          break;
        }
      }
    }

    if (!targetPhase) return;
    const action = decideKanbanDrop(sourcePhase, targetPhase);
    if (action === 'IGNORE') return; // No phase change

    // Card em GANHO arrastado para trás: nunca move direto; abre a Reabertura com justificativa.
    if (action === 'REOPEN') {
      setReopenDrop({ card: draggedCard, sourcePhase, targetPhase });
      return;
    }

    // Etapas de conclusão (Fechado/Ganho, Perdido): sempre abre a janela de conclusão; o card só muda depois dela.
    if (action === 'OPEN_GATE') {
      setTransitionGate({ card: draggedCard, sourcePhase, targetPhase });
      return;
    }

    // Só movimentos para frente consultam os requisitos antes (dryRun). Para trás não exige campos novos.
    if (action === 'DRY_RUN') {
      try {
        const check = await fetch(`/api/cards/${activeCardId}/move`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetPhaseId: targetPhase.id, dryRun: true }),
        });
        if (check.status === 422) {
          setTransitionGate({ card: draggedCard, sourcePhase, targetPhase });
          return;
        }
        if (!check.ok) throw new Error('Erro ao verificar os requisitos da etapa.');
        const requirements = await check.json().catch(() => ({}));
        if (requirements.ready === false) {
          setTransitionGate({ card: draggedCard, sourcePhase, targetPhase });
          return;
        }
      } catch (err: any) {
        toast.error(err.message || 'Erro ao verificar os requisitos da etapa.');
        return;
      }
    }
    // Save snapshot of previous state for rollback if server rejects 422
    const previousPhasesSnapshot = JSON.parse(JSON.stringify(phases));

    // 1. OPTIMISTIC UI UPDATE
    const updatedPhases = phases.map((p) => {
      if (p.id === sourcePhase!.id) {
        return { ...p, cards: p.cards.filter((c) => c.id !== activeCardId) };
      }
      if (p.id === targetPhase!.id) {
        return {
          ...p,
          cards: [...p.cards, { ...draggedCard!, phaseId: targetPhase!.id }],
        };
      }
      return p;
    });

    setPhases(updatedPhases);

    // 2. BACKEND API CALL WITH PHASE GATE VALIDATION
    try {
      const res = await fetch(`/api/cards/${activeCardId}/move`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetPhaseId: targetPhase.id,
        }),
      });

      if (res.status === 422) {
        // PHASE GATE REJECTION (HTTP 422)

        // Revert optimistic UI change
        setPhases(previousPhasesSnapshot);

        // Abre a janela de movimentação com o que o servidor exige.
        setTransitionGate({ card: draggedCard, sourcePhase, targetPhase });
        return;
      }

      if (!res.ok) {
        throw new Error('Erro ao mover card.');
      }

      const updatedCardFromBackend: Card = await res.json();
      toast.success(
        `Card movido para "${targetPhase.name}"!`
      );

      // Trigger automatic cross-dept contract request if moved to Fechado/Ganho in Negócios
      const isWon =
        targetPhase.name.toLowerCase().includes('fechado') ||
        targetPhase.name.toLowerCase().includes('ganho');
      const isNegocios = !pipe.department || pipe.department === 'NEGOCIOS';

      if (isWon && isNegocios) {
        setClosedDealCard(updatedCardFromBackend);
      }

      // Refresh server data
      onRefresh();
    } catch (err: any) {
      // Revert on unexpected network/server error
      setPhases(previousPhasesSnapshot);
      toast.error(err.message || 'Erro ao movimentar card.');
    }
  };

  return (
    <>
      {/* Resumo do funil */}
      <div className="px-4 md:px-6 py-2 flex items-center gap-2 border-b border-border/80 bg-surface-sunken/40 text-xs text-fg-muted">
        <span className="font-semibold text-fg">{phases.reduce((acc, p) => acc + p.cards.length, 0)} cards ativos</span>
        <span aria-hidden="true">•</span>
        <span>{phases.length} fases, da primeira à última, de cima para baixo</span>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetectionStrategy}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex flex-col gap-4 p-4 md:p-6 max-w-full w-full">
          {phases.map((phase) => (
            <KanbanColumn
              key={phase.id}
              phase={phase}
              onCardClick={(card) => {
                setSelectedCard(card);
              }}
              onAddCardClick={(phaseId) => setCreateCardPhaseId(phaseId)}
              onAddFieldClick={(phaseId) => setCreateFieldPhaseId(phaseId)}
              highlightCardId={highlightCardId}
              readOnly={readOnly}
            />
          ))}
        </div>

        <DragOverlay>
          {activeCard ? (
            <KanbanCard
              card={activeCard}
              onClick={() => {}}
              isDragOverlay
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Card Detail Modal */}
      {selectedCard && (
        <CardDetailModal
          card={selectedCard}
          phases={phases}
          users={users}
          readOnly={readOnly}
          onClose={() => {
            setSelectedCard(null);
          }}
          onCardUpdated={() => {
            onRefresh();
            setSelectedCard(null);
          }}
        />
      )}

      {/* Create Card Modal */}
      {createCardPhaseId && (
        <CreateCardModal
          phaseId={createCardPhaseId}
          phases={phases}
          users={users}
          onClose={() => setCreateCardPhaseId(null)}
          onCardCreated={() => {
            onRefresh();
            setCreateCardPhaseId(null);
          }}
        />
      )}

      {/* Create Custom Field Modal */}
      {createFieldPhaseId && (
        <CreateFieldModal
          phaseId={createFieldPhaseId}
          phases={phases}
          onClose={() => setCreateFieldPhaseId(null)}
          onFieldCreated={() => {
            onRefresh();
            setCreateFieldPhaseId(null);
          }}
        />
      )}

      {/* Phase Gate Transition Modal */}
      {transitionGate && (
        <PhaseTransitionModal
          card={transitionGate.card}
          sourcePhase={transitionGate.sourcePhase}
          targetPhase={transitionGate.targetPhase}
          onClose={() => setTransitionGate(null)}
          onSuccess={(updated) => {
            if (isWonPhase(transitionGate.targetPhase) && (!pipe.department || pipe.department === 'NEGOCIOS')) {
              setClosedDealCard(updated);
            }
            setTransitionGate(null);
            onRefresh();
          }}
        />
      )}

      {/* Reabertura de Card ganho arrastado para uma Etapa anterior */}
      {reopenDrop && (
        <ReversalModals
          mode="reopen"
          cardId={reopenDrop.card.id}
          phases={[reopenDrop.targetPhase]}
          defaultPhaseId={reopenDrop.targetPhase.id}
          stageType={reopenDrop.sourcePhase.stageType}
          unitCode={typeof pipe.department === 'string' ? pipe.department : null}
          canClassify={canClassifyStages(typeof pipe.department === 'string' ? pipe.department : null, !readOnly)}
          onClose={() => setReopenDrop(null)}
          onDone={() => {
            setReopenDrop(null);
            toast.success('Card reaberto.');
            onRefresh();
          }}
        />
      )}

      {/* Automatic Contract Trigger Modal for Closed Deals */}
      <ClosedDealContractModal
        card={closedDealCard}
        isOpen={!!closedDealCard}
        onClose={() => setClosedDealCard(null)}
        onSuccess={() => {
          setClosedDealCard(null);
          onRefresh();
        }}
      />
    </>
  );
};
