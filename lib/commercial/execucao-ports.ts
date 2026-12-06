import 'server-only';

import { prisma } from '@/lib/prisma';
import type { CardValueReader, ExecucaoPorts, PlanReader, ProposalPdfReader } from '@/lib/execucao/ports';

/** Implementações comerciais das portas consumidas pelo domínio de execução. */
export const commercialPlanReader: PlanReader = {
  async readConfirmedPlan(cardId) {
    const plan = await prisma.cardProjectPlan.findUnique({
      where: { cardId },
      include: { units: { include: { unit: { select: { code: true } } }, orderBy: { order: 'asc' } } },
    });
    if (!plan?.confirmed || !plan.generalDueDate || plan.units.length === 0) return null;
    if (plan.units.some((unit) => !unit.dueDate || !unit.plannedSize)) return null;
    return {
      cardId,
      generalDueDate: plan.generalDueDate,
      units: plan.units.map((unit) => ({
        unitCode: unit.unit.code,
        plannedSize: unit.plannedSize!,
        dueDate: unit.dueDate!,
        deliverable: null,
      })),
    };
  },
};

export const commercialCardValueReader: CardValueReader = {
  async readFinalNegotiatedValue(cardId) {
    const card = await prisma.card.findUnique({ where: { id: cardId }, select: { finalNegotiatedValue: true } });
    return card?.finalNegotiatedValue?.toFixed(2) ?? null;
  },
};

export const commercialProposalPdfReader: ProposalPdfReader = {
  async readCurrentProposalPdf(cardId) {
    const attachment = await prisma.cardDocumentAttachment.findFirst({
      where: { cardId, purpose: 'PROPOSTA' },
      orderBy: { version: 'desc' },
      select: { fileName: true },
    });
    const project = attachment
      ? await prisma.project.findFirst({ where: { cardId }, orderBy: { createdAt: 'desc' }, select: { id: true } })
      : null;
    if (!attachment || !project) return null;
    return { href: `/api/projects/${project.id}/proposal`, fileName: attachment.fileName };
  },
};

export const commercialExecucaoPorts: ExecucaoPorts = {
  plans: commercialPlanReader,
  values: commercialCardValueReader,
  proposalPdfs: commercialProposalPdfReader,
};

/** Bytes do PDF atual, para a rota de projeto autorizada pelo domínio de execução. */
export async function readCurrentProposalPdfFile(cardId: string): Promise<{ fileName: string; sizeBytes: number; data: Uint8Array } | null> {
  const attachment = await prisma.cardDocumentAttachment.findFirst({
    where: { cardId, purpose: 'PROPOSTA' },
    orderBy: { version: 'desc' },
    select: { fileName: true, sizeBytes: true, data: true },
  });
  if (!attachment) return null;
  return { fileName: attachment.fileName, sizeBytes: attachment.sizeBytes, data: new Uint8Array(attachment.data) };
}
