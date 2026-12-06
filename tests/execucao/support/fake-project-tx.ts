/**
 * Dublê em memória do cliente de transação do Prisma, só com o que `lib/execucao/repository.ts` usa na escrita.
 * Aplica o índice único `@@unique([projectId, unitId])` linha a linha (como o Postgres) e permite injetar
 * "concorrência": `hooks.afterProjectLoad` roda uma vez após a primeira leitura do Projeto (simula outra transação
 * confirmada no meio) e `hooks.onProjectCreate` roda antes de gravar um Projeto novo (pode inserir o vencedor e lançar).
 */
import type { Tx } from '@/lib/execucao/repository';
import type { EngineProject, EngineStage } from '@/lib/execucao/project-engine';

type Row = Record<string, unknown>;

export const p2002 = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

const matchOne = (value: unknown, cond: unknown): boolean => {
  if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
    const c = cond as Record<string, unknown>;
    if ('in' in c) return (c.in as unknown[]).includes(value);
    if ('notIn' in c) return !(c.notIn as unknown[]).includes(value);
    if ('not' in c) return value !== c.not;
  }
  return value === cond;
};

const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([k, cond]) => matchOne(row[k], cond));

export interface FakeTxHooks {
  afterProjectLoad?: () => void;
  onProjectCreate?: () => void;
}

export class FakeProjectDb {
  projects: Row[] = [];
  stages: Row[] = [];
  members: { stageId: string; userId: string }[] = [];
  events: Row[] = [];
  pendencies: Row[] = [];
  suggestions: Row[] = [];
  units: { id: string; code: string }[] = [];
  activeUsers = new Set<string>();
  sql: string[] = [];
  hooks: FakeTxHooks = {};

  seedProject(p: EngineProject): void {
    this.projects.push({
      id: p.id,
      cardId: p.cardId,
      status: p.status,
      generalDueDateOriginal: p.generalDueDateOriginal,
      generalDueDateCurrent: p.generalDueDateCurrent,
      completedAt: p.completedAt,
      completedById: p.completedById,
      completionNote: p.completionNote,
      completionLink: p.completionLink,
      completedValue: p.completedValue === null ? null : { toFixed: () => p.completedValue },
      cancelledAt: p.cancelledAt,
      cancelledById: p.cancelledById,
      cancelReason: p.cancelReason,
      cancelledByReversal: p.cancelledByReversal,
    });
    for (const s of p.stages) this.seedStage(p.id, s);
  }

  private seedStage(projectId: string, s: EngineStage): void {
    const { team, ...fields } = s;
    this.stages.push({ ...fields, projectId });
    for (const userId of team) this.members.push({ stageId: s.id, userId });
  }

  stageUnits(projectId: string): string[] {
    return this.stages
      .filter((s) => s.projectId === projectId)
      .sort((a, b) => (a.order as number) - (b.order as number))
      .map((s) => s.unitId as string);
  }

  teamOf(stageId: string): string[] {
    return this.members.filter((m) => m.stageId === stageId).map((m) => m.userId);
  }

  private assertUnique(projectId: unknown, unitId: unknown, exceptId?: unknown): void {
    if (this.stages.some((s) => s.projectId === projectId && s.unitId === unitId && s.id !== exceptId)) {
      throw p2002();
    }
  }

  private projectWithStages(row: Row): Row {
    const stages = this.stages
      .filter((s) => s.projectId === row.id)
      .sort((a, b) => (a.order as number) - (b.order as number))
      .map((s) => ({ ...s, team: this.members.filter((m) => m.stageId === s.id).map((m) => ({ userId: m.userId })) }));
    return { ...row, stages };
  }

  tx(): Tx {
    const db = this;
    let loaded = false;
    const fake = {
      $executeRawUnsafe: async (sql: string) => {
        db.sql.push(sql);
        return 0;
      },
      project: {
        findUnique: async ({ where }: { where: Row }) => {
          const row = db.projects.find((p) => matches(p, where));
          const result = row ? db.projectWithStages(row) : null;
          if (!loaded) {
            loaded = true;
            db.hooks.afterProjectLoad?.();
          }
          return result;
        },
        findMany: async ({ where }: { where: Row }) =>
          db.projects.filter((p) => matches(p, where)).map((p) => db.projectWithStages(p)),
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          const hit = db.projects.filter((p) => matches(p, where));
          for (const p of hit) Object.assign(p, data);
          return { count: hit.length };
        },
        create: async ({ data }: { data: Row }) => {
          db.hooks.onProjectCreate?.();
          const { stages, ...fields } = data as { stages: { create: Row[] } } & Row;
          if (
            db.projects.some((p) => p.cardId === fields.cardId && p.status !== 'CANCELADO' && fields.status !== 'CANCELADO')
          ) {
            throw p2002();
          }
          db.projects.push({
            completedAt: null,
            completedById: null,
            completionNote: null,
            completionLink: null,
            completedValue: null,
            cancelledAt: null,
            cancelledById: null,
            cancelReason: null,
            cancelledByReversal: false,
            ...fields,
          });
          for (const s of stages.create) db.stages.push({ ...s, projectId: fields.id });
          return fields;
        },
      },
      projectStage: {
        findUnique: async ({ where }: { where: Row }) => db.stages.find((s) => matches(s, where)) ?? null,
        create: async ({ data }: { data: Row }) => {
          db.assertUnique(data.projectId, data.unitId);
          db.stages.push({ ...data });
          return data;
        },
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          const hit = db.stages.filter((s) => matches(s, where));
          for (const s of hit) {
            if ('unitId' in data) db.assertUnique(s.projectId, data.unitId, s.id);
            Object.assign(s, data);
          }
          return { count: hit.length };
        },
        deleteMany: async ({ where }: { where: Row }) => {
          const hit = db.stages.filter((s) => matches(s, where));
          db.stages = db.stages.filter((s) => !hit.includes(s));
          db.members = db.members.filter((m) => !hit.some((s) => s.id === m.stageId));
          return { count: hit.length };
        },
      },
      projectStageMember: {
        deleteMany: async ({ where }: { where: Row }) => {
          const w = where as { stageId?: string; stage?: { projectId: string } };
          const before = db.members.length;
          db.members = db.members.filter((m) => {
            if (w.stageId) return m.stageId !== w.stageId;
            const stage = db.stages.find((s) => s.id === m.stageId);
            return stage?.projectId !== w.stage?.projectId;
          });
          return { count: before - db.members.length };
        },
        createMany: async ({ data }: { data: { stageId: string; userId: string }[] }) => {
          db.members.push(...data);
          return { count: data.length };
        },
      },
      clientPendency: {
        count: async ({ where }: { where: Row }) => db.pendencies.filter((r) => matches(r, where)).length,
      },
      projectDeadlineSuggestion: {
        count: async ({ where }: { where: Row }) => db.suggestions.filter((r) => matches(r, where)).length,
      },
      projectEvent: {
        count: async ({ where }: { where: Row }) => {
          const { OR, ...rest } = where as { OR?: { metadata: { path: string[]; equals: unknown } }[] } & Row;
          return db.events.filter(
            (e) =>
              matches(e, rest) &&
              (!OR ||
                OR.some((o) => (e.metadata as Row | undefined)?.[o.metadata.path[0]] === o.metadata.equals)),
          ).length;
        },
        createMany: async ({ data }: { data: Row[] }) => {
          db.events.push(...data);
          return { count: data.length };
        },
      },
      unit: {
        findMany: async ({ where }: { where: { code: { in: string[] } } }) =>
          db.units.filter((u) => where.code.in.includes(u.code)),
        findFirst: async ({ where }: { where: Row }) => db.units.find((u) => matches(u as Row, where)) ?? null,
      },
      user: {
        count: async ({ where }: { where: { id: { in: string[] } } }) =>
          where.id.in.filter((id) => db.activeUsers.has(id)).length,
      },
    };
    return fake as unknown as Tx;
  }
}
