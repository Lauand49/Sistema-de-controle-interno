/**
 * Agregação no banco dos indicadores comerciais do painel de Negócios (Req. 15, tarefa 8.4).
 *
 * Só `groupBy`/`count` sobre `CommercialEvent` e `Card`, selecionando ids, tipos e datas. Nenhuma
 * consulta lê `CardFieldValue`, `description`, dados de contato, valores monetários nem o binário dos
 * anexos. O código da unidade de vendas vem de `lib/commercial/config.ts`.
 */
import 'server-only';
import type { Prisma, PrismaClient } from '@prisma/client';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import type { CommercialAggregateRows } from './commercial-metrics';

/** Só o necessário do cliente Prisma; facilita o duplo em memória dos testes. */
export type CommercialDb = Pick<PrismaClient, 'commercialEvent' | 'card' | 'phase'>;

export async function loadCommercialAggregates(
  db: CommercialDb,
  unitCode: string = COMMERCIAL_CONFIG.salesUnitCode,
): Promise<CommercialAggregateRows> {
  const inUnit: Prisma.CardWhereInput['phase'] = { pipe: { unit: { code: unitCode } } };

  // Etapas PERDIDO da unidade: a conclusão da RP cujo destino é uma delas não conta (Req. 15.5).
  const lostPhases = await db.phase.findMany({
    where: { stageType: 'PERDIDO', pipe: { unit: { code: unitCode } } },
    select: { id: true },
  });
  const lostPhaseIds = lostPhases.map((phase) => phase.id);
  const notLeftForLost: Prisma.CommercialEventWhereInput =
    lostPhaseIds.length === 0 ? {} : { OR: [{ toPhaseId: null }, { toPhaseId: { notIn: lostPhaseIds } }] };

  const [closings, losses, proposals, reversals, proposalsOpenNow] = await Promise.all([
    // Primeiro_Fechamento = evento mais antigo; só Cards em Ganho_Vigente (GANHO, não cancelado).
    // Card legado em GANHO não tem CLOSED_WON e por isso não aparece.
    db.commercialEvent.groupBy({
      by: ['cardId'],
      where: { type: 'CLOSED_WON', card: { cancelledAt: null, phase: { ...inUnit, stageType: 'GANHO' } } },
      _min: { occurredAt: true },
    }),
    // Perda mais recente; só Cards que estão em PERDIDO agora.
    db.commercialEvent.groupBy({
      by: ['cardId'],
      where: { type: 'LOST', card: { phase: { ...inUnit, stageType: 'PERDIDO' } } },
      _max: { occurredAt: true },
    }),
    // Primeira conclusão da RP, sem as saídas para PERDIDO.
    db.commercialEvent.groupBy({
      by: ['cardId'],
      where: { AND: [{ type: 'RP_CONCLUDED', card: { phase: inUnit } }, notLeftForLost] },
      _min: { occurredAt: true },
    }),
    // Reaberturas e Cancelamentos, cada tipo na data em que ocorreram.
    db.commercialEvent.groupBy({
      by: ['type', 'occurredAt'],
      where: { type: { in: ['REOPENED', 'CANCELLED'] }, card: { phase: inUnit } },
      _count: { _all: true },
    }),
    // Foto atual, sem período.
    db.card.count({ where: { phase: { ...inUnit, stageType: 'RP' } } }),
  ]);

  return {
    closings: closings.flatMap((row) => (row._min.occurredAt ? [{ cardId: row.cardId, occurredAt: row._min.occurredAt }] : [])),
    losses: losses.flatMap((row) => (row._max.occurredAt ? [{ cardId: row.cardId, occurredAt: row._max.occurredAt }] : [])),
    proposals: proposals.flatMap((row) => (row._min.occurredAt ? [{ cardId: row.cardId, occurredAt: row._min.occurredAt }] : [])),
    reversals: reversals.map((row) => ({
      type: row.type as 'REOPENED' | 'CANCELLED',
      occurredAt: row.occurredAt,
      count: row._count._all,
    })),
    proposalsOpenNow,
  };
}
