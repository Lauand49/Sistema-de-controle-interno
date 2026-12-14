/** Resposta de `GET /api/home` (isomórfico: só tipos). Nenhum valor de campo de Card. */
import type { PeriodDTO } from '@/lib/dashboards/types';

export interface HomeCommercialDTO {
  /** Situação atual: Cards na Etapa RP da unidade de vendas. */
  proposalsOpen: number;
  /** No período: primeira conclusão da RP (sem saída para PERDIDO). */
  proposalsConcluded: number;
  /** No período: Ganho_Comercial (Primeiro_Fechamento de Ganho_Vigente). Não é faturamento. */
  won: number;
  /** No período: em PERDIDO com a perda mais recente no período. */
  lost: number;
}

export interface HomeMeetingDTO {
  cardId: string;
  cardTitle: string;
  type: 'RD' | 'RP';
  scheduledAt: string;
  href: string;
}

export interface HomeProposalDTO {
  cardId: string;
  cardTitle: string;
  phaseName: string;
  href: string;
}

export interface HomeOverdueTaskDTO {
  id: string;
  title: string;
  /** 'AAAA-MM-DD' (Dia_Prazo). */
  dueDate: string;
  href: string;
}

export type ProjectAttentionReason = 'ETAPA_ATRASADA' | 'PENDENCIA_CLIENTE';

export interface HomeProjectDTO {
  projectId: string;
  name: string;
  reason: ProjectAttentionReason;
  href: string;
}

export interface HomeDTO {
  period: PeriodDTO;
  /** Situação atual: Cards_Ativos das unidades que a pessoa vê (`canViewUnit`). */
  activeCards: number;
  /** `null` sem `canViewUnitDashboard` da unidade de vendas. */
  commercial: HomeCommercialDTO | null;
  /** Situação atual: leads PENDING; `null` sem `canUseNegociosTools`. */
  pendingLeads: number | null;
  /** Situação atual: solicitações PENDING visíveis (mesma regra de `/api/requests`). */
  pendingRequests: number;
  upcomingMeetings: HomeMeetingDTO[];
  pendingProposals: HomeProposalDTO[];
  overdueTasks: HomeOverdueTaskDTO[];
  /** `null` quando a pessoa não vê o detalhe de nenhum projeto ou a hierarquia não carregou. */
  projectsNeedingAttention: HomeProjectDTO[] | null;
  /** A hierarquia dos projetos não carregou: a seção mostra erro, o resto da Home segue válido. */
  projectsUnavailable: boolean;
}

export const HOME_LIST_LIMIT = 5;

export const homeLinks = {
  card: (id: string) => `/pipe?openCard=${encodeURIComponent(id)}`,
  tasks: () => '/tasks',
  project: (id: string) => `/projetos/${encodeURIComponent(id)}`,
};
