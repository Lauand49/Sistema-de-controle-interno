/**
 * Consultas somente leitura da Home (servidor). Sem regra de permissão: o serviço decide o escopo
 * (unidades visíveis, visibilidade das solicitações) e passa aqui só os filtros.
 * Nenhum `select` lê `CardFieldValue`, descrição, contatos ou valores monetários.
 */
import 'server-only';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { StageType } from '@/lib/stage-type';
import type { CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';
import { loadCommercialAggregates } from '@/lib/dashboards/commercial-repository';
import { prismaDashboardRepository } from '@/lib/dashboards/repository';
import type { MetricContext } from '@/lib/dashboards/period';
import { requestVisibilityWhere, type RequestVisibility } from '@/lib/request-visibility';

export interface HomePhaseRow {
  id: string;
  name: string;
  stageType: StageType;
  isFinal: boolean;
}

export interface HomeCardRow {
  id: string;
  title: string;
  phaseId: string;
}

export interface HomeMeetingRow {
  id: string;
  cardId: string;
  cardTitle: string;
  type: string;
  scheduledAt: Date | null;
  heldAt: Date | null;
  hiddenAt: Date | null;
}

export interface HomeTaskRow {
  id: string;
  title: string;
  dueDate: string;
}

export interface HomeRepository {
  /** Etapas dos funis das unidades informadas (`null` = todas). */
  phases(unitCodes: readonly string[] | null): Promise<HomePhaseRow[]>;
  /** Cards sem `cancelledAt` nas Etapas informadas. */
  countCards(phaseIds: readonly string[]): Promise<number>;
  /** Até `take` Cards sem `cancelledAt` nas Etapas, do mais antigo ao mais novo. */
  cards(phaseIds: readonly string[], take: number): Promise<HomeCardRow[]>;
  /** Reuniões RD/RP não ocultas, sem `heldAt`, com `scheduledAt` em [from, to], de Cards das unidades. */
  meetings(unitCodes: readonly string[] | null, from: Date, to: Date, take: number): Promise<HomeMeetingRow[]>;
  /** Tarefas atrasadas da pessoa (regra de `lib/dashboards`), por prazo crescente. */
  overdueTasks(userId: string, ctx: MetricContext, take: number): Promise<HomeTaskRow[]>;
  pendingLeads(): Promise<number>;
  pendingRequests(visibility: RequestVisibility | null): Promise<number>;
  commercialAggregates(): Promise<CommercialAggregateRows>;
}

function unitFilter(unitCodes: readonly string[] | null): Prisma.PipeWhereInput {
  return unitCodes === null ? {} : { unit: { code: { in: [...unitCodes] } } };
}

export function prismaHomeRepository(db: PrismaClient): HomeRepository {
  const dashboards = prismaDashboardRepository(db);
  return {
    async phases(unitCodes) {
      if (unitCodes !== null && unitCodes.length === 0) return [];
      const rows = await db.phase.findMany({
        where: { pipe: unitFilter(unitCodes) },
        select: { id: true, name: true, stageType: true, isFinal: true },
      });
      return rows.map((r) => ({ id: r.id, name: r.name, stageType: r.stageType as StageType, isFinal: r.isFinal }));
    },

    async countCards(phaseIds) {
      if (phaseIds.length === 0) return 0;
      return db.card.count({ where: { phaseId: { in: [...phaseIds] }, cancelledAt: null } });
    },

    async cards(phaseIds, take) {
      if (phaseIds.length === 0) return [];
      return db.card.findMany({
        where: { phaseId: { in: [...phaseIds] }, cancelledAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take,
        select: { id: true, title: true, phaseId: true },
      });
    },

    async meetings(unitCodes, from, to, take) {
      if (unitCodes !== null && unitCodes.length === 0) return [];
      const rows = await db.cardMeeting.findMany({
        where: {
          type: { in: ['RD', 'RP'] },
          hiddenAt: null,
          heldAt: null,
          scheduledAt: { gte: from, lte: to },
          card: { phase: { pipe: unitFilter(unitCodes) } },
        },
        orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
        take,
        select: {
          id: true,
          cardId: true,
          type: true,
          scheduledAt: true,
          heldAt: true,
          hiddenAt: true,
          card: { select: { title: true } },
        },
      });
      return rows.map((r) => ({
        id: r.id,
        cardId: r.cardId,
        cardTitle: r.card.title,
        type: r.type,
        scheduledAt: r.scheduledAt,
        heldAt: r.heldAt,
        hiddenAt: r.hiddenAt,
      }));
    },

    async overdueTasks(userId, ctx, take) {
      const rows = await dashboards.overdueTasks({ targetId: userId, scope: 'ALL' }, ctx, take);
      return rows.map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate }));
    },

    pendingLeads() {
      return db.prospectLead.count({ where: { status: 'PENDING' } });
    },

    pendingRequests(visibility) {
      return db.crossDeptRequest.count({ where: { AND: [requestVisibilityWhere(visibility), { status: 'PENDING' }] } });
    },

    commercialAggregates() {
      return loadCommercialAggregates(db);
    },
  };
}
