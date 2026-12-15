/**
 * Leitura das linhas da Visão Negócios (servidor). Só colunas necessárias: ids, títulos, datas, etapa, responsável e a
 * origem do lead. Nunca lê `CardFieldValue`, descrição, contatos, valores monetários nem anexos.
 *
 * Os eventos comerciais (propostas, ganhos, perdas) vêm de `loadCommercialAggregates` (agregação no banco, uma linha por
 * card), reaproveitado de `lib/dashboards/commercial-repository.ts`. Aqui entram as linhas de card, etapa e lead.
 * Origem do lead: `ProspectLead.companyId` → `Company.fonte`; o card herda a origem do lead cujo `pipeCardId` é o dele.
 */
import 'server-only';
import type { PrismaClient } from '@prisma/client';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import type { CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';
import type { NegociosCardRow, NegociosLeadRow, NegociosPhaseRow, NegociosRows } from './negocios-aggregate';

export type NegociosDb = Pick<PrismaClient, 'phase' | 'card' | 'prospectLead'>;

export async function loadNegociosRows(
  db: NegociosDb,
  events: Pick<CommercialAggregateRows, 'closings' | 'losses' | 'proposals'>,
  unitCode: string = COMMERCIAL_CONFIG.salesUnitCode,
): Promise<NegociosRows> {
  const inUnit = { pipe: { unit: { code: unitCode } } };
  const [phases, cards, leads] = await Promise.all([
    db.phase.findMany({
      where: inUnit,
      select: { id: true, name: true, order: true, stageType: true, pipe: { select: { name: true } } },
    }),
    db.card.findMany({
      where: { phase: inUnit },
      select: {
        id: true,
        title: true,
        phaseId: true,
        assigneeId: true,
        assignee: { select: { name: true } },
        createdAt: true,
        cancelledAt: true,
      },
    }),
    db.prospectLead.findMany({
      where: { status: { not: 'RAW' } },
      select: {
        assignedTo: true,
        assignedUser: { select: { name: true } },
        createdAt: true,
        pipeCardId: true,
        company: { select: { fonte: true } },
      },
    }),
  ]);
  const originByCard = new Map<string, string>();
  for (const l of leads) if (l.pipeCardId && l.company) originByCard.set(l.pipeCardId, l.company.fonte);
  return {
    phases: (phases ?? []).map((p): NegociosPhaseRow => ({
      id: p.id,
      name: p.name,
      stageType: p.stageType,
      order: p.order,
      pipeName: p.pipe.name,
    })),
    cards: (cards ?? []).map((c): NegociosCardRow => ({
      id: c.id,
      title: c.title,
      phaseId: c.phaseId,
      assigneeId: c.assigneeId,
      assigneeName: c.assignee?.name ?? null,
      createdAt: c.createdAt,
      cancelledAt: c.cancelledAt,
      origin: originByCard.get(c.id) ?? null,
    })),
    events: { closings: events.closings, losses: events.losses, proposals: events.proposals },
    leads: (leads ?? []).map((l): NegociosLeadRow => ({
      assigneeId: l.assignedTo,
      assigneeName: l.assignedUser?.name ?? null,
      createdAt: l.createdAt,
      origin: l.company?.fonte ?? null,
    })),
  };
}
