import 'server-only';

/**
 * Serviço de execução de projetos (tarefa 6.4): orquestra `repository.ts` e `lib/permissions.ts`.
 *
 * Regras (design.md, "Rotas de API" e "Error Handling"; D-28, D-36, D-38, D-40, D-50):
 *  - O autor de toda ação é o ator da SESSÃO. Nenhuma entrada aceita id de autor, papel ou capacidade.
 *  - `stageId`/`pendencyId`/`suggestionId` são sempre conferidos contra o `projectId` da URL (404 se não pertence).
 *  - Textos obrigatórios vazios (só espaços) respondem 400 `BLANK_REQUIRED_TEXT` ANTES de qualquer leitura.
 *  - A hierarquia é recarregada em cada ação, DENTRO da transação, escopada às unidades que a ação toca
 *    (`loadActorOrgForUnits`/`loadUnitAuthorities`), sem cache. Falha de leitura -> `OrgUnavailableError`
 *    (503 `ORG_UNAVAILABLE`), para todos, inclusive Presidência e Vice; nunca há permissão derivada de dado antigo.
 *  - Permissão de gerência negada + unidade `UNMANAGED` -> 409 `NO_MANAGER_AVAILABLE`; senão 403.
 *    Ações exclusivas da Diretoria de Projetos (reabrir, plano, decidir sugestão, concluir, cancelar) dão 403.
 *  - `ExecucaoError` do repositório vira HTTP (ver `HTTP_BY_CODE`); erros desconhecidos seguem para `errorResponse`.
 *  - Notificações (tarefa 8.6; R9.3-R9.9): dentro da MESMA transação do evento, os destinatários saem de
 *    `resolveRecipients` (autor sempre excluído) e são gravados por `recordNotifications`; se a gravação falhar,
 *    a ação inteira é revertida (nunca fica notificação sem evento nem evento sem notificação). Depois do commit
 *    `flushPendingEmails` roda fora da resposta, com captura total de erro: e-mail nunca derruba a ação (Property 13).
 *    Eventos cobertos aqui: STAGE_RELEASED e STAGE_COMPLETED (`completeStage`), TEAM_CONFIRMED, FUTURE_STAGES_CHANGED
 *    e DEADLINE_SUGGESTED. PROJECT_CREATED nasce em `createProjectFromCardPlan`, fora deste serviço.
 *  - O remetente de e-mail é injetado (`ExecucaoServiceDeps.emailSender`); sem ele vale o `NoopEmailSender` (P-1).
 *
 * Tudo que toca o banco ou a hierarquia entra por `ExecucaoServiceDeps`, para testar sem Prisma.
 *
 * Requisitos 2.9, 3.7, 3.12, 3.14, 4.9, 5.4, 5.9, 6.3, 6.6, 8.5, 8.6.
 */

import type { User as Actor } from '@/types';
import { ApiError, forbidden, notFound } from '@/lib/api-error';
import { prisma } from '@/lib/prisma';
import { loadActorOrgForUnits, loadOrgSnapshot, loadUnitAuthorities } from '@/lib/org/load';
import type { OrgSnapshot, UnitAuthority } from '@/lib/org/types';
import {
  flushPendingEmails,
  NoopEmailSender,
  recordNotifications,
  type EmailSender,
  type NotificationInput,
  type NotifyDb,
} from '@/lib/execucao/notify';
import { resolveRecipients, type RecipientContext } from '@/lib/execucao/recipients';
import type { ExecucaoPorts } from '@/lib/execucao/ports';
import type { ProjectSummaryDTO, ProjectViews } from '@/lib/execucao/types';
import type { EngineActor, EngineProject } from '@/lib/execucao/project-engine';
import * as repository from '@/lib/execucao/repository';
import { ExecucaoError, type Tx } from '@/lib/execucao/repository';
import {
  actingCapacity,
  canActOnStage,
  canHandleClientPendency,
  isActive,
  isProjectDirector,
  managerUnitCodes,
  type Person,
} from '@/lib/permissions';

// ── Erros HTTP ─────────────────────────────────────────────────────────────────────────────────

/** Erro de serviço com status HTTP e código estável. O corpo da resposta é `{ error, code, ...extra }`. */
export class ExecucaoServiceError extends ApiError {
  constructor(
    status: number,
    public readonly code: string,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(status, message, { code, ...extra });
    this.name = 'ExecucaoServiceError';
  }
}

/** Status HTTP de cada código do repositório/motor (tabela de falhas do design). */
export const HTTP_BY_CODE: Record<repository.RepositoryErrorCode, number> = {
  // Regras de sequência e de negócio
  STAGE_NEEDS_TEAM: 422,
  STAGE_NOT_ACTIVE: 422,
  PLAN_LOCKED: 422,
  NOT_LAST_COMPLETED_STAGE: 422,
  STAGES_PENDING: 422,
  PROJECT_ALREADY_COMPLETED: 422,
  FINAL_VALUE_REQUIRED: 422,
  PLAN_UNIT_SWAP_UNSUPPORTED: 422,
  EMPTY_PLAN: 422,
  DUPLICATE_UNIT: 422,
  PROJECT_NOT_IN_PROGRESS: 422,
  PROJECT_CLOSED: 422,
  SUGGESTION_INVALID: 422,
  NO_CONFIRMED_PLAN: 422,
  UNIT_NOT_FOUND: 422,
  MEMBER_NOT_ACTIVE: 422,
  // Entrada inválida
  BLANK_REQUIRED_TEXT: 400,
  // Conflitos
  CONCURRENT_MODIFICATION: 409,
  STAGE_HAS_HISTORY: 409,
  SUGGESTION_ALREADY_DECIDED: 409,
  PENDENCY_NOT_OPEN: 409,
  REVERSAL_BLOCKED_IN_PROGRESS: 409,
  REVERSAL_BLOCKED_COMPLETED: 409,
  // Não encontrado
  PROJECT_NOT_FOUND: 404,
  STAGE_NOT_FOUND: 404,
  SUGGESTION_NOT_FOUND: 404,
  PENDENCY_NOT_FOUND: 404,
};

/** Converte `ExecucaoError` em `ExecucaoServiceError`; qualquer outro erro passa intacto. */
export function mapExecucaoError(error: unknown): unknown {
  if (error instanceof ExecucaoError) {
    const status = HTTP_BY_CODE[error.code];
    if (status === undefined) return error; // código novo sem mapeamento: vira 500 em `errorResponse`
    return new ExecucaoServiceError(status, error.code, error.message);
  }
  return error;
}

const blankText = (field: string) =>
  new ExecucaoServiceError(400, 'BLANK_REQUIRED_TEXT', `Preencha ${field}.`);

const isBlank = (s: string | null | undefined): boolean => !s || s.trim().length === 0;

function noManagerAvailable(unit: { code: string; name: string }): ExecucaoServiceError {
  // O corpo segue o desenho: { error: 'NO_MANAGER_AVAILABLE', unit: { code, name } }.
  return new ExecucaoServiceError(409, 'NO_MANAGER_AVAILABLE', 'NO_MANAGER_AVAILABLE', {
    unit: { code: unit.code, name: unit.name },
  });
}

// ── Dependências ───────────────────────────────────────────────────────────────────────────────

export interface StageContext {
  id: string;
  projectId: string;
  unit: { code: string; name: string };
}
export interface ProjectContext {
  id: string;
  units: { code: string; name: string }[];
}
export interface PendencyContext {
  id: string;
  projectId: string;
  stageId: string;
  unit: { code: string; name: string };
}
export interface SuggestionContext {
  id: string;
  projectId: string;
  stageId: string | null;
  unit: { code: string; name: string } | null;
}

/** Etapa como o serviço a enxerga para decidir avisos (liberação e alteração do plano). */
export interface StageSnapshot {
  id: string;
  order: number;
  status: string;
  dueDate: Date;
  plannedSize: number;
  deliverable: string | null;
  unit: { code: string; name: string };
}

/** Leituras de contexto que o repositório não expõe. A implementação padrão usa o `tx` do Prisma. */
export interface ServiceLookups {
  /** Etapas do projeto na ordem de execução, lidas no `tx` (estado visível à transação). */
  projectStages(tx: Tx, projectId: string): Promise<StageSnapshot[]>;
  /** `null` se a etapa não existe OU não pertence ao projeto. */
  stage(tx: Tx, projectId: string, stageId: string): Promise<StageContext | null>;
  project(tx: Tx, projectId: string): Promise<ProjectContext | null>;
  /** `null` se a pendência não existe OU não pertence ao projeto. */
  pendency(tx: Tx, projectId: string, pendencyId: string): Promise<PendencyContext | null>;
  /** `null` se a sugestão não existe OU não pertence ao projeto. */
  suggestion(tx: Tx, projectId: string, suggestionId: string): Promise<SuggestionContext | null>;
  /** Quem concedeu a delegação ativa de `delegateId` na unidade (R4.15). */
  delegationGrantor(tx: Tx, unitCode: string, delegateId: string): Promise<string | null>;
}

type ServiceRepository = Pick<
  typeof repository,
  | 'confirmStageTeam'
  | 'startStage'
  | 'completeStage'
  | 'reopenLastCompletedStage'
  | 'changeFuturePlan'
  | 'recordDeadlineSuggestion'
  | 'decideDeadlineSuggestion'
  | 'openClientPendency'
  | 'endClientPendency'
  | 'completeProject'
  | 'cancelProjectExecution'
  | 'listProjects'
  | 'getProjectSummary'
  | 'getProjectDetail'
>;

export interface ExecucaoServiceDeps {
  /** Cliente usado nas leituras (fora de transação). */
  db: Tx;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  loadActorOrg: typeof loadActorOrgForUnits;
  loadAuthorities(codes: readonly string[], db: Tx): Promise<Record<string, UnitAuthority>>;
  repo: ServiceRepository;
  lookups: ServiceLookups;
  ports: Pick<ExecucaoPorts, 'values' | 'proposalPdfs'>;
  now(): Date;
  /**
   * Hierarquia usada só para resolver destinatários, lida DENTRO da transação do evento (fail-closed:
   * `OrgUnavailableError` reverte a ação). Sem cache.
   */
  loadRecipientsSnapshot(tx: Tx): Promise<OrgSnapshot>;
  /** Remetente de e-mail injetado. Ausente = `NoopEmailSender` (P-1 pendente): a notificação interna fica gravada. */
  emailSender?: EmailSender;
  /** Origem pública do sistema para o link do e-mail (ex.: https://sistema.scitecjr.com). */
  emailBaseUrl?: string;
  /**
   * Agenda o envio de e-mails para DEPOIS da resposta. Padrão: dispara sem esperar (fire-and-forget).
   * O agendador nunca deve lançar; mesmo assim o serviço o protege com try/catch.
   */
  afterResponse?: (task: () => Promise<unknown>) => void;
}

export const prismaLookups: ServiceLookups = {
  async projectStages(tx, projectId) {
    const rows = await tx.projectStage.findMany({
      where: { projectId },
      orderBy: { order: 'asc' },
      select: {
        id: true,
        order: true,
        status: true,
        dueDateCurrent: true,
        plannedSize: true,
        deliverable: true,
        unit: { select: { code: true, name: true } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      order: r.order,
      status: r.status,
      dueDate: r.dueDateCurrent,
      plannedSize: r.plannedSize,
      deliverable: r.deliverable,
      unit: r.unit,
    }));
  },
  async stage(tx, projectId, stageId) {
    const s = await tx.projectStage.findFirst({
      where: { id: stageId, projectId },
      select: { id: true, projectId: true, unit: { select: { code: true, name: true } } },
    });
    return s ? { id: s.id, projectId: s.projectId, unit: s.unit } : null;
  },
  async project(tx, projectId) {
    const p = await tx.project.findUnique({
      where: { id: projectId },
      select: { id: true, stages: { select: { unit: { select: { code: true, name: true } } } } },
    });
    return p ? { id: p.id, units: p.stages.map((s) => s.unit) } : null;
  },
  async pendency(tx, projectId, pendencyId) {
    const p = await tx.clientPendency.findFirst({
      where: { id: pendencyId, projectId },
      select: { id: true, projectId: true, stageId: true, stage: { select: { unit: { select: { code: true, name: true } } } } },
    });
    return p ? { id: p.id, projectId: p.projectId, stageId: p.stageId, unit: p.stage.unit } : null;
  },
  async suggestion(tx, projectId, suggestionId) {
    const s = await tx.projectDeadlineSuggestion.findFirst({
      where: { id: suggestionId, projectId },
      select: {
        id: true,
        projectId: true,
        stageId: true,
        stage: { select: { unit: { select: { code: true, name: true } } } },
      },
    });
    return s ? { id: s.id, projectId: s.projectId, stageId: s.stageId, unit: s.stage?.unit ?? null } : null;
  },
  async delegationGrantor(tx, unitCode, delegateId) {
    const d = await tx.managerDelegation.findFirst({
      where: { unit: { code: unitCode }, delegateId, revokedAt: null },
      select: { grantedById: true },
    });
    return d?.grantedById ?? null;
  },
};

export function createDefaultDeps(
  ports: Pick<ExecucaoPorts, 'values' | 'proposalPdfs'>,
  options: Pick<ExecucaoServiceDeps, 'emailSender' | 'emailBaseUrl' | 'afterResponse'> = {},
): ExecucaoServiceDeps {
  return {
    ...options,
    loadRecipientsSnapshot: async (tx) => (await loadOrgSnapshot(tx)).snapshot,
    db: prisma,
    transaction: (fn) => repository.runInTransaction(fn),
    loadActorOrg: loadActorOrgForUnits,
    loadAuthorities: (codes, db) => loadUnitAuthorities(codes, db),
    repo: repository,
    lookups: prismaLookups,
    ports,
    now: () => new Date(),
  };
}

// ── Entradas ───────────────────────────────────────────────────────────────────────────────────

export interface CompleteStageInput {
  note: string;
  link?: string | null;
}
export interface ProjectCompletionInput {
  note?: string | null;
  link?: string | null;
}
export interface DeadlineSuggestionRequest {
  /** null = prazo geral do Projeto. */
  stageId: string | null;
  proposedDueDate?: Date | null;
  proposedDeliverable?: string | null;
  reason: string;
}

// ── Serviço ────────────────────────────────────────────────────────────────────────────────────

const EMPTY_SNAPSHOT: OrgSnapshot = { roles: [], unitSuperior: {}, roleHolders: {}, managers: {}, delegations: [] };

const sameTime = (a: Date, b: Date) => a.getTime() === b.getTime();

/**
 * Unidades afetadas por uma alteração do plano: etapa criada, removida ou que mudou de unidade, ordem, prazo,
 * tamanho ou entrega (a unidade antiga e a nova). Sem mudança real, lista vazia (nada a avisar).
 */
export function affectedUnits(before: readonly StageSnapshot[], after: readonly StageSnapshot[]): string[] {
  const out = new Set<string>();
  const beforeById = new Map(before.map((s) => [s.id, s]));
  const afterById = new Map(after.map((s) => [s.id, s]));
  for (const b of before) {
    const a = afterById.get(b.id);
    if (!a) {
      out.add(b.unit.code);
      continue;
    }
    const changed =
      a.unit.code !== b.unit.code ||
      a.order !== b.order ||
      a.plannedSize !== b.plannedSize ||
      a.deliverable !== b.deliverable ||
      !sameTime(a.dueDate, b.dueDate);
    if (changed) {
      out.add(b.unit.code);
      out.add(a.unit.code);
    }
  }
  for (const a of after) if (!beforeById.has(a.id)) out.add(a.unit.code);
  return [...out];
}

export function createExecucaoService(deps: ExecucaoServiceDeps) {
  const { repo, lookups } = deps;

  /** Executa `fn` numa transação, convertendo erros do repositório em erros HTTP. */
  async function atomically<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await deps.transaction(fn);
    } catch (error) {
      throw mapExecucaoError(error);
    }
  }

  function requireActive(actor: Actor): void {
    if (!isActive(actor)) throw forbidden();
  }

  // ── Notificações (R9.3-R9.9) ──────────────────────────────────────────────────────────────

  interface PlannedNotification {
    ctx: RecipientContext;
    title: string;
  }

  /**
   * Resolve os destinatários e grava as Notificacao_Interna NO `tx` do evento. O autor nunca é notificado;
   * uma pessoa recebe no máximo um aviso por ação (vale o primeiro da lista). Qualquer falha propaga e
   * reverte a ação inteira (fail-closed, sem estado parcial).
   */
  async function notifyEvents(
    tx: Tx,
    actorId: string,
    projectId: string,
    planned: readonly PlannedNotification[],
  ): Promise<void> {
    if (planned.length === 0) return;
    // TEAM_CONFIRMED não depende da hierarquia: evita a leitura.
    const needsOrg = planned.some((p) => p.ctx.event !== 'TEAM_CONFIRMED');
    const snapshot = needsOrg ? await deps.loadRecipientsSnapshot(tx) : EMPTY_SNAPSHOT;
    const seen = new Set<string>([actorId]);
    const inputs: NotificationInput[] = [];
    for (const p of planned) {
      for (const userId of resolveRecipients(snapshot, p.ctx, actorId)) {
        if (seen.has(userId)) continue;
        seen.add(userId);
        inputs.push({ userId, type: p.ctx.event, title: p.title, projectId });
      }
    }
    await recordNotifications(tx as unknown as NotifyDb, inputs);
  }

  /** Depois do commit: tenta os e-mails pendentes. Nunca lança e nunca altera o resultado da ação (R9.6). */
  function scheduleEmailFlush(): void {
    try {
      const sender = deps.emailSender ?? NoopEmailSender;
      const task = () =>
        flushPendingEmails(sender, undefined, { db: deps.db as unknown as NotifyDb, baseUrl: deps.emailBaseUrl }).catch(
          () => undefined,
        );
      const schedule = deps.afterResponse ?? ((t: () => Promise<unknown>) => void t());
      schedule(task);
    } catch {
      // Falha ao agendar o e-mail não afeta a ação já confirmada.
    }
  }

  /** Agenda o envio só depois que a transação confirmou (a promessa resolveu). */
  function thenFlushEmails<T>(done: Promise<T>): Promise<T> {
    return done.then((result) => {
      scheduleEmailFlush();
      return result;
    });
  }

  /** Ator com hierarquia lida AGORA, no `tx`, escopada às unidades da ação. Fail-closed (503). */
  function orgFor(tx: Tx, actor: Actor, unitCodes: readonly string[]) {
    return deps.loadActorOrg(tx, actor, [...new Set(unitCodes)], { projectAuthority: true });
  }

  /** Nega por permissão: 409 se a unidade está sem ninguém para agir, 403 nos demais casos. */
  async function denyForUnit(tx: Tx, unit: { code: string; name: string }): Promise<never> {
    const authority = (await deps.loadAuthorities([unit.code], tx))[unit.code];
    if (authority?.status === 'UNMANAGED') throw noManagerAvailable(unit);
    throw forbidden();
  }

  /** Autor e capacidade (oficial, cobertura, delegação) a partir da sessão e da hierarquia recarregada. */
  async function engineActor(tx: Tx, actor: Actor & { org: unknown }, unitCode: string | null): Promise<EngineActor> {
    const capacity = (unitCode ? actingCapacity(actor as Person, unitCode) : null) ?? 'OFFICIAL';
    const delegatedById =
      capacity === 'DELEGATION' && unitCode ? await lookups.delegationGrantor(tx, unitCode, actor.id) : null;
    return { id: actor.id, name: actor.name, capacity, delegatedById };
  }

  async function stageOrNotFound(tx: Tx, projectId: string, stageId: string): Promise<StageContext> {
    const stage = await lookups.stage(tx, projectId, stageId);
    if (!stage) throw notFound('Etapa não encontrada neste projeto.');
    return stage;
  }

  async function projectOrNotFound(tx: Tx, projectId: string): Promise<ProjectContext> {
    const project = await lookups.project(tx, projectId);
    if (!project) throw notFound('Projeto não encontrado.');
    return project;
  }

  /** Ação de gerência da unidade da etapa (equipe, iniciar, concluir). */
  async function asStageManager<T>(
    actor: Actor,
    projectId: string,
    stageId: string,
    run: (tx: Tx, stage: StageContext, who: EngineActor) => Promise<T>,
  ): Promise<T> {
    requireActive(actor);
    return atomically(async (tx) => {
      const stage = await stageOrNotFound(tx, projectId, stageId);
      const withOrg = await orgFor(tx, actor, [stage.unit.code]);
      if (!canActOnStage(withOrg, stage.unit.code)) return denyForUnit(tx, stage.unit);
      return run(tx, stage, await engineActor(tx, withOrg, stage.unit.code));
    });
  }

  /** Ação exclusiva do titular do Papel_Diretoria_de_Projetos. */
  async function asProjectDirector<T>(
    actor: Actor,
    projectId: string,
    run: (tx: Tx, project: ProjectContext, who: EngineActor) => Promise<T>,
  ): Promise<T> {
    requireActive(actor);
    return atomically(async (tx) => {
      const project = await projectOrNotFound(tx, projectId);
      const withOrg = await orgFor(tx, actor, []);
      if (!isProjectDirector(withOrg)) throw forbidden();
      return run(tx, project, await engineActor(tx, withOrg, null));
    });
  }

  return {
    // ── Etapas ──────────────────────────────────────────────────────────────────────────────

    confirmStageTeam(actor: Actor, projectId: string, stageId: string, userIds: readonly string[]) {
      return thenFlushEmails(
        asStageManager(actor, projectId, stageId, async (tx, stage, who) => {
          const result = await repo.confirmStageTeam(tx, stageId, userIds, who, deps.now());
          await notifyEvents(tx, actor.id, projectId, [
            {
              ctx: { event: 'TEAM_CONFIRMED', teamUserIds: [...new Set(userIds)] },
              title: `Você foi incluído(a) na equipe da etapa ${stage.unit.name}`,
            },
          ]);
          return result;
        }),
      );
    },

    startStage(actor: Actor, projectId: string, stageId: string) {
      return asStageManager(actor, projectId, stageId, (tx, _stage, who) =>
        repo.startStage(tx, stageId, who, deps.now()),
      );
    },

    completeStage(actor: Actor, projectId: string, stageId: string, input: CompleteStageInput) {
      if (isBlank(input.note)) throw blankText('a nota de conclusão da etapa');
      return thenFlushEmails(
        asStageManager(actor, projectId, stageId, async (tx, stage, who) => {
          const before = await lookups.projectStages(tx, projectId);
          const result = await repo.completeStage(tx, stageId, input.note, input.link, who, deps.now());
          const after = await lookups.projectStages(tx, projectId);
          const wasReleased = new Set(before.filter((s) => s.status === 'LIBERADA').map((s) => s.id));
          const next = after.find((s) => s.status === 'LIBERADA' && !wasReleased.has(s.id)) ?? null;
          const planned: PlannedNotification[] = [];
          // Quem gerencia a unidade seguinte recebe um único aviso: o de liberação (o de conclusão iria ao mesmo
          // destinatário). A Diretoria recebe o de conclusão.
          if (next) {
            planned.push({
              ctx: { event: 'STAGE_RELEASED', unitCode: next.unit.code },
              title: `Etapa liberada para ${next.unit.name}`,
            });
          }
          planned.push({
            ctx: { event: 'STAGE_COMPLETED', nextUnitCode: next?.unit.code ?? null },
            title: `Etapa concluída: ${stage.unit.name}`,
          });
          await notifyEvents(tx, actor.id, projectId, planned);
          return result;
        }),
      );
    },

    reopenLastCompletedStage(actor: Actor, projectId: string, stageId: string, justification: string) {
      if (isBlank(justification)) throw blankText('a justificativa da reabertura');
      return asProjectDirector(actor, projectId, async (tx, _project, who) => {
        await stageOrNotFound(tx, projectId, stageId);
        return repo.reopenLastCompletedStage(tx, projectId, stageId, justification, who, deps.now());
      });
    },

    // ── Plano ───────────────────────────────────────────────────────────────────────────────

    changeFuturePlan(actor: Actor, projectId: string, futureStages: readonly repository.FuturePlanChange[]) {
      return thenFlushEmails(
        asProjectDirector(actor, projectId, async (tx, _project, who) => {
          for (const f of futureStages) {
            if (f.stageId) await stageOrNotFound(tx, projectId, f.stageId);
          }
          const before = await lookups.projectStages(tx, projectId);
          const result = await repo.changeFuturePlan(tx, projectId, futureStages, who, deps.now());
          const after = await lookups.projectStages(tx, projectId);
          const affectedUnitCodes = affectedUnits(before, after);
          if (affectedUnitCodes.length > 0) {
            await notifyEvents(tx, actor.id, projectId, [
              {
                ctx: { event: 'FUTURE_STAGES_CHANGED', affectedUnitCodes },
                title: 'As etapas futuras do projeto foram alteradas',
              },
            ]);
          }
          return result;
        }),
      );
    },

    // ── Sugestões de prazo ──────────────────────────────────────────────────────────────────

    recordDeadlineSuggestion(actor: Actor, projectId: string, input: DeadlineSuggestionRequest) {
      if (isBlank(input.reason)) throw blankText('o motivo da sugestão');
      requireActive(actor);
      const notifySuggestion = (tx: Tx) =>
        notifyEvents(tx, actor.id, projectId, [
          { ctx: { event: 'DEADLINE_SUGGESTED' }, title: 'Nova sugestão de prazo registrada' },
        ]);
      return thenFlushEmails(atomically(async (tx) => {
        const project = await projectOrNotFound(tx, projectId);
        const { stageId } = input;
        const payload = {
          stageId,
          proposedDueDate: input.proposedDueDate,
          proposedDeliverable: input.proposedDeliverable,
          reason: input.reason,
        };
        if (stageId !== null) {
          const stage = await stageOrNotFound(tx, projectId, stageId);
          const withOrg = await orgFor(tx, actor, [stage.unit.code]);
          if (!canActOnStage(withOrg, stage.unit.code)) return denyForUnit(tx, stage.unit);
          const who = await engineActor(tx, withOrg, stage.unit.code);
          const created = await repo.recordDeadlineSuggestion(tx, projectId, payload, who, deps.now());
          await notifySuggestion(tx);
          return created;
        }
        // Prazo geral: gerente de ALGUMA unidade participante.
        const codes = project.units.map((u) => u.code);
        const withOrg = await orgFor(tx, actor, codes);
        if (!codes.some((c) => canActOnStage(withOrg, c))) throw forbidden();
        const managed = managerUnitCodes(withOrg);
        const unitCode = codes.find((c) => managed.has(c)) ?? null;
        const who = await engineActor(tx, withOrg, unitCode);
        const created = await repo.recordDeadlineSuggestion(tx, projectId, payload, who, deps.now());
        await notifySuggestion(tx);
        return created;
      }));
    },

    decideDeadlineSuggestion(
      actor: Actor,
      projectId: string,
      suggestionId: string,
      decision: { approve: boolean; reason?: string | null },
      /** Etapa da URL (rota com etapa). Se informada, deve ser a da sugestão; senão 404 antes de qualquer permissão. */
      stageId?: string,
    ) {
      if (!decision.approve && isBlank(decision.reason)) throw blankText('o motivo da recusa');
      if (stageId !== undefined) {
        requireActive(actor);
        return atomically(async (tx) => {
          await projectOrNotFound(tx, projectId);
          const found = await lookups.suggestion(tx, projectId, suggestionId);
          if (!found || found.stageId !== stageId) throw notFound('Sugestão não encontrada neste projeto.');
          const withOrg = await orgFor(tx, actor, []);
          if (!isProjectDirector(withOrg)) throw forbidden();
          const who = await engineActor(tx, withOrg, null);
          return repo.decideDeadlineSuggestion(tx, suggestionId, decision, who, deps.now());
        });
      }
      return asProjectDirector(actor, projectId, async (tx, _project, who) => {
        const suggestion = await lookups.suggestion(tx, projectId, suggestionId);
        if (!suggestion) throw notFound('Sugestão não encontrada neste projeto.');
        return repo.decideDeadlineSuggestion(tx, suggestionId, decision, who, deps.now());
      });
    },

    // ── Pendências do cliente ───────────────────────────────────────────────────────────────

    openClientPendency(actor: Actor, projectId: string, stageId: string, reason: string) {
      if (isBlank(reason)) throw blankText('o motivo da pendência');
      requireActive(actor);
      return atomically(async (tx) => {
        const stage = await stageOrNotFound(tx, projectId, stageId);
        const withOrg = await orgFor(tx, actor, [stage.unit.code]);
        if (!canHandleClientPendency(withOrg, stage.unit.code)) return denyForUnit(tx, stage.unit);
        const who = await engineActor(tx, withOrg, stage.unit.code);
        return repo.openClientPendency(tx, stageId, reason, who, deps.now());
      });
    },

    endClientPendency(actor: Actor, projectId: string, pendencyId: string, stageId?: string) {
      requireActive(actor);
      return atomically(async (tx) => {
        const pendency = await lookups.pendency(tx, projectId, pendencyId);
        if (!pendency || (stageId !== undefined && pendency.stageId !== stageId)) {
          throw notFound('Pendência não encontrada neste projeto.');
        }
        const withOrg = await orgFor(tx, actor, [pendency.unit.code]);
        if (!canHandleClientPendency(withOrg, pendency.unit.code)) return denyForUnit(tx, pendency.unit);
        const who = await engineActor(tx, withOrg, pendency.unit.code);
        return repo.endClientPendency(tx, pendencyId, who, deps.now());
      });
    },

    // ── Projeto ─────────────────────────────────────────────────────────────────────────────

    completeProject(actor: Actor, projectId: string, input: ProjectCompletionInput): Promise<EngineProject> {
      if (isBlank(input.note) && isBlank(input.link)) throw blankText('a nota ou o link da entrega final');
      return asProjectDirector(actor, projectId, (tx, _project, who) =>
        repo.completeProject(tx, { values: deps.ports.values }, projectId, input.note, input.link, who, deps.now()),
      );
    },

    cancelProject(actor: Actor, projectId: string, reason: string): Promise<EngineProject> {
      if (isBlank(reason)) throw blankText('a justificativa do cancelamento');
      return asProjectDirector(actor, projectId, (tx, _project, who) =>
        repo.cancelProjectExecution(tx, projectId, reason, who, deps.now()),
      );
    },

    // ── Leitura ─────────────────────────────────────────────────────────────────────────────

    /** Resumos de todos os projetos (todo membro ativo). */
    async listProjects(actor: Actor): Promise<ProjectSummaryDTO[]> {
      requireActive(actor);
      try {
        return await repo.listProjects(actor, deps.ports, deps.now(), deps.db);
      } catch (error) {
        throw mapExecucaoError(error);
      }
    },

    /** Resumo de um projeto (todo membro ativo); 404 se não existe. */
    async getProjectSummary(actor: Actor, projectId: string): Promise<ProjectSummaryDTO> {
      requireActive(actor);
      try {
        const summary = await repo.getProjectSummary(projectId, actor, deps.ports, deps.now(), deps.db);
        if (!summary) throw notFound('Projeto não encontrado.');
        return summary;
      } catch (error) {
        throw mapExecucaoError(error);
      }
    },

    /**
     * Resumo + Detalhe_Operacional. A hierarquia das unidades participantes é lida na hora (fail-closed,
     * inclusive para Presidência/Vice, D-40). Sem acesso ao detalhe: 403 sem nenhum campo do detalhe (R8.5).
     */
    async getProjectDetail(actor: Actor, projectId: string): Promise<ProjectViews & { detail: NonNullable<ProjectViews['detail']> }> {
      requireActive(actor);
      try {
        const project = await lookups.project(deps.db, projectId);
        if (!project) throw notFound('Projeto não encontrado.');
        const withOrg = await orgFor(deps.db, actor, project.units.map((u) => u.code));
        const views = await repo.getProjectDetail(projectId, withOrg, deps.ports, deps.now(), deps.db);
        if (!views) throw notFound('Projeto não encontrado.');
        if (!views.detail) throw forbidden();
        return { summary: views.summary, detail: views.detail };
      } catch (error) {
        throw mapExecucaoError(error);
      }
    },
  };
}

export type ExecucaoService = ReturnType<typeof createExecucaoService>;
