/**
 * DTOs do módulo de execução (isomórficos: sem Prisma, sem Node).
 * Requisitos 8.2, 8.3, 8.5, 8.6, 8.11.
 *
 * Nenhum DTO devolve e-mail nem dado de terceiros além de `{ id, name }`.
 * O Resumo_do_Projeto nunca contém campos do Detalhe_Operacional nem o Valor_Original_da_Proposta.
 */

export type { StatusGeral } from '@/lib/execucao/status';
import type { StatusGeral } from '@/lib/execucao/status';

export type StageStatusDTO = 'PENDENTE' | 'LIBERADA' | 'INICIADA' | 'CONCLUIDA';

export interface PersonBriefDTO {
  id: string;
  name: string;
}

/** Resumo_do_Projeto: visível a todo Membro_Ativo (R8.1, R8.2). */
export interface ProjectSummaryDTO {
  id: string;
  /** Título do Card de origem. */
  name: string;
  shortDescription: string;
  /** Valor_Final_Negociado vigente, já formatado (nunca o valor original da proposta, R8.11). */
  predictedValue: string | null;
  /** Versão atual do PDF da proposta. */
  proposalPdf: { href: string } | null;
  status: StatusGeral;
}

/** Pessoa que responde pela unidade; o cargo oficial permanece visível (Decisão 5). */
export interface AuthorityPersonDTO {
  id: string;
  name: string;
  /** Cargo oficial da pessoa (ex.: "Assessor", "Vice-presidente"); null se desconhecido. */
  officialTitle: string | null;
  /** Rótulo de exercício desta pessoa; null para o gerente oficial. */
  actingLabel: string | null;
}

export interface StageAuthorityDTO {
  status: 'MANAGED' | 'COVERED' | 'DELEGATED' | 'UNMANAGED';
  label: string;
  /**
   * "Gerente em exercício por cobertura hierárquica" (COVERED), "... por delegação" (DELEGATED);
   * null em MANAGED e UNMANAGED.
   */
  actingLabel: string | null;
  /** Quem exerce a gerência agora, com o cargo oficial; vazio em UNMANAGED. */
  people: AuthorityPersonDTO[];
}

export interface ProjectStageDTO {
  id: string;
  unit: { code: string; name: string };
  order: number;
  status: StageStatusDTO;
  plannedSize: number;
  actualSize: number | null;
  /** Chaves 'AAAA-MM-DD'. */
  dueDate: { original: string; current: string; effective: string; isLate: boolean };
  deliverable: string | null;
  /** null após conclusão ou cancelamento do Projeto. */
  team: PersonBriefDTO[] | null;
  /** Quem responde pelas ações de gerente da unidade desta etapa agora. */
  authority: StageAuthorityDTO;
}

export interface ClientPendencyDTO {
  id: string;
  stageId: string;
  reason: string;
  startedAt: string;
  startedBy: PersonBriefDTO;
  endedAt: string | null;
  endedBy: PersonBriefDTO | null;
}

export interface ProjectEventDTO {
  id: string;
  type: string;
  description: string;
  createdAt: string;
  /** Nome gravado no momento do evento; sem e-mail. */
  actorName: string;
  /** Em que condição a pessoa agiu (R4.15). */
  capacity: 'OFFICIAL' | 'COVERAGE' | 'DELEGATION' | 'COMMERCIAL_EDITOR' | null;
}

/** Detalhe_Operacional: só para quem passa no requisito 8.3. */
export interface ProjectDetailDTO extends ProjectSummaryDTO {
  stages: ProjectStageDTO[];
  generalDueDate: { original: string; current: string; effective: string; isLate: boolean };
  /** Papel_Diretoria_de_Projetos (sem pessoa específica). */
  responsibleRole: { code: string; name: string } | null;
  pendencies: ClientPendencyDTO[];
  /** Ordem cronológica. */
  events: ProjectEventDTO[];
}

/** Campos exclusivos do detalhe (útil para guardas e testes de visibilidade). */
export const PROJECT_DETAIL_ONLY_KEYS = [
  'stages',
  'generalDueDate',
  'responsibleRole',
  'pendencies',
  'events',
] as const;

export interface ProjectViews {
  summary: ProjectSummaryDTO;
  /** null quando `canDetail` é falso. */
  detail: ProjectDetailDTO | null;
}
