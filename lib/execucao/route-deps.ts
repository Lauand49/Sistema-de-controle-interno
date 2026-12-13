import 'server-only';

/**
 * Ligação das rotas `/api/projects/**` ao serviço de execução (tarefa 7.1).
 *
 * As portas de valor e de PDF são as implementações comerciais reais (`lib/commercial/execucao-ports.ts`):
 *  - `values`: `Card.finalNegotiatedValue` (nunca o valor original da proposta; R8.11).
 *  - `proposalPdfs` e os bytes do download: a versão vigente do PDF da proposta, isto é, a maior `version` de
 *    `CardDocumentAttachment` com `purpose = 'PROPOSTA'`. O `CardAttachment` legado é dado de teste e não é lido
 *    (D-47, D-59); sem versão nova, o resumo mostra `proposalPdf: null` e o download responde 404.
 * Sem cache entre requisições; a hierarquia é lida pelo serviço a cada chamada.
 */

import { prisma } from '@/lib/prisma';
import { commercialCardValueReader, commercialProposalPdfReader, readCurrentProposalPdfFile } from '@/lib/commercial/execucao-ports';
import { createDefaultDeps, createExecucaoService, type ExecucaoService } from '@/lib/execucao/service';

export function getExecucaoService(): ExecucaoService {
  return createExecucaoService(
    createDefaultDeps({ values: commercialCardValueReader, proposalPdfs: commercialProposalPdfReader }),
  );
}

export interface ProposalPdfFile {
  fileName: string;
  sizeBytes: number;
  data: Uint8Array;
}

/**
 * Bytes do PDF ATUAL da proposta do projeto (nenhuma outra versão nem finalidade). Usa a mesma regra de versão
 * vigente da porta `ProposalPdfReader`, numa só consulta, de modo que nome e bytes saem da mesma versão.
 * O chamador já verificou o acesso ao detalhe.
 */
export async function getProposalPdfFile(projectId: string): Promise<ProposalPdfFile | null> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { cardId: true } });
  if (!project) return null;
  return readCurrentProposalPdfFile(project.cardId);
}
