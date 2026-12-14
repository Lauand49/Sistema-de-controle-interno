/** Decisão pura do que fazer quando um Card é solto em outra Etapa do Kanban (R2.1, R2.6, R12.14). */

export interface DropPhase {
  id: string;
  order: number;
  isFinal: boolean;
  stageType?: string | null;
}

export type KanbanDropAction =
  /** Mesma Etapa: só reordenação, sem chamada ao servidor. */
  | 'IGNORE'
  /** Card em GANHO arrastado para trás: abre o fluxo de Reabertura (com justificativa). */
  | 'REOPEN'
  /** Destino de conclusão (Ganho/Perdido): sempre abre a janela de conclusão. */
  | 'OPEN_GATE'
  /** Para frente: consulta o servidor com `dryRun` antes de mover. */
  | 'DRY_RUN'
  /** Para trás (fora de GANHO): move direto, sem exigir campos novos. */
  | 'MOVE_DIRECT';

export function decideKanbanDrop(source: DropPhase, target: DropPhase): KanbanDropAction {
  if (source.id === target.id) return 'IGNORE';
  const backward = target.order < source.order;
  if (source.stageType === 'GANHO' && backward) return 'REOPEN';
  if (target.isFinal) return 'OPEN_GATE';
  return backward ? 'MOVE_DIRECT' : 'DRY_RUN';
}
