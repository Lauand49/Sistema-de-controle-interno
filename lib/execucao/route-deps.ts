import 'server-only';

/**
 * Ligação das rotas `/api/projects/**` ao serviço de execução (tarefa 7.1).
 *
 * Implementações PROVISÓRIAS das portas (ports.ts) até a Spec do fluxo comercial entregar as reais:
 *  - `values`: o Card ainda não tem `finalNegotiatedValue`; devolve `null` (valor exibido "—").
 *  - `proposalPdfs`: lê o `CardAttachment` do Card e aponta para `/api/projects/[id]/proposal`.
 * Sem cache entre requisições; a hierarquia é lida pelo serviço a cada chamada.
 */

import { prisma } from '@/lib/prisma';
import type { CardValueReader, ExecucaoPorts, ProposalPdfReader } from '@/lib/execucao/ports';
import { createDefaultDeps, createExecucaoService, type ExecucaoService } from '@/lib/execucao/service';

export const provisionalValueReader: CardValueReader = {
  async readFinalNegotiatedValue() {
    return null;
  },
};

export const provisionalProposalPdfReader: ProposalPdfReader = {
  async readCurrentProposalPdf(cardId) {
    const [attachment, project] = await Promise.all([
      prisma.cardAttachment.findUnique({ where: { cardId }, select: { fileName: true } }),
      prisma.project.findFirst({ where: { cardId }, orderBy: { createdAt: 'desc' }, select: { id: true } }),
    ]);
    if (!attachment || !project) return null;
    return { href: `/api/projects/${project.id}/proposal`, fileName: attachment.fileName };
  },
};

const ports: Pick<ExecucaoPorts, 'values' | 'proposalPdfs'> = {
  values: provisionalValueReader,
  proposalPdfs: provisionalProposalPdfReader,
};

export function getExecucaoService(): ExecucaoService {
  return createExecucaoService(createDefaultDeps(ports));
}

export interface ProposalPdfFile {
  fileName: string;
  sizeBytes: number;
  data: Uint8Array;
}

/**
 * Bytes do PDF ATUAL da proposta do projeto, só pela porta `ProposalPdfReader` (nenhuma outra versão).
 * O chamador já verificou o acesso ao detalhe.
 */
export async function getProposalPdfFile(projectId: string): Promise<ProposalPdfFile | null> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { cardId: true } });
  if (!project) return null;
  const ref = await ports.proposalPdfs.readCurrentProposalPdf(project.cardId);
  if (!ref) return null;
  const file = await prisma.cardAttachment.findUnique({
    where: { cardId: project.cardId },
    select: { fileName: true, data: true, sizeBytes: true },
  });
  if (!file) return null;
  return { fileName: file.fileName, sizeBytes: file.sizeBytes, data: new Uint8Array(file.data) };
}
