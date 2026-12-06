/**
 * Estado do Projeto e Status_Geral (puro: sem Prisma, sem server-only).
 * Requisitos 1.9, 6.4, 6.5, 8.9.
 */

export type ProjectStatus = 'AGUARDANDO_ALOCACAO' | 'EM_ANDAMENTO' | 'CONCLUIDO' | 'CANCELADO';

export type StatusGeral =
  | 'aguardando_alocacao'
  | 'em_andamento'
  | 'atrasado'
  | 'concluido'
  | 'cancelado';

/**
 * Transições permitidas a partir de cada estado. Únicas arestas:
 * AGUARDANDO_ALOCACAO → EM_ANDAMENTO → CONCLUIDO e
 * {AGUARDANDO_ALOCACAO, EM_ANDAMENTO} → CANCELADO.
 */
const TRANSITIONS: Readonly<Record<ProjectStatus, readonly ProjectStatus[]>> = {
  AGUARDANDO_ALOCACAO: ['EM_ANDAMENTO', 'CANCELADO'],
  EM_ANDAMENTO: ['CONCLUIDO', 'CANCELADO'],
  CONCLUIDO: [],
  CANCELADO: [],
};

export function allowedTransitions(from: ProjectStatus): ProjectStatus[] {
  return [...TRANSITIONS[from]];
}

/**
 * Precedência: cancelado, concluído, atrasado, aguardando alocação, em andamento.
 * `isLateOverall` = prazo geral OU prazo da Etapa_Ativa atrasado (R8.9).
 */
export function computeStatusGeral(input: {
  status: ProjectStatus;
  isLateOverall: boolean;
}): StatusGeral {
  if (input.status === 'CANCELADO') return 'cancelado';
  if (input.status === 'CONCLUIDO') return 'concluido';
  if (input.isLateOverall) return 'atrasado';
  return input.status === 'AGUARDANDO_ALOCACAO' ? 'aguardando_alocacao' : 'em_andamento';
}
