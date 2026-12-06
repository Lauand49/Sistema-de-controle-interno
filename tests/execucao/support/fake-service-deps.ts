/** Dublês das dependências de `lib/execucao/service.ts` (tarefa 6.4): sem Prisma, sem banco, sem hierarquia real. */
import type { User as Actor } from '@/types';
import { OrgUnavailableError } from '@/lib/org/errors';
import type { OrgSnapshot, PersonOrg, UnitAuthority } from '@/lib/org/types';
import type { EmailSender, NotifyDb } from '@/lib/execucao/notify';
import type { ExecucaoServiceDeps, ServiceLookups, StageSnapshot } from '@/lib/execucao/service';
import type { EngineActor } from '@/lib/execucao/project-engine';
import { makeFakePorts } from './fake-ports';

export const NOW = new Date('2026-03-10T12:00:00.000Z');

export const emptyOrg = (over: Partial<PersonOrg> = {}): PersonOrg => ({
  roles: [],
  projectAuthority: false,
  managedUnits: [],
  coveredUnits: [],
  delegatedUnits: [],
  appointableUnits: [],
  ...over,
});

export function makeActor(id: string, over: Partial<Actor> = {}): Actor {
  return {
    id,
    name: `Nome ${id}`,
    email: `${id}@scitecjr.com`,
    status: 'ATIVO',
    globalRole: null,
    departmentCode: null,
    departmentRole: null,
    sectors: [],
    personType: 'ASSESSOR',
    title: 'Assessor',
    ...over,
  } as Actor;
}

export interface FakeServiceState {
  /** Etapas: id -> projeto e unidade. */
  stages: Record<string, { projectId: string; unit: { code: string; name: string } }>;
  pendencies: Record<string, { projectId: string; stageId: string }>;
  suggestions: Record<string, { projectId: string; stageId: string | null }>;
  /** Projetos existentes e suas unidades (derivadas das etapas se omitidas). */
  projects: Record<string, true>;
  /** Hierarquia "real" de cada pessoa; o dublê de `loadActorOrg` a restringe às unidades pedidas. */
  orgs: Record<string, PersonOrg>;
  authorities: Record<string, UnitAuthority>;
  grantors: Record<string, string>; // `${unitCode}:${delegateId}` -> grantedById
  orgFails: boolean;
  /** `detail` nulo simula quem não pode ver o detalhe. */
  detailVisible: boolean;
  /** Etapas por projeto (estado visível ao serviço). Se omitido, derivado de `stages` (todas PENDENTE). */
  projectStages: Record<string, StageSnapshot[]>;
  /** Hierarquia usada para resolver destinatários de avisos. */
  snapshot: OrgSnapshot;
  /** `true` faz `loadRecipientsSnapshot` lançar `OrgUnavailableError`. */
  snapshotFails: boolean;
  /** Usuários (e-mail e nome do projeto) para o envio de e-mail. */
  emails: Record<string, string | null>;
}

export const emptySnapshot = (over: Partial<OrgSnapshot> = {}): OrgSnapshot => ({
  roles: [],
  unitSuperior: {},
  roleHolders: {},
  managers: {},
  delegations: [],
  ...over,
});

/** Notificação gravada pelo dublê (linha confirmada no "banco"). */
export interface FakeNotificationRow {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string | null;
  projectId: string | null;
  emailStatus: 'PENDENTE' | 'ENVIADO' | 'FALHOU';
  emailAttempts: number;
  emailLastError: string | null;
}

export interface RepoCall {
  fn: string;
  args: unknown[];
  who?: EngineActor;
}

export function makeFakeServiceDeps(partial: Partial<FakeServiceState> = {}) {
  const state: FakeServiceState = {
    stages: { s1: { projectId: 'p1', unit: { code: 'MIDIAS', name: 'Mídias' } }, s2: { projectId: 'p1', unit: { code: 'GENTE', name: 'Gente' } } },
    pendencies: { pe1: { projectId: 'p1', stageId: 's1' } },
    suggestions: { sg1: { projectId: 'p1', stageId: 's1' }, sg2: { projectId: 'p1', stageId: null } },
    projects: { p1: true, p2: true },
    orgs: {},
    authorities: {},
    grantors: {},
    orgFails: false,
    detailVisible: true,
    projectStages: {},
    snapshot: emptySnapshot(),
    snapshotFails: false,
    emails: {},
    ...partial,
  };
  const calls: RepoCall[] = [];

  // "Banco" de notificações: só o que a transação confirmou (commit) fica em `notifications`.
  const notifications: FakeNotificationRow[] = [];
  let nextNotificationId = 1;
  const notificationDb = (sink: FakeNotificationRow[]) => ({
    async createMany(args: { data: Array<{ userId: string; type: string; title: string; body: string | null; projectId: string | null }> }) {
      for (const d of args.data) {
        sink.push({
          id: `n${nextNotificationId++}`,
          ...d,
          emailStatus: 'PENDENTE',
          emailAttempts: 0,
          emailLastError: null,
        });
      }
    },
  });
  /** `NotifyDb` completo (leitura/atualização da fila de e-mail) sobre as linhas confirmadas. */
  const committedDb: NotifyDb = {
    notification: {
      ...notificationDb(notifications),
      async findMany(args) {
        return notifications
          .filter((n) => args.where.emailStatus.in.includes(n.emailStatus) && n.emailAttempts < args.where.emailAttempts.lt)
          .slice(0, args.take)
          .map((n) => ({
            id: n.id,
            title: n.title,
            emailAttempts: n.emailAttempts,
            user: { email: state.emails[n.userId] === undefined ? `${n.userId}@scitecjr.com` : state.emails[n.userId] },
            project: n.projectId ? { id: n.projectId, name: `Projeto ${n.projectId}` } : null,
          }));
      },
      async updateMany(args) {
        const row = notifications.find(
          (n) => n.id === args.where.id && args.where.emailStatus.in.includes(n.emailStatus) && n.emailAttempts === args.where.emailAttempts,
        );
        if (!row) return { count: 0 };
        row.emailAttempts = args.data.emailAttempts;
        return { count: 1 };
      },
      async update(args) {
        const row = notifications.find((n) => n.id === args.where.id)!;
        row.emailStatus = args.data.emailStatus;
        row.emailLastError = args.data.emailLastError;
      },
    },
  };
  /** Tarefas agendadas "depois da resposta" (o teste decide quando executá-las). */
  const scheduled: Array<() => Promise<unknown>> = [];
  const hooks: Record<string, (args: unknown[]) => void> = {};
  const projectStagesOf = (projectId: string): StageSnapshot[] =>
    state.projectStages[projectId] ??
    Object.entries(state.stages)
      .filter(([, s]) => s.projectId === projectId)
      .map(([id, s], i) => ({
        id,
        order: i + 1,
        status: 'PENDENTE',
        dueDate: new Date('2026-06-01T00:00:00.000Z'),
        plannedSize: 1,
        deliverable: null,
        unit: s.unit,
      }));
  const counters = { loadActorOrg: 0, loadAuthorities: 0, transactions: 0 };
  /** Registra a chamada e devolve um valor identificável. */
  let failure: Error | null = null;
  const record = (fn: string, args: unknown[], who?: EngineActor) => {
    calls.push({ fn, args, who });
    if (failure) throw failure;
    hooks[fn]?.(args);
    return Promise.resolve({ fn } as never);
  };

  const unitOfStage = (id: string) => state.stages[id].unit;
  const lookups: ServiceLookups = {
    async projectStages(_tx, projectId) {
      return projectStagesOf(projectId).map((s) => ({ ...s }));
    },
    async stage(_tx, projectId, stageId) {
      const s = state.stages[stageId];
      return s && s.projectId === projectId ? { id: stageId, projectId, unit: s.unit } : null;
    },
    async project(_tx, projectId) {
      if (!state.projects[projectId]) return null;
      const units = Object.values(state.stages)
        .filter((s) => s.projectId === projectId)
        .map((s) => s.unit);
      return { id: projectId, units };
    },
    async pendency(_tx, projectId, pendencyId) {
      const p = state.pendencies[pendencyId];
      return p && p.projectId === projectId
        ? { id: pendencyId, projectId, stageId: p.stageId, unit: unitOfStage(p.stageId) }
        : null;
    },
    async suggestion(_tx, projectId, suggestionId) {
      const s = state.suggestions[suggestionId];
      return s && s.projectId === projectId
        ? { id: suggestionId, projectId, stageId: s.stageId, unit: s.stageId ? unitOfStage(s.stageId) : null }
        : null;
    },
    async delegationGrantor(_tx, unitCode, delegateId) {
      return state.grantors[`${unitCode}:${delegateId}`] ?? null;
    },
  };

  const deps: ExecucaoServiceDeps = {
    db: { __db: true, ...committedDb } as never,
    // Commit só se `fn` resolver; se lançar, as notificações da transação são descartadas (rollback).
    transaction: async (fn) => {
      counters.transactions += 1;
      const pending: FakeNotificationRow[] = [];
      const result = await fn({ __tx: true, notification: notificationDb(pending) } as never);
      notifications.push(...pending);
      return result;
    },
    loadRecipientsSnapshot: async () => {
      if (state.snapshotFails) throw new OrgUnavailableError();
      return state.snapshot;
    },
    afterResponse: (task) => {
      scheduled.push(task);
    },
    // Imita `loadActorOrgForUnits`: org restrito às unidades pedidas; `projectAuthority` só com a opção.
    loadActorOrg: (async (_db: unknown, actor: Actor, codes: readonly string[], opts: { projectAuthority?: boolean } = {}) => {
      counters.loadActorOrg += 1;
      if (state.orgFails) throw new OrgUnavailableError();
      const full = state.orgs[actor.id] ?? emptyOrg();
      const keep = (list: string[]) => list.filter((c) => codes.includes(c));
      const org: PersonOrg = {
        ...full,
        projectAuthority: !!opts.projectAuthority && full.projectAuthority,
        managedUnits: keep(full.managedUnits),
        coveredUnits: keep(full.coveredUnits),
        delegatedUnits: keep(full.delegatedUnits),
        appointableUnits: keep(full.appointableUnits),
      };
      return { ...actor, org };
    }) as ExecucaoServiceDeps['loadActorOrg'],
    loadAuthorities: async (codes) => {
      counters.loadAuthorities += 1;
      if (state.orgFails) throw new OrgUnavailableError();
      return Object.fromEntries(codes.map((c) => [c, state.authorities[c] ?? ({ status: 'UNMANAGED' } as UnitAuthority)]));
    },
    repo: {
      confirmStageTeam: (_tx, stageId, userIds, who) => record('confirmStageTeam', [stageId, userIds], who),
      startStage: (_tx, stageId, who) => record('startStage', [stageId], who),
      completeStage: (_tx, stageId, note, link, who) => record('completeStage', [stageId, note, link], who),
      reopenLastCompletedStage: (_tx, projectId, stageId, justification, who) =>
        record('reopenLastCompletedStage', [projectId, stageId, justification], who),
      changeFuturePlan: (_tx, projectId, stages, who) => record('changeFuturePlan', [projectId, stages], who),
      recordDeadlineSuggestion: (_tx, projectId, input, who) => record('recordDeadlineSuggestion', [projectId, input], who),
      decideDeadlineSuggestion: (_tx, id, decision, who) => record('decideDeadlineSuggestion', [id, decision], who),
      openClientPendency: (_tx, stageId, reason, who) => record('openClientPendency', [stageId, reason], who),
      endClientPendency: (_tx, id, who) => record('endClientPendency', [id], who),
      completeProject: (_tx, depsArg, projectId, note, link, who) =>
        record('completeProject', [projectId, note, link, depsArg], who),
      cancelProjectExecution: (_tx, projectId, reason, who) => record('cancelProjectExecution', [projectId, reason], who),
      listProjects: () => record('listProjects', []),
      getProjectSummary: (projectId) => record('getProjectSummary', [projectId]),
      getProjectDetail: async (projectId, viewer) => {
        calls.push({ fn: 'getProjectDetail', args: [projectId, viewer] });
        const summary = { id: projectId } as never;
        return { summary, detail: state.detailVisible ? ({ id: projectId } as never) : null };
      },
    } as ExecucaoServiceDeps['repo'],
    lookups,
    ports: makeFakePorts(),
    now: () => NOW,
  };

  return {
    deps,
    state,
    calls,
    counters,
    /** Notificações confirmadas (commit) pelas ações. */
    notifications,
    /** Tarefas de e-mail agendadas para "depois da resposta". */
    scheduled,
    /** Executa e esvazia as tarefas agendadas. */
    async runScheduled() {
      const tasks = scheduled.splice(0);
      for (const t of tasks) await t();
    },
    /** Executa `cb` quando a chamada `fn` do repositório ocorre (ex.: para alterar as etapas visíveis). */
    onRepo(fn: string, cb: (args: unknown[]) => void) {
      hooks[fn] = cb;
    },
    /** Usa um remetente de e-mail nos próximos agendamentos. */
    setEmailSender(sender: EmailSender | undefined) {
      deps.emailSender = sender;
    },
    /** Faz a PRÓXIMA chamada ao repositório lançar `error` (até `clearFailure`). */
    failWith(error: Error) {
      failure = error;
    },
    clearFailure() {
      failure = null;
    },
  };
}
