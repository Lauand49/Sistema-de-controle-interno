import 'server-only';

/**
 * Repositório do Projeto: ESCRITA (tarefa 6.2) e LEITURA (tarefa 6.3, seção "Leitura" no fim do arquivo).
 *
 * Padrão: carrega o Projeto como `EngineProject`, aplica a função pura de `project-engine.ts`, e grava o
 * estado novo e os eventos devolvidos, sem acrescentar regra de negócio. Nenhuma função abre transação
 * sozinha: todas recebem `tx` (cliente de transação injetado; testável com dublê). Quem chama envolve em
 * `runInTransaction`. Um erro lançado aqui reverte a transação inteira.
 *
 * Concorrência otimista: cada gravação usa `updateMany` com o estado esperado (lido no início) na cláusula
 * `where` e exige `count === 1`; senão lança `CONCURRENT_MODIFICATION`. O Projeto é guardado pelo `status`; cada
 * etapa gravada (inclusive quando só a equipe muda) é guardada por `status` + `actualSize`, de modo que confirmar a
 * equipe de uma etapa que outra pessoa acabou de iniciar falha com `CONCURRENT_MODIFICATION`.
 *
 * Criação concorrente para o mesmo Card: a gravação roda sob um SAVEPOINT; se o índice único parcial
 * `Project_one_open_per_card` barrar (P2002), volta ao savepoint (no Postgres um erro aborta a transação inteira
 * sem isso) e devolve o Projeto vencedor, sem criar nada (idempotência, R1.2/R1.3).
 *
 * `changeFuturePlan` com troca de unidades entre etapas existentes: `persist` grava em ordem que não colide com
 * `@@unique([projectId, unitId])` (remoções, depois as etapas que mantêm a unidade, depois as que trocam, em
 * ordem topológica, e por fim as novas). Em ciclo (A<->B) estaciona uma etapa numa unidade livre do banco.
 *
 * Códigos de erro para o futuro service (ExecucaoError.code; os de regra de negócio viram 4xx):
 * - `FINAL_VALUE_REQUIRED` (completeProject sem Valor_Final_Negociado válido no Card): 422, "preencha o valor final".
 * - `CONCURRENT_MODIFICATION`: 409, "atualize a página e tente de novo".
 * - `PLAN_UNIT_SWAP_UNSUPPORTED`: 422 (troca cíclica de unidades sem nenhuma unidade livre no banco; caso extremo).
 * - `STAGE_HAS_HISTORY` (changeFuturePlan remove etapa futura com pendência do cliente, sugestão de prazo ou evento
 *   com `metadata.stageId` da etapa, inclusive `STAGE_RELEASED` e `STAGE_RELEASE_REVERTED`): 409, nada é apagado.
 * - os demais seguem o mapeamento já previsto (`EngineErrorCode`, `PROJECT_NOT_FOUND` 404, etc.).
 *
 * Requisitos 1.1-1.3, 1.6-1.9, 2.5, 2.6, 2.8, 3.3-3.6, 3.8, 3.10, 4.5, 4.17, 5.1, 5.3, 5.5, 5.6, 6.2, 6.4, 6.5, 7.1.
 */

import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { CardValueReader, PlanReader, ProposalPdfReader } from '@/lib/execucao/ports';
import { buildProjectViews, type RawProject } from '@/lib/execucao/views';
import type { PersonBriefDTO, ProjectSummaryDTO, ProjectViews } from '@/lib/execucao/types';
import { loadUnitAuthorities } from '@/lib/org/load';
import type { UnitAuthority } from '@/lib/org/types';
import {
  canViewProjectDetail,
  canViewProjectSummary,
  personTitle,
  type Person,
  type SectorLink,
} from '@/lib/permissions';
import { formatBRL } from '@/lib/ui/format';
import {
  applySuggestion,
  cancelProject,
  changeFuturePlan as engineChangeFuturePlan,
  completeProject as engineCompleteProject,
  completeStage as engineCompleteStage,
  confirmStageTeam as engineConfirmStageTeam,
  decideProjectCreation,
  reopenLastCompletedStage as engineReopenLastCompletedStage,
  startStage as engineStartStage,
  type EngineActor,
  type EngineErrorCode,
  type EngineEvent,
  type EngineProject,
  type EngineResult,
  type EngineStage,
  type EngineSuggestion,
  type FuturePlanStageInput,
} from '@/lib/execucao/project-engine';

export type Tx = Prisma.TransactionClient;

export type RepositoryErrorCode =
  | EngineErrorCode
  | 'PROJECT_NOT_FOUND'
  | 'SUGGESTION_NOT_FOUND'
  | 'PENDENCY_NOT_FOUND'
  | 'PENDENCY_NOT_OPEN'
  | 'NO_CONFIRMED_PLAN'
  | 'UNIT_NOT_FOUND'
  | 'MEMBER_NOT_ACTIVE'
  | 'CONCURRENT_MODIFICATION'
  | 'PLAN_UNIT_SWAP_UNSUPPORTED'
  | 'STAGE_HAS_HISTORY'
  | 'REVERSAL_BLOCKED_IN_PROGRESS'
  | 'REVERSAL_BLOCKED_COMPLETED';

export class ExecucaoError extends Error {
  constructor(
    public readonly code: RepositoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ExecucaoError';
  }
}

/** Abre a transação do Prisma; a única ligação deste módulo com o cliente global. */
export function runInTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn);
}

// ── Carga e gravação ───────────────────────────────────────────────────────────────────────────

const projectInclude = {
  stages: { orderBy: { order: 'asc' as const }, include: { team: true } },
} satisfies Prisma.ProjectInclude;

type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

function toEngineProject(row: ProjectRow): EngineProject {
  return {
    id: row.id,
    cardId: row.cardId,
    status: row.status,
    generalDueDateOriginal: row.generalDueDateOriginal,
    generalDueDateCurrent: row.generalDueDateCurrent,
    completedAt: row.completedAt,
    completedById: row.completedById,
    completionNote: row.completionNote,
    completionLink: row.completionLink,
    completedValue: row.completedValue === null ? null : row.completedValue.toFixed(2),
    cancelledAt: row.cancelledAt,
    cancelledById: row.cancelledById,
    cancelReason: row.cancelReason,
    cancelledByReversal: row.cancelledByReversal,
    stages: row.stages.map((s) => ({
      id: s.id,
      unitId: s.unitId,
      order: s.order,
      status: s.status,
      releasedAt: s.releasedAt,
      plannedSize: s.plannedSize,
      actualSize: s.actualSize,
      dueDateOriginal: s.dueDateOriginal,
      dueDateCurrent: s.dueDateCurrent,
      deliverable: s.deliverable,
      startedAt: s.startedAt,
      startedById: s.startedById,
      completedAt: s.completedAt,
      completedById: s.completedById,
      completionNote: s.completionNote,
      completionLink: s.completionLink,
      reopenedAt: s.reopenedAt,
      reopenJustification: s.reopenJustification,
      team: s.team.map((m) => m.userId),
    })),
  };
}

async function loadProject(tx: Tx, projectId: string): Promise<EngineProject> {
  const row = await tx.project.findUnique({ where: { id: projectId }, include: projectInclude });
  if (!row) throw new ExecucaoError('PROJECT_NOT_FOUND', 'Projeto não encontrado.');
  return toEngineProject(row);
}

async function loadProjectByStage(tx: Tx, stageId: string): Promise<EngineProject> {
  const stage = await tx.projectStage.findUnique({ where: { id: stageId }, select: { projectId: true } });
  if (!stage) throw new ExecucaoError('STAGE_NOT_FOUND', 'Etapa não encontrada.');
  return loadProject(tx, stage.projectId);
}

function unwrap(result: EngineResult): Extract<EngineResult, { ok: true }> {
  if (!result.ok) throw new ExecucaoError(result.code, result.message);
  return result;
}

const sameTime = (a: Date | null, b: Date | null) => (a === null || b === null ? a === b : a.getTime() === b.getTime());

function stageFields(s: EngineStage) {
  return {
    unitId: s.unitId,
    order: s.order,
    status: s.status,
    releasedAt: s.releasedAt,
    plannedSize: s.plannedSize,
    actualSize: s.actualSize,
    dueDateOriginal: s.dueDateOriginal,
    dueDateCurrent: s.dueDateCurrent,
    deliverable: s.deliverable,
    startedAt: s.startedAt,
    startedById: s.startedById,
    completedAt: s.completedAt,
    completedById: s.completedById,
    completionNote: s.completionNote,
    completionLink: s.completionLink,
    reopenedAt: s.reopenedAt,
    reopenJustification: s.reopenJustification,
  };
}

function stageChanged(a: EngineStage, b: EngineStage): boolean {
  const fa = stageFields(a);
  const fb = stageFields(b);
  return (Object.keys(fa) as (keyof typeof fa)[]).some((k) => {
    const x = fa[k];
    const y = fb[k];
    return x instanceof Date || y instanceof Date
      ? !sameTime(x as Date | null, y as Date | null)
      : x !== y;
  });
}

const sameTeam = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

function concurrent(): ExecucaoError {
  return new ExecucaoError(
    'CONCURRENT_MODIFICATION',
    'O projeto foi alterado por outra pessoa. Atualize a página e tente de novo.',
  );
}

async function writeEvents(tx: Tx, projectId: string, events: readonly EngineEvent[]): Promise<void> {
  if (events.length === 0) return;
  await tx.projectEvent.createMany({
    data: events.map((e) => ({
      projectId,
      type: e.type,
      description: e.description,
      metadata: JSON.parse(JSON.stringify(e.metadata)) as Prisma.InputJsonValue,
      actorId: e.actorId,
      actorNameSnapshot: e.actorNameSnapshot,
      createdAt: e.createdAt,
    })),
  });
}

/** Grava a diferença entre `before` e `after` com guardas otimistas e grava os eventos. */
async function persist(
  tx: Tx,
  before: EngineProject,
  after: EngineProject,
  events: readonly EngineEvent[],
): Promise<void> {
  const p = await tx.project.updateMany({
    where: { id: before.id, status: before.status },
    data: {
      status: after.status,
      generalDueDateCurrent: after.generalDueDateCurrent,
      completedAt: after.completedAt,
      completedById: after.completedById,
      completionNote: after.completionNote,
      completionLink: after.completionLink,
      completedValue: after.completedValue,
      cancelledAt: after.cancelledAt,
      cancelledById: after.cancelledById,
      cancelReason: after.cancelReason,
      cancelledByReversal: after.cancelledByReversal,
    },
  });
  if (p.count !== 1) throw concurrent();

  const beforeById = new Map(before.stages.map((s) => [s.id, s]));
  const afterIds = new Set(after.stages.map((s) => s.id));

  const removed = before.stages.filter((s) => !afterIds.has(s.id)).map((s) => s.id);
  if (removed.length > 0) {
    const r = await tx.projectStage.deleteMany({
      where: { id: { in: removed }, projectId: before.id, status: { in: ['PENDENTE', 'LIBERADA'] } },
    });
    if (r.count !== removed.length) throw concurrent();
  }

  /**
   * Guarda otimista da etapa: o status E o tamanho real lidos no início precisam continuar iguais. Assim uma
   * confirmação de equipe feita com a etapa já iniciada (ou já confirmada por outra pessoa) falha em vez de
   * trocar a equipe. Vale também quando o motor não mudou nenhum campo da etapa (ex.: equipe 2 → 2 pessoas).
   */
  const guardedUpdate = async (s: EngineStage, old: EngineStage, data: Prisma.ProjectStageUncheckedUpdateManyInput) => {
    const r = await tx.projectStage.updateMany({
      where: { id: s.id, projectId: before.id, status: old.status, actualSize: old.actualSize },
      data,
    });
    if (r.count !== 1) throw concurrent();
  };

  const writeTeam = async (s: EngineStage, old: EngineStage) => {
    if (sameTeam(old.team, s.team)) return;
    await tx.projectStageMember.deleteMany({ where: { stageId: s.id } });
    if (s.team.length > 0) {
      await tx.projectStageMember.createMany({ data: s.team.map((userId) => ({ stageId: s.id, userId })) });
    }
  };

  // 1) Etapas existentes que mantêm a unidade: nenhuma colisão possível em @@unique([projectId, unitId]).
  const movers: { s: EngineStage; old: EngineStage }[] = [];
  for (const s of after.stages) {
    const old = beforeById.get(s.id);
    if (!old) continue;
    if (old.unitId !== s.unitId) {
      movers.push({ s, old });
      continue;
    }
    if (stageChanged(old, s) || !sameTeam(old.team, s.team)) await guardedUpdate(s, old, stageFields(s));
    await writeTeam(s, old);
  }

  // 2) Etapas que trocam de unidade. O índice único é verificado a cada linha, então a ordem importa: uma etapa só
  //    assume a unidade quando a que a ocupava já saiu (removida ou movida). Em ciclo (troca A<->B, rodízio),
  //    uma das etapas é "estacionada" numa unidade livre do banco para destravar o resto, na mesma transação.
  if (movers.length > 0) {
    const occupied = new Map<string, string>(); // unitId -> stageId que a ocupa agora
    for (const s of before.stages) if (afterIds.has(s.id)) occupied.set(s.unitId, s.id);

    const parked = new Set<string>();
    let pending = movers;
    while (pending.length > 0) {
      const ready = pending.find((m) => !occupied.has(m.s.unitId));
      if (ready) {
        const { s, old } = ready;
        await guardedUpdate(s, old, stageFields(s));
        await writeTeam(s, old);
        if (occupied.get(old.unitId) === s.id) occupied.delete(old.unitId);
        if (parked.has(s.id)) parked.delete(s.id);
        occupied.set(s.unitId, s.id);
        pending = pending.filter((m) => m !== ready);
        continue;
      }
      // Ciclo: estaciona a primeira etapa pendente que ainda está na unidade original.
      const victim = pending.find((m) => !parked.has(m.s.id));
      const usedUnitIds = new Set<string>([...before.stages.map((s) => s.unitId), ...after.stages.map((s) => s.unitId)]);
      const free = victim
        ? await tx.unit.findFirst({ where: { id: { notIn: Array.from(usedUnitIds) } }, select: { id: true } })
        : null;
      if (!victim || !free) {
        throw new ExecucaoError(
          'PLAN_UNIT_SWAP_UNSUPPORTED',
          'Não foi possível reordenar as unidades do plano: a troca entre etapas exige uma unidade livre temporária e todas estão em uso neste projeto.',
        );
      }
      await guardedUpdate(victim.s, victim.old, { unitId: free.id });
      occupied.delete(victim.old.unitId);
      occupied.set(free.id, victim.s.id);
      parked.add(victim.s.id);
      // Daqui em diante a unidade "atual" da etapa no banco é a temporária; ao chegar ao destino ela é liberada.
      victim.old = { ...victim.old, unitId: free.id };
    }
  }

  // 3) Etapas novas, depois que as unidades que elas assumem foram liberadas. Já nascem sem equipe (o motor
  //    garante); equipe só entra por confirmStageTeam.
  for (const s of after.stages) {
    if (beforeById.has(s.id)) continue;
    await tx.projectStage.create({ data: { id: s.id, projectId: before.id, ...stageFields(s) } });
  }

  await writeEvents(tx, before.id, events);
}

async function apply(
  tx: Tx,
  before: EngineProject,
  result: EngineResult,
): Promise<EngineProject> {
  const ok = unwrap(result);
  if (ok.changed) await persist(tx, before, ok.project, ok.events);
  return ok.project;
}

// ── Criação ────────────────────────────────────────────────────────────────────────────────────

/**
 * Cria o Projeto a partir do plano confirmado do Card. Idempotente: se já existe Projeto não cancelado
 * para o Card, devolve-o sem criar nada. Deve ser chamada DENTRO da transação do Fechamento (R1.7).
 */
export async function createProjectFromCardPlan(
  tx: Tx,
  deps: { plans: PlanReader },
  cardId: string,
  closedBy: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const existingRows = await tx.project.findMany({
    where: { cardId, status: { not: 'CANCELADO' } },
    include: projectInclude,
  });
  const existing = existingRows.map(toEngineProject);
  if (existing.length > 0) return existing[0];

  const plan = await deps.plans.readConfirmedPlan(cardId);
  if (!plan) {
    throw new ExecucaoError('NO_CONFIRMED_PLAN', 'O Card não tem um plano de projeto confirmado.');
  }

  const codes = plan.units.map((u) => u.unitCode);
  const units = await tx.unit.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } });
  const idByCode = new Map(units.map((u) => [u.code, u.id]));
  if (codes.some((c) => !idByCode.has(c))) {
    throw new ExecucaoError('UNIT_NOT_FOUND', 'Uma unidade do plano não existe.');
  }

  const decision = decideProjectCreation(
    existing,
    {
      projectId: randomUUID(),
      cardId,
      generalDueDate: plan.generalDueDate,
      stages: plan.units.map((u) => ({
        id: randomUUID(),
        unitId: idByCode.get(u.unitCode)!,
        plannedSize: u.plannedSize,
        dueDate: u.dueDate,
        deliverable: u.deliverable ?? null,
      })),
    },
    closedBy,
    now,
  );
  if (!decision.ok) throw new ExecucaoError(decision.code, decision.message);
  if (decision.action === 'REUSE') return decision.project;

  const p = decision.project;
  // SAVEPOINT: no Postgres, uma violação de índice único aborta a transação inteira ("current transaction is
  // aborted"); só voltando ao savepoint é possível reler o Projeto vencedor na mesma transação.
  await tx.$executeRawUnsafe(`SAVEPOINT ${CREATE_SAVEPOINT}`);
  try {
    await tx.project.create({
      data: {
        id: p.id,
        cardId: p.cardId,
        status: p.status,
        generalDueDateOriginal: p.generalDueDateOriginal,
        generalDueDateCurrent: p.generalDueDateCurrent,
        stages: { create: p.stages.map((s) => ({ id: s.id, ...stageFields(s) })) },
      },
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Perdemos a corrida contra outro fechamento do mesmo Card: devolve o vencedor, sem criar nem gravar eventos.
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${CREATE_SAVEPOINT}`);
    const winners = await tx.project.findMany({
      where: { cardId, status: { not: 'CANCELADO' } },
      include: projectInclude,
    });
    if (winners.length === 0) throw e;
    return toEngineProject(winners[0]);
  }
  await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${CREATE_SAVEPOINT}`);
  await writeEvents(tx, p.id, decision.events);
  return p;
}

const CREATE_SAVEPOINT = 'execucao_create_project';

/** Violação de índice único do Prisma (P2002). O único índice único que pode barrar a criação é o por Card. */
function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'P2002';
}

// ── Equipe, início e conclusão de etapa ────────────────────────────────────────────────────────

/** Só valida que as pessoas são membros ativos (pendência técnica P-7: sem outra restrição de diretório). */
async function assertActiveMembers(tx: Tx, userIds: readonly string[]): Promise<void> {
  const unique = Array.from(new Set(userIds));
  if (unique.length === 0) return; // o motor recusa equipe vazia com STAGE_NEEDS_TEAM
  const found = await tx.user.count({ where: { id: { in: unique }, status: 'ATIVO' } });
  if (found !== unique.length) {
    throw new ExecucaoError('MEMBER_NOT_ACTIVE', 'Selecione apenas pessoas ativas para a equipe.');
  }
}

export async function confirmStageTeam(
  tx: Tx,
  stageId: string,
  userIds: readonly string[],
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProjectByStage(tx, stageId);
  await assertActiveMembers(tx, userIds);
  return apply(tx, before, engineConfirmStageTeam(before, stageId, userIds, actor, now));
}

export async function startStage(
  tx: Tx,
  stageId: string,
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProjectByStage(tx, stageId);
  return apply(tx, before, engineStartStage(before, stageId, actor, now));
}

export async function completeStage(
  tx: Tx,
  stageId: string,
  note: string,
  link: string | null | undefined,
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProjectByStage(tx, stageId);
  return apply(tx, before, engineCompleteStage(before, stageId, note, link, actor, now));
}

export async function reopenLastCompletedStage(
  tx: Tx,
  projectId: string,
  stageId: string,
  justification: string,
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProject(tx, projectId);
  return apply(tx, before, engineReopenLastCompletedStage(before, stageId, justification, actor, now));
}

// ── Plano futuro ───────────────────────────────────────────────────────────────────────────────

export type FuturePlanChange = Omit<FuturePlanStageInput, 'newId'>;

export async function changeFuturePlan(
  tx: Tx,
  projectId: string,
  futureStages: readonly FuturePlanChange[],
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProject(tx, projectId);
  const withIds = futureStages.map((f) => (f.stageId ? f : { ...f, newId: randomUUID() }));
  const result = unwrap(engineChangeFuturePlan(before, withIds, actor, now));

  const keptIds = new Set(result.project.stages.map((s) => s.id));
  const removedIds = before.stages.filter((s) => !keptIds.has(s.id)).map((s) => s.id);
  if (removedIds.length > 0 && (await stagesHaveHistory(tx, before.id, removedIds))) {
    throw new ExecucaoError(
      'STAGE_HAS_HISTORY',
      'Não é possível remover uma etapa que já tem histórico (pendência do cliente, sugestão de prazo ou registro de equipe). Mantenha a etapa no plano.',
    );
  }
  return apply(tx, before, result);
}

/**
 * Há pendência do cliente, sugestão de prazo ou QUALQUER evento (`metadata.stageId`, inclusive STAGE_RELEASED e
 * STAGE_RELEASE_REVERTED) ligado a alguma dessas etapas? Sem exceções: etapa que já foi liberada tem histórico.
 */
async function stagesHaveHistory(tx: Tx, projectId: string, stageIds: readonly string[]): Promise<boolean> {
  const ids = [...stageIds];
  if ((await tx.clientPendency.count({ where: { stageId: { in: ids } } })) > 0) return true;
  if ((await tx.projectDeadlineSuggestion.count({ where: { stageId: { in: ids } } })) > 0) return true;
  const events = await tx.projectEvent.count({
    where: {
      projectId,
      OR: ids.map((id) => ({ metadata: { path: ['stageId'], equals: id } })),
    },
  });
  return events > 0;
}

// ── Sugestões de prazo ─────────────────────────────────────────────────────────────────────────

export interface DeadlineSuggestionInput {
  /** null = prazo geral do Projeto. */
  stageId: string | null;
  proposedDueDate?: Date | null;
  proposedDeliverable?: string | null;
  reason: string;
}

const blank = (s: string | null | undefined) => !s || s.trim().length === 0;

export async function recordDeadlineSuggestion(
  tx: Tx,
  projectId: string,
  input: DeadlineSuggestionInput,
  actor: EngineActor,
  now: Date = new Date(),
) {
  const project = await loadProject(tx, projectId);
  if (project.status === 'CONCLUIDO' || project.status === 'CANCELADO') {
    throw new ExecucaoError('PROJECT_CLOSED', 'O projeto já foi concluído ou cancelado e não aceita esta ação.');
  }
  if (blank(input.reason)) throw new ExecucaoError('BLANK_REQUIRED_TEXT', 'Informe o motivo da sugestão.');
  const hasDue = !!input.proposedDueDate;
  const hasDeliv = !blank(input.proposedDeliverable);
  if (input.stageId === null ? !hasDue : !hasDue && !hasDeliv) {
    throw new ExecucaoError('SUGGESTION_INVALID', 'A sugestão precisa trazer um novo prazo ou uma nova entrega.');
  }
  if (input.stageId !== null) {
    const stage = project.stages.find((s) => s.id === input.stageId);
    if (!stage) throw new ExecucaoError('STAGE_NOT_FOUND', 'Etapa não encontrada neste projeto.');
    if (stage.status === 'CONCLUIDA') throw new ExecucaoError('PLAN_LOCKED', 'A etapa já foi concluída.');
  }

  const suggestion = await tx.projectDeadlineSuggestion.create({
    data: {
      projectId,
      stageId: input.stageId,
      proposedDueDate: input.proposedDueDate ?? null,
      proposedDeliverable: hasDeliv ? input.proposedDeliverable!.trim() : null,
      reason: input.reason.trim(),
      suggestedById: actor.id,
    },
  });
  await writeEvents(tx, projectId, [
    event('DEADLINE_SUGGESTED', 'Sugestão de prazo registrada.', actor, now, {
      suggestionId: suggestion.id,
      stageId: input.stageId,
      proposedDueDate: input.proposedDueDate ?? null,
      reason: input.reason.trim(),
    }),
  ]);
  return suggestion;
}

export async function decideDeadlineSuggestion(
  tx: Tx,
  suggestionId: string,
  decision: { approve: boolean; reason?: string | null },
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const row = await tx.projectDeadlineSuggestion.findUnique({ where: { id: suggestionId } });
  if (!row) throw new ExecucaoError('SUGGESTION_NOT_FOUND', 'Sugestão não encontrada.');
  const before = await loadProject(tx, row.projectId);
  const suggestion: EngineSuggestion = {
    id: row.id,
    stageId: row.stageId,
    proposedDueDate: row.proposedDueDate,
    proposedDeliverable: row.proposedDeliverable,
    status: row.status,
    decidedById: row.decidedById,
    decisionReason: row.decisionReason,
    decidedAt: row.decidedAt,
  };
  const result = applySuggestion(before, suggestion, decision, actor, now);
  if (!result.ok) throw new ExecucaoError(result.code, result.message);

  const upd = await tx.projectDeadlineSuggestion.updateMany({
    where: { id: suggestionId, status: 'PENDENTE' },
    data: {
      status: result.suggestion.status,
      decidedById: result.suggestion.decidedById,
      decisionReason: result.suggestion.decisionReason,
      decidedAt: result.suggestion.decidedAt,
    },
  });
  if (upd.count !== 1) throw concurrent();
  await persist(tx, before, result.project, result.events);
  return result.project;
}

// ── Pendências do cliente ──────────────────────────────────────────────────────────────────────

function event(
  type: string,
  description: string,
  actor: EngineActor,
  now: Date,
  extra: Record<string, unknown>,
): EngineEvent {
  const metadata: EngineEvent['metadata'] = { ...extra, capacity: actor.capacity };
  if (actor.capacity === 'DELEGATION' && actor.delegatedById) metadata.delegatedById = actor.delegatedById;
  return {
    type: type as EngineEvent['type'],
    description,
    metadata,
    actorId: actor.id,
    actorNameSnapshot: actor.name,
    createdAt: now,
  };
}

/** Abre uma pendência do cliente ligada a uma etapa não concluída. O atraso é derivado, nunca gravado. */
export async function openClientPendency(
  tx: Tx,
  stageId: string,
  reason: string,
  actor: EngineActor,
  now: Date = new Date(),
) {
  const project = await loadProjectByStage(tx, stageId);
  if (project.status === 'CONCLUIDO' || project.status === 'CANCELADO') {
    throw new ExecucaoError('PROJECT_CLOSED', 'O projeto já foi concluído ou cancelado e não aceita esta ação.');
  }
  const stage = project.stages.find((s) => s.id === stageId)!;
  if (stage.status === 'CONCLUIDA') throw new ExecucaoError('PLAN_LOCKED', 'A etapa já foi concluída.');
  if (blank(reason)) throw new ExecucaoError('BLANK_REQUIRED_TEXT', 'Informe o motivo da pendência.');

  const pendency = await tx.clientPendency.create({
    data: { projectId: project.id, stageId, reason: reason.trim(), startedAt: now, startedById: actor.id },
  });
  await writeEvents(tx, project.id, [
    event('PENDENCY_STARTED', 'Pendência do cliente aberta.', actor, now, {
      stageId,
      pendencyId: pendency.id,
      reason: reason.trim(),
    }),
  ]);
  return pendency;
}

export async function endClientPendency(
  tx: Tx,
  pendencyId: string,
  actor: EngineActor,
  now: Date = new Date(),
) {
  const row = await tx.clientPendency.findUnique({ where: { id: pendencyId } });
  if (!row) throw new ExecucaoError('PENDENCY_NOT_FOUND', 'Pendência não encontrada.');
  const upd = await tx.clientPendency.updateMany({
    where: { id: pendencyId, endedAt: null },
    data: { endedAt: now, endedById: actor.id },
  });
  if (upd.count !== 1) throw new ExecucaoError('PENDENCY_NOT_OPEN', 'Esta pendência já foi encerrada.');
  await writeEvents(tx, row.projectId, [
    event('PENDENCY_ENDED', 'Pendência do cliente encerrada.', actor, now, {
      stageId: row.stageId,
      pendencyId,
    }),
  ]);
  return { ...row, endedAt: now, endedById: actor.id };
}

// ── Conclusão e cancelamento do Projeto ────────────────────────────────────────────────────────

/** Conclui o Projeto, congelando o Valor_Final_Negociado lido do Card (R6.4) e removendo a equipe. */
export async function completeProject(
  tx: Tx,
  deps: { values: CardValueReader },
  projectId: string,
  note: string | null | undefined,
  link: string | null | undefined,
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProject(tx, projectId);
  const value = before.status === 'CONCLUIDO' ? null : await deps.values.readFinalNegotiatedValue(before.cardId);
  const result = engineCompleteProject(before, note, link, value, actor, now);
  const ok = unwrap(result);
  if (ok.changed) {
    await persist(tx, before, ok.project, ok.events);
    await tx.projectStageMember.deleteMany({ where: { stage: { projectId } } });
  }
  return ok.project;
}

export async function cancelProjectExecution(
  tx: Tx,
  projectId: string,
  reason: string,
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProject(tx, projectId);
  const ok = unwrap(cancelProject(before, reason, actor, now, 'DIRETORIA'));
  if (ok.changed) {
    await persist(tx, before, ok.project, ok.events);
    await tx.projectStageMember.deleteMany({ where: { stage: { projectId } } });
  }
  return ok.project;
}

/**
 * Cancelamento pela reversão do ganho comercial (R7.1-R7.4): só com o Projeto AGUARDANDO_ALOCACAO;
 * EM_ANDAMENTO e CONCLUIDO são recusados; CANCELADO é aceito sem mudar nada.
 */
export async function cancelProjectByCommercialReversal(
  tx: Tx,
  projectId: string,
  actor: EngineActor,
  now: Date = new Date(),
): Promise<EngineProject> {
  const before = await loadProject(tx, projectId);
  if (before.status === 'EM_ANDAMENTO') {
    throw new ExecucaoError(
      'REVERSAL_BLOCKED_IN_PROGRESS',
      'O projeto está em andamento. Cancele a execução primeiro antes de reverter o ganho.',
    );
  }
  if (before.status === 'CONCLUIDO') {
    throw new ExecucaoError('REVERSAL_BLOCKED_COMPLETED', 'O projeto já foi concluído e o ganho não pode ser revertido.');
  }
  const ok = unwrap(
    cancelProject(before, 'Reversão do ganho comercial.', actor, now, 'COMMERCIAL_REVERSAL'),
  );
  if (ok.changed) {
    await persist(tx, before, ok.project, ok.events);
    await tx.projectStageMember.deleteMany({ where: { stage: { projectId } } });
  }
  return ok.project;
}

// ── Leitura (tarefa 6.3; R8.1-R8.4, R8.9-R8.11) ────────────────────────────────────────────────

/** Portas usadas pela leitura. */
export type ReadPorts = { values: CardValueReader; proposalPdfs: ProposalPdfReader };

const readInclude = {
  card: { select: { title: true, description: true } },
  stages: {
    orderBy: { order: 'asc' as const },
    include: {
      unit: { select: { code: true, name: true } },
      team: { include: { user: { select: { id: true, name: true } } } },
    },
  },
  pendencies: {
    orderBy: { startedAt: 'asc' as const },
    include: {
      startedBy: { select: { id: true, name: true } },
      endedBy: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.ProjectInclude;

type ReadRow = Prisma.ProjectGetPayload<{ include: typeof readInclude }>;

/** Texto exibido do Valor_Final_Negociado vigente (nunca o valor original da proposta, R8.11). */
function formatPredictedValue(stored: string | null): string | null {
  const text = stored === null ? '' : formatBRL(stored);
  return text === '' ? null : `R$ ${text}`;
}

/**
 * Valor exibido do Projeto. CONCLUIDO mostra o `completedValue` congelado na conclusão (a porta nem é consultada,
 * então mudanças posteriores no Card não aparecem); os demais mostram o valor atual do Card. Mesmo formato
 * decimal ("1500.00") nos dois casos, que `formatPredictedValue` converte para "R$ 1.500,00".
 */
export async function resolveDisplayedValue(
  row: { status: string; cardId: string; completedValue: { toFixed(digits: number): string } | null },
  values: CardValueReader,
): Promise<string | null> {
  if (row.status === 'CONCLUIDO') return row.completedValue === null ? null : row.completedValue.toFixed(2);
  return values.readFinalNegotiatedValue(row.cardId);
}

const personBrief = (u: { id: string; name: string }): PersonBriefDTO => ({ id: u.id, name: u.name });

/** Fatos de participação usados por `canViewProjectDetail` (equipe ativa só com o Projeto aberto). */
function detailFacts(row: ReadRow) {
  const closed = row.status === 'CONCLUIDO' || row.status === 'CANCELADO';
  return {
    participatingUnitCodes: row.stages.map((s) => s.unit.code),
    activeTeamMemberIds: closed ? [] : row.stages.flatMap((s) => s.team.map((m) => m.userId)),
  };
}

async function readNames(db: Tx, ids: Iterable<string>): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return {};
  const users = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return Object.fromEntries(users.map((u) => [u.id, u.name]));
}

/**
 * Cargo OFICIAL por id (ex.: "Assessor(a) de Mídias", "Vice-presidente"), em duas consultas em lote.
 * Usa `personTitle` sobre uma Person SEM cobertura/delegação (`coveredUnits`/`delegatedUnits` vazios),
 * de modo que o texto nunca leva o rótulo de exercício. A gerência oficial vem de `UnitManagerAssignment`.
 */
async function readOfficialTitles(db: Tx, ids: Iterable<string>): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return {};
  const [users, assignments] = await Promise.all([
    db.user.findMany({
      where: { id: { in: unique } },
      select: {
        id: true,
        status: true,
        cargo: true,
        globalRole: true,
        departmentRole: true,
        department: { select: { code: true } },
        sectorMemberships: { select: { role: true, unit: { select: { code: true, name: true } } } },
      },
    }),
    db.unitManagerAssignment.findMany({
      where: { userId: { in: unique } },
      select: { userId: true, unit: { select: { code: true } } },
    }),
  ]);
  const managed = new Map<string, string[]>();
  for (const a of assignments) managed.set(a.userId, [...(managed.get(a.userId) ?? []), a.unit.code]);

  const out: Record<string, string> = {};
  for (const u of users) {
    const person: Person & { cargo?: string | null } = {
      id: u.id,
      status: u.status,
      globalRole: u.globalRole,
      departmentCode: (u.department?.code ?? null) as Person['departmentCode'],
      departmentRole: u.departmentRole,
      sectors: u.sectorMemberships.map((m) => ({
        code: m.unit.code as SectorLink['code'],
        name: m.unit.name,
        role: m.role,
      })),
      org: {
        roles: [],
        projectAuthority: false,
        managedUnits: managed.get(u.id) ?? [],
        coveredUnits: [],
        delegatedUnits: [],
        appointableUnits: [],
      },
      cargo: u.cargo,
    };
    out[u.id] = personTitle(person);
  }
  return out;
}

function authorityPeople(a: UnitAuthority): string[] {
  if (a.status === 'MANAGED') return [a.managerId];
  if (a.status === 'VACANT') return [...a.delegateIds, ...a.responsibleIds];
  return [];
}

/** Monta os `RawProject` de várias linhas com uma só leitura do snapshot organizacional. */
async function buildRaws(
  db: Tx,
  rows: readonly ReadRow[],
  ports: ReadPorts,
  now: Date,
  withEvents: boolean,
): Promise<RawProject[]> {
  if (rows.length === 0) return [];

  const unitCodes = Array.from(new Set(rows.flatMap((r) => r.stages.map((s) => s.unit.code))));
  const authorities = await loadUnitAuthorities(unitCodes, db);
  const authorityIds = Object.values(authorities).flatMap(authorityPeople);
  const [peopleNames, officialTitles] = await Promise.all([
    readNames(db, authorityIds),
    readOfficialTitles(db, authorityIds),
  ]);

  const authorityRole = await db.orgRole.findFirst({
    where: { isProjectAuthority: true },
    select: { code: true, name: true },
    orderBy: { code: 'asc' },
  });

  const eventsByProject = new Map<string, RawProject['events']>();
  if (withEvents) {
    const events = await db.projectEvent.findMany({
      where: { projectId: { in: rows.map((r) => r.id) } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, projectId: true, type: true, description: true, createdAt: true, actorNameSnapshot: true, metadata: true },
    });
    for (const e of events) {
      const list = eventsByProject.get(e.projectId) ?? [];
      list.push({
        id: e.id,
        type: e.type,
        description: e.description,
        createdAt: e.createdAt,
        actorNameSnapshot: e.actorNameSnapshot,
        metadata: e.metadata,
      });
      eventsByProject.set(e.projectId, list);
    }
  }

  return Promise.all(
    rows.map(async (row): Promise<RawProject> => {
      const [value, pdf] = await Promise.all([
        resolveDisplayedValue(row, ports.values),
        ports.proposalPdfs.readCurrentProposalPdf(row.cardId),
      ]);
      return {
        id: row.id,
        name: row.card.title,
        shortDescription: row.card.description ?? '',
        status: row.status,
        predictedValue: formatPredictedValue(value),
        proposalPdfHref: pdf ? pdf.href : null,
        generalDueDateOriginal: row.generalDueDateOriginal,
        generalDueDateCurrent: row.generalDueDateCurrent,
        responsibleRole: authorityRole,
        stages: row.stages.map((s) => ({
          id: s.id,
          unit: { code: s.unit.code, name: s.unit.name },
          order: s.order,
          status: s.status,
          plannedSize: s.plannedSize,
          actualSize: s.actualSize,
          dueDateOriginal: s.dueDateOriginal,
          dueDateCurrent: s.dueDateCurrent,
          deliverable: s.deliverable,
          team: s.team.map((m) => personBrief(m.user)),
          authority: authorities[s.unit.code],
        })),
        pendencies: row.pendencies.map((p) => ({
          id: p.id,
          stageId: p.stageId,
          reason: p.reason,
          startedAt: p.startedAt,
          startedBy: personBrief(p.startedBy),
          endedAt: p.endedAt,
          endedBy: p.endedBy ? personBrief(p.endedBy) : null,
        })),
        events: eventsByProject.get(row.id) ?? [],
        peopleNames,
        officialTitles,
        now,
      };
    }),
  );
}

/** Resumos de todos os projetos, do mais recente ao mais antigo. Só para Membro_Ativo (R8.1, R8.2). */
export async function listProjects(
  viewer: Person | null | undefined,
  ports: ReadPorts,
  now: Date = new Date(),
  db: Tx = prisma,
): Promise<ProjectSummaryDTO[]> {
  if (!canViewProjectSummary(viewer)) return [];
  const rows = await db.project.findMany({ include: readInclude, orderBy: { createdAt: 'desc' } });
  const raws = await buildRaws(db, rows, ports, now, false);
  return raws.map((raw) => buildProjectViews(raw, false).summary);
}

/** Resumo de um projeto; `null` se não existe ou se quem pede não é Membro_Ativo. */
export async function getProjectSummary(
  projectId: string,
  viewer: Person | null | undefined,
  ports: ReadPorts,
  now: Date = new Date(),
  db: Tx = prisma,
): Promise<ProjectSummaryDTO | null> {
  if (!canViewProjectSummary(viewer)) return null;
  const row = await db.project.findUnique({ where: { id: projectId }, include: readInclude });
  if (!row) return null;
  const [raw] = await buildRaws(db, [row], ports, now, false);
  return buildProjectViews(raw, false).summary;
}

/**
 * Resumo + Detalhe_Operacional de um projeto. O detalhe só vem quando `canViewProjectDetail` (R8.3,
 * decidido aqui, no servidor); sem acesso, `detail` é `null` e nenhuma pessoa, evento ou pendência é lida
 * além do necessário para a decisão. `null` se o projeto não existe ou quem pede não é Membro_Ativo.
 */
export async function getProjectDetail(
  projectId: string,
  viewer: Person | null | undefined,
  ports: ReadPorts,
  now: Date = new Date(),
  db: Tx = prisma,
): Promise<ProjectViews | null> {
  if (!canViewProjectSummary(viewer)) return null;
  const row = await db.project.findUnique({ where: { id: projectId }, include: readInclude });
  if (!row) return null;
  const canDetail = canViewProjectDetail(viewer, detailFacts(row));
  const [raw] = await buildRaws(db, [row], ports, now, canDetail);
  return buildProjectViews(raw, canDetail);
}
