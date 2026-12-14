/**
 * Portas de integração com a Spec do fluxo comercial (tarefa 6.1; R1.1, R1.4, R6.4, R8.10).
 *
 * Isomórficas: só tipos, sem Prisma e sem Node. As tabelas `CardProjectPlan`/`CardProjectPlanUnit`,
 * a coluna `Card.finalNegotiatedValue` e `CardDocumentAttachment` pertencem à Spec do fluxo; as
 * implementações reais ficam em `lib/commercial/execucao-ports.ts`, e o repositório depende apenas
 * destas interfaces. `ProposalPdfReader` lê só `CardDocumentAttachment` (o `CardAttachment` legado é ignorado).
 *
 * Os dados do plano usam `unitCode` (código da Unidade). Quem implementa a porta resolve o código;
 * o repositório converte para `unitId` ao montar `ProjectPlanInput`.
 */

/** Uma unidade do plano confirmado, já na ordem de execução. */
export interface ConfirmedPlanUnit {
  unitCode: string;
  plannedSize: number;
  dueDate: Date;
  deliverable?: string | null;
}

/** Plano_do_Projeto confirmado no Card (R1.1). */
export interface ConfirmedCardPlan {
  cardId: string;
  generalDueDate: Date;
  /** Na ordem de execução. */
  units: readonly ConfirmedPlanUnit[];
}

/** Lê o plano confirmado do Card. Devolve `null` quando não há plano confirmado. */
export interface PlanReader {
  readConfirmedPlan(cardId: string): Promise<ConfirmedCardPlan | null>;
}

/**
 * Lê o Valor_Final_Negociado vigente do Card (R6.4, R8.11). Texto decimal com ponto e duas casas
 * (ex.: "1500.00"), sem float; `null` quando o Card não tem valor confirmado.
 */
export interface CardValueReader {
  readFinalNegotiatedValue(cardId: string): Promise<string | null>;
}

/** Versão atual do PDF da proposta (R8.10). */
export interface ProposalPdfRef {
  href: string;
  fileName: string;
}

export interface ProposalPdfReader {
  readCurrentProposalPdf(cardId: string): Promise<ProposalPdfRef | null>;
}

export interface ExecucaoPorts {
  plans: PlanReader;
  values: CardValueReader;
  proposalPdfs: ProposalPdfReader;
}
