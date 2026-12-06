/**
 * Motor de transições do Projeto (puro: sem Prisma, sem server-only, sem Node).
 *
 * O repositório aplica estas funções sobre objetos simples e grava o estado novo e os eventos devolvidos,
 * sem acrescentar regra. Nenhuma função muda os argumentos: cada uma devolve um estado novo.
 * Requisitos 1.2, 1.3, 1.8, 1.9, 2.4-2.8, 2.12, 2.13, 3.5, 4.15, 4.17, 5.1, 5.2, 5.6, 5.10, 6.2, 6.4, 6.5.
 *
 * Texto "vazio" = vazio ou só espaços.
 */

import { allowedTransitions, type ProjectStatus } from '@/lib/execucao/status';

// ── Tipos ──────────────────────────────────────────────────────────────────────────────────────

export type EngineStageStatus = 'PENDENTE' | 'LIBERADA' | 'INICIADA' | 'CONCLUIDA';
export type EngineCapacity = 'OFFICIAL' | 'COVERAGE' | 'DELEGATION' | 'COMMERCIAL_EDITOR';

export interface EngineActor {
  id: string;
  name: string;
  capacity: EngineCapacity;
  /** Obrigatório de fato quando `capacity` é DELEGATION (quem concedeu a delegação). */
  delegatedById?: string | null;
}

export interface EngineStage {
  id: string;
  unitId: string;
  order: number;
  status: EngineStageStatus;
  releasedAt: Date | null;
  plannedSize: number;
  actualSize: number | null;
  dueDateOriginal: Date;
  dueDateCurrent: Date;
  deliverable: string | null;
  startedAt: Date | null;
  startedById: string | null;
  completedAt: Date | null;
  completedById: string | null;
  completionNote: string | null;
  completionLink: string | null;
  reopenedAt: Date | null;
  reopenJustification: string | null;
  /** ids das pessoas da Equipe_Ativa. */
  team: string[];
}

export interface EngineProject {
  id: string;
  cardId: string;
  status: ProjectStatus;
  generalDueDateOriginal: Date;
  generalDueDateCurrent: Date;
  completedAt: Date | null;
  completedById: string | null;
  completionNote: string | null;
  completionLink: string | null;
  /** Valor_de_Projeto_Concluido congelado (texto decimal). */
  completedValue: string | null;
  cancelledAt: Date | null;
  cancelledById: string | null;
  cancelReason: string | null;
  cancelledByReversal: boolean;
  stages: EngineStage[];
}

export type EngineEventType =
  | 'PROJECT_CREATED'
  | 'STAGE_RELEASED'
  | 'STAGE_RELEASE_REVERTED'
  | 'TEAM_CONFIRMED'
  | 'STAGE_STARTED'
  | 'STAGE_COMPLETED'
  | 'STAGE_REOPENED'
  | 'PLAN_CHANGED'
  | 'DEADLINE_DECIDED'
  | 'PROJECT_COMPLETED'
  | 'PROJECT_CANCELLED'
  | 'COMMERCIAL_REVERSAL';

export interface EngineEvent {
  type: EngineEventType;
  description: string;
  /** Sempre contém `capacity` (e `delegatedById` quando há delegação); `stageId` quando o evento é de uma etapa. */
  metadata: Record<string, unknown> & { capacity: EngineCapacity };
  actorId: string;
  actorNameSnapshot: string;
  createdAt: Date;
}

export type EngineErrorCode =
  | 'STAGE_NOT_FOUND'
  | 'STAGE_NOT_ACTIVE'
  | 'STAGE_NEEDS_TEAM'
  | 'PLAN_LOCKED'
  | 'EMPTY_PLAN'
  | 'DUPLICATE_UNIT'
  | 'NOT_LAST_COMPLETED_STAGE'
  | 'STAGES_PENDING'
  | 'PROJECT_NOT_IN_PROGRESS'
  | 'PROJECT_CLOSED'
  | 'PROJECT_ALREADY_COMPLETED'
  | 'SUGGESTION_ALREADY_DECIDED'
  | 'SUGGESTION_INVALID'
  | 'BLANK_REQUIRED_TEXT'
  /** Concluir exige Valor_Final_Negociado válido (texto decimal, ex.: "1500.00"); service: 422 (regra de negócio). */
  | 'FINAL_VALUE_REQUIRED';

export interface EngineError {
  ok: false;
  code: EngineErrorCode;
  message: string;
}

export interface EngineSuccess {
  ok: true;
  project: EngineProject;
  events: EngineEvent[];
  /** false = chamada idempotente, nada mudou e nenhum evento deve ser gravado. */
  changed: boolean;
}

export type EngineResult = EngineSuccess | EngineError;

// ── Utilitários internos ───────────────────────────────────────────────────────────────────────

const err = (code: EngineErrorCode, message: string): EngineError => ({ ok: false, code, message });

const isBlank = (s: string | null | undefined): boolean => !s || s.trim().length === 0;

function cloneStage(s: EngineStage): EngineStage {
  return { ...s, team: [...s.team] };
}

function cloneProject(p: EngineProject): EngineProject {
  return { ...p, stages: p.stages.map(cloneStage) };
}

const sortedStages = (p: EngineProject): EngineStage[] => [...p.stages].sort((a, b) => a.order - b.order);

function makeEvent(
  type: EngineEventType,
  description: string,
  actor: EngineActor,
  now: Date,
  extra: Record<string, unknown> = {},
): EngineEvent {
  const metadata: EngineEvent['metadata'] = { ...extra, capacity: actor.capacity };
  if (actor.capacity === 'DELEGATION' && actor.delegatedById) metadata.delegatedById = actor.delegatedById;
  return { type, description, metadata, actorId: actor.id, actorNameSnapshot: actor.name, createdAt: now };
}

const isOpen = (status: ProjectStatus) => status === 'AGUARDANDO_ALOCACAO' || status === 'EM_ANDAMENTO';

const projectClosed = () =>
  err('PROJECT_CLOSED', 'O projeto já foi concluído ou cancelado e não aceita esta ação.');

// ── Criação ────────────────────────────────────────────────────────────────────────────────────

export interface PlanStageInput {
  /** id da nova etapa, gerado por quem chama. */
  id: string;
  unitId: string;
  plannedSize: number;
  dueDate: Date;
  deliverable?: string | null;
}

export interface ProjectPlanInput {
  /** id do novo Projeto, gerado por quem chama. */
  projectId: string;
  cardId: string;
  generalDueDate: Date;
  /** Já na ordem de execução; a posição no array define `order` (1, 2, ...). */
  stages: PlanStageInput[];
}

export type CreationDecision =
  | { ok: true; action: 'REUSE'; project: EngineProject; events: EngineEvent[] }
  | { ok: true; action: 'CREATE'; project: EngineProject; events: EngineEvent[] }
  | EngineError;

/** Idempotente: reutiliza o Projeto não cancelado do Card; senão manda criar (R1.2, R1.3, R1.8). */
export function decideProjectCreation(
  existingProjects: readonly EngineProject[],
  plan: ProjectPlanInput,
  actor: EngineActor,
  now: Date,
): CreationDecision {
  const existing = existingProjects.find((p) => p.cardId === plan.cardId && p.status !== 'CANCELADO');
  if (existing) return { ok: true, action: 'REUSE', project: cloneProject(existing), events: [] };

  if (plan.stages.length === 0) return err('EMPTY_PLAN', 'O plano precisa ter ao menos uma unidade.');
  if (new Set(plan.stages.map((s) => s.unitId)).size !== plan.stages.length) {
    return err('DUPLICATE_UNIT', 'Cada unidade pode aparecer só uma vez no plano.');
  }

  const stages: EngineStage[] = plan.stages.map((s, i) => ({
    id: s.id,
    unitId: s.unitId,
    order: i + 1,
    status: i === 0 ? 'LIBERADA' : 'PENDENTE',
    releasedAt: i === 0 ? now : null,
    plannedSize: s.plannedSize,
    actualSize: null,
    dueDateOriginal: s.dueDate,
    dueDateCurrent: s.dueDate,
    deliverable: s.deliverable ?? null,
    startedAt: null,
    startedById: null,
    completedAt: null,
    completedById: null,
    completionNote: null,
    completionLink: null,
    reopenedAt: null,
    reopenJustification: null,
    team: [],
  }));

  const project: EngineProject = {
    id: plan.projectId,
    cardId: plan.cardId,
    status: 'AGUARDANDO_ALOCACAO',
    generalDueDateOriginal: plan.generalDueDate,
    generalDueDateCurrent: plan.generalDueDate,
    completedAt: null,
    completedById: null,
    completionNote: null,
    completionLink: null,
    completedValue: null,
    cancelledAt: null,
    cancelledById: null,
    cancelReason: null,
    cancelledByReversal: false,
    stages,
  };

  const events = [
    makeEvent('PROJECT_CREATED', 'Projeto criado no fechamento comercial.', actor, now, {
      cardId: plan.cardId,
    }),
    makeEvent('STAGE_RELEASED', 'Primeira etapa liberada para alocação da equipe.', actor, now, {
      stageId: stages[0].id,
      unitId: stages[0].unitId,
    }),
  ];
  return { ok: true, action: 'CREATE', project, events };
}

// ── Equipe e início ────────────────────────────────────────────────────────────────────────────

/** Confirma a Equipe_Ativa de uma etapa disponível (LIBERADA) ou em andamento (INICIADA). */
export function confirmStageTeam(
  project: EngineProject,
  stageId: string,
  memberIds: readonly string[],
  actor: EngineActor,
  now: Date,
): EngineResult {
  if (!isOpen(project.status)) return projectClosed();
  const p = cloneProject(project);
  const stage = p.stages.find((s) => s.id === stageId);
  if (!stage) return err('STAGE_NOT_FOUND', 'Etapa não encontrada neste projeto.');
  if (stage.status !== 'LIBERADA' && stage.status !== 'INICIADA') {
    return err('STAGE_NOT_ACTIVE', 'A equipe só pode ser definida na etapa ativa.');
  }
  const team = Array.from(new Set(memberIds));
  if (team.length === 0) return err('STAGE_NEEDS_TEAM', 'Selecione ao menos uma pessoa para a equipe.');

  stage.team = team;
  stage.actualSize = team.length;
  const events = [
    makeEvent('TEAM_CONFIRMED', `Equipe confirmada com ${team.length} pessoa(s).`, actor, now, {
      stageId,
      memberIds: team,
      actualSize: team.length,
    }),
  ];
  return { ok: true, project: p, events, changed: true };
}

/** Inicia a etapa; se for a primeira e o projeto aguardava alocação, o projeto passa a EM_ANDAMENTO. */
export function startStage(
  project: EngineProject,
  stageId: string,
  actor: EngineActor,
  now: Date,
): EngineResult {
  if (!isOpen(project.status)) return projectClosed();
  const p = cloneProject(project);
  const stage = p.stages.find((s) => s.id === stageId);
  if (!stage) return err('STAGE_NOT_FOUND', 'Etapa não encontrada neste projeto.');
  if (stage.status !== 'LIBERADA') return err('STAGE_NOT_ACTIVE', 'Esta etapa não está disponível para início.');
  if (stage.team.length < 1) return err('STAGE_NEEDS_TEAM', 'Confirme a equipe antes de iniciar a etapa.');

  stage.status = 'INICIADA';
  stage.startedAt = now;
  stage.startedById = actor.id;

  const firstOrder = Math.min(...p.stages.map((s) => s.order));
  const events = [
    makeEvent('STAGE_STARTED', 'Etapa iniciada.', actor, now, { stageId, unitId: stage.unitId }),
  ];
  if (
    stage.order === firstOrder &&
    p.status === 'AGUARDANDO_ALOCACAO' &&
    allowedTransitions(p.status).includes('EM_ANDAMENTO')
  ) {
    p.status = 'EM_ANDAMENTO';
  }
  return { ok: true, project: p, events, changed: true };
}

// ── Conclusão de etapa ─────────────────────────────────────────────────────────────────────────

/** Conclui a etapa e libera (sem iniciar) a seguinte. */
export function completeStage(
  project: EngineProject,
  stageId: string,
  note: string,
  link: string | null | undefined,
  actor: EngineActor,
  now: Date,
): EngineResult {
  if (!isOpen(project.status)) return projectClosed();
  const p = cloneProject(project);
  const stage = p.stages.find((s) => s.id === stageId);
  if (!stage) return err('STAGE_NOT_FOUND', 'Etapa não encontrada neste projeto.');
  if (stage.status !== 'INICIADA') return err('STAGE_NOT_ACTIVE', 'Só é possível concluir uma etapa iniciada.');
  if (isBlank(note)) return err('BLANK_REQUIRED_TEXT', 'Informe a nota de conclusão da etapa.');

  stage.status = 'CONCLUIDA';
  stage.completedAt = now;
  stage.completedById = actor.id;
  stage.completionNote = note.trim();
  stage.completionLink = isBlank(link) ? null : link!.trim();

  const events = [
    makeEvent('STAGE_COMPLETED', 'Etapa concluída.', actor, now, { stageId, unitId: stage.unitId }),
  ];

  const next = sortedStages(p).find((s) => s.order > stage.order);
  if (next && next.status === 'PENDENTE') {
    next.status = 'LIBERADA';
    next.releasedAt = now;
    events.push(
      makeEvent('STAGE_RELEASED', 'Próxima etapa liberada.', actor, now, {
        stageId: next.id,
        unitId: next.unitId,
      }),
    );
  }
  return { ok: true, project: p, events, changed: true };
}

// ── Reabertura ─────────────────────────────────────────────────────────────────────────────────

/** Reabre a ÚLTIMA etapa concluída, desde que a seguinte não tenha sido iniciada (R2.8, R2.13, D-26). */
export function reopenLastCompletedStage(
  project: EngineProject,
  stageId: string,
  justification: string,
  actor: EngineActor,
  now: Date,
): EngineResult {
  if (!isOpen(project.status)) return projectClosed();
  if (isBlank(justification)) return err('BLANK_REQUIRED_TEXT', 'Informe a justificativa da reabertura.');
  const p = cloneProject(project);
  const ordered = sortedStages(p);
  const stage = ordered.find((s) => s.id === stageId);
  if (!stage) return err('STAGE_NOT_FOUND', 'Etapa não encontrada neste projeto.');

  const concluded = ordered.filter((s) => s.status === 'CONCLUIDA');
  const last = concluded[concluded.length - 1];
  const next = ordered.find((s) => s.order > stage.order);
  if (
    stage.status !== 'CONCLUIDA' ||
    !last ||
    last.id !== stage.id ||
    (next && (next.status === 'INICIADA' || next.status === 'CONCLUIDA'))
  ) {
    return err(
      'NOT_LAST_COMPLETED_STAGE',
      'Só é possível reabrir a última etapa concluída, enquanto a seguinte não foi iniciada.',
    );
  }

  const events: EngineEvent[] = [
    makeEvent('STAGE_REOPENED', 'Etapa reaberta.', actor, now, {
      stageId,
      unitId: stage.unitId,
      justification: justification.trim(),
      previousCompletionNote: stage.completionNote,
      previousCompletionLink: stage.completionLink,
      previousCompletedAt: stage.completedAt,
      previousCompletedById: stage.completedById,
    }),
  ];

  stage.status = 'LIBERADA';
  stage.releasedAt = now;
  stage.reopenedAt = now;
  stage.reopenJustification = justification.trim();
  stage.completedAt = null;
  stage.completedById = null;
  stage.completionNote = null;
  stage.completionLink = null;
  stage.startedAt = null;
  stage.startedById = null;

  if (next && next.status === 'LIBERADA') {
    next.status = 'PENDENTE';
    next.releasedAt = null;
    events.push(
      makeEvent('STAGE_RELEASE_REVERTED', 'Liberação da etapa seguinte desfeita pela reabertura.', actor, now, {
        stageId: next.id,
        unitId: next.unitId,
        reopenedStageId: stage.id,
      }),
    );
  }
  return { ok: true, project: p, events, changed: true };
}

// ── Alteração do plano futuro ──────────────────────────────────────────────────────────────────

export interface FuturePlanStageInput {
  /** Etapa existente (não iniciada nem concluída) a manter; ausente = etapa nova. */
  stageId?: string;
  /** id da etapa nova (obrigatório quando não há `stageId`). */
  newId?: string;
  unitId: string;
  plannedSize: number;
  /**
   * Etapa nova: prazo original e vigente. Etapa existente (não iniciada nem concluída): se informado e diferente,
   * altera só o prazo vigente; o original é preservado (R3.3).
   */
  dueDate?: Date;
  deliverable?: string | null;
}

/**
 * Substitui o conjunto de etapas ainda não iniciadas, na ordem dada (depois das iniciadas/concluídas).
 * Nunca altera prazos originais nem etapas INICIADA/CONCLUIDA (R2.6, R2.7).
 * Em etapa existente editável, `dueDate` e `deliverable` informados e diferentes dos atuais são aplicados ao prazo
 * vigente/entrega, preservando o prazo original (R3.3). Os valores anteriores e novos vão no `metadata` do evento
 * PLAN_CHANGED (`stageChanges`); autor e data vêm do evento. O prazo geral não é alterado aqui, e o prazo de etapa
 * em andamento só muda por `applySuggestion`.
 */
export function changeFuturePlan(
  project: EngineProject,
  futureStages: readonly FuturePlanStageInput[],
  actor: EngineActor,
  now: Date,
): EngineResult {
  if (!isOpen(project.status)) return projectClosed();
  const p = cloneProject(project);
  const ordered = sortedStages(p);
  const locked = ordered.filter((s) => s.status === 'INICIADA' || s.status === 'CONCLUIDA');
  const lockedIds = new Set(locked.map((s) => s.id));
  const editable = ordered.filter((s) => !lockedIds.has(s.id));
  const editableById = new Map(editable.map((s) => [s.id, s]));

  const planLocked = () => err('PLAN_LOCKED', 'Etapas iniciadas ou concluídas não podem ser alteradas.');

  for (const f of futureStages) {
    if (f.stageId) {
      if (lockedIds.has(f.stageId)) return planLocked();
      if (!editableById.has(f.stageId)) return err('STAGE_NOT_FOUND', 'Etapa não encontrada neste projeto.');
    } else if (!f.newId || !f.dueDate) {
      return err('SUGGESTION_INVALID', 'Etapa nova precisa de identificador e prazo.');
    }
  }
  if (new Set(futureStages.map((f) => f.stageId).filter(Boolean)).size !== futureStages.filter((f) => f.stageId).length) {
    return err('DUPLICATE_UNIT', 'Uma etapa foi repetida no plano.');
  }
  const allUnits = [...locked.map((s) => s.unitId), ...futureStages.map((f) => f.unitId)];
  if (new Set(allUnits).size !== allUnits.length) {
    return err('DUPLICATE_UNIT', 'Cada unidade pode aparecer só uma vez no plano.');
  }
  if (locked.length + futureStages.length === 0) {
    return err('EMPTY_PLAN', 'O plano precisa ter ao menos uma unidade.');
  }

  const events: EngineEvent[] = [];
  const hasStarted = locked.some((s) => s.status === 'INICIADA');
  const lastLockedDone = locked.length === 0 || locked[locked.length - 1].status === 'CONCLUIDA';

  const stageChanges: Record<string, unknown>[] = [];

  const rebuilt: EngineStage[] = futureStages.map((f, i) => {
    const order = locked.length + i + 1;
    const wantsRelease = !hasStarted && lastLockedDone && i === 0;
    const base = f.stageId ? editableById.get(f.stageId)! : null;
    const sameUnit = base ? base.unitId === f.unitId : false;

    const stage: EngineStage = base
      ? {
        ...base,
        unitId: f.unitId,
        order,
        plannedSize: f.plannedSize,
        deliverable: f.deliverable === undefined ? base.deliverable : f.deliverable,
        team: sameUnit ? [...base.team] : [],
        actualSize: sameUnit ? base.actualSize : null,
      }
      : {
        id: f.newId!,
        unitId: f.unitId,
        order,
        status: 'PENDENTE',
        releasedAt: null,
        plannedSize: f.plannedSize,
        actualSize: null,
        dueDateOriginal: f.dueDate!,
        dueDateCurrent: f.dueDate!,
        deliverable: f.deliverable ?? null,
        startedAt: null,
        startedById: null,
        completedAt: null,
        completedById: null,
        completionNote: null,
        completionLink: null,
        reopenedAt: null,
        reopenJustification: null,
        team: [],
      };

    if (base) {
      const dueChanged = !!f.dueDate && f.dueDate.getTime() !== base.dueDateCurrent.getTime();
      const delivChanged = f.deliverable !== undefined && f.deliverable !== base.deliverable;
      if (dueChanged) stage.dueDateCurrent = f.dueDate!;
      if (dueChanged || delivChanged) {
        stageChanges.push({
          stageId: stage.id,
          ...(dueChanged && { previousDueDate: base.dueDateCurrent, newDueDate: f.dueDate }),
          ...(delivChanged && { previousDeliverable: base.deliverable, newDeliverable: f.deliverable }),
        });
      }
    }

    const wasReleased = base?.status === 'LIBERADA';
    if (wantsRelease) {
      stage.status = 'LIBERADA';
      if (!wasReleased || !sameUnit) {
        stage.releasedAt = now;
        events.push(
          makeEvent('STAGE_RELEASED', 'Etapa liberada após alteração do plano.', actor, now, {
            stageId: stage.id,
            unitId: stage.unitId,
          }),
        );
      }
    } else {
      stage.status = 'PENDENTE';
      stage.releasedAt = null;
      if (wasReleased) {
        events.push(
          makeEvent('STAGE_RELEASE_REVERTED', 'Liberação desfeita após alteração do plano.', actor, now, {
            stageId: stage.id,
            unitId: stage.unitId,
          }),
        );
      }
    }
    return stage;
  });

  // Etapas LIBERADA removidas do plano também têm a liberação desfeita.
  const keptIds = new Set(futureStages.map((f) => f.stageId).filter(Boolean));
  for (const s of editable) {
    if (!keptIds.has(s.id) && s.status === 'LIBERADA') {
      events.push(
        makeEvent('STAGE_RELEASE_REVERTED', 'Etapa liberada removida do plano.', actor, now, {
          stageId: s.id,
          unitId: s.unitId,
        }),
      );
    }
  }

  p.stages = [...locked, ...rebuilt];
  events.unshift(
    makeEvent('PLAN_CHANGED', 'Plano das etapas futuras alterado.', actor, now, {
      units: p.stages.map((s) => s.unitId),
      removedStageIds: editable.filter((s) => !keptIds.has(s.id)).map((s) => s.id),
      stageChanges,
    }),
  );
  return { ok: true, project: p, events, changed: true };
}

// ── Sugestão de prazo ──────────────────────────────────────────────────────────────────────────

export interface EngineSuggestion {
  id: string;
  /** null = prazo geral do Projeto. */
  stageId: string | null;
  proposedDueDate: Date | null;
  proposedDeliverable: string | null;
  status: 'PENDENTE' | 'APROVADA' | 'RECUSADA';
  decidedById: string | null;
  decisionReason: string | null;
  decidedAt: Date | null;
}

export type SuggestionResult =
  | (EngineSuccess & { suggestion: EngineSuggestion })
  | EngineError;

/** Aprova ou recusa uma Sugestao_de_Prazo. Aprovar muda só o prazo vigente; o original é preservado. */
export function applySuggestion(
  project: EngineProject,
  suggestion: EngineSuggestion,
  decision: { approve: boolean; reason?: string | null },
  actor: EngineActor,
  now: Date,
): SuggestionResult {
  if (!isOpen(project.status)) return projectClosed();
  if (suggestion.status !== 'PENDENTE') {
    return err('SUGGESTION_ALREADY_DECIDED', 'Esta sugestão já foi decidida.');
  }
  if (!decision.approve && isBlank(decision.reason)) {
    return err('BLANK_REQUIRED_TEXT', 'Informe o motivo da recusa.');
  }
  const p = cloneProject(project);
  const reason = isBlank(decision.reason) ? null : decision.reason!.trim();
  const decided: EngineSuggestion = {
    ...suggestion,
    status: decision.approve ? 'APROVADA' : 'RECUSADA',
    decidedById: actor.id,
    decisionReason: reason,
    decidedAt: now,
  };

  let previousDue: Date;
  if (suggestion.stageId === null) {
    previousDue = p.generalDueDateCurrent;
    if (decision.approve) {
      if (!suggestion.proposedDueDate) return err('SUGGESTION_INVALID', 'A sugestão não traz um novo prazo.');
      p.generalDueDateCurrent = suggestion.proposedDueDate;
    }
  } else {
    const stage = p.stages.find((s) => s.id === suggestion.stageId);
    if (!stage) return err('STAGE_NOT_FOUND', 'Etapa não encontrada neste projeto.');
    previousDue = stage.dueDateCurrent;
    if (decision.approve) {
      if (stage.status === 'CONCLUIDA') return err('PLAN_LOCKED', 'A etapa já foi concluída.');
      if (!suggestion.proposedDueDate && isBlank(suggestion.proposedDeliverable)) {
        return err('SUGGESTION_INVALID', 'A sugestão não traz novo prazo nem nova entrega.');
      }
      if (suggestion.proposedDueDate) stage.dueDateCurrent = suggestion.proposedDueDate;
      if (!isBlank(suggestion.proposedDeliverable)) stage.deliverable = suggestion.proposedDeliverable!.trim();
    }
  }

  const events = [
    makeEvent(
      'DEADLINE_DECIDED',
      decision.approve ? 'Sugestão de prazo aprovada.' : 'Sugestão de prazo recusada.',
      actor,
      now,
      {
        suggestionId: suggestion.id,
        stageId: suggestion.stageId,
        approved: decision.approve,
        reason,
        previousDueDate: previousDue,
        proposedDueDate: suggestion.proposedDueDate,
      },
    ),
  ];
  return { ok: true, project: p, events, changed: true, suggestion: decided };
}

// ── Conclusão e cancelamento do Projeto ────────────────────────────────────────────────────────

function clearTeams(p: EngineProject): void {
  for (const s of p.stages) s.team = []; // actualSize permanece
}

/** Valor_Final_Negociado aceito: decimal com ponto e até duas casas ("1500", "1500.0", "1500.00"). Zero é aceito. */
const FINAL_VALUE_PATTERN = /^\d+(\.\d{1,2})?$/;

/**
 * Conclui o Projeto (só a Diretoria; a permissão é checada fora). Idempotente em CONCLUIDO (checado antes do valor,
 * por isso uma repetição pode passar `completedValue` nulo). Na primeira conclusão `completedValue` é obrigatório:
 * nulo, vazio ou fora do formato decimal → `FINAL_VALUE_REQUIRED`, sem alterar o projeto.
 */
export function completeProject(
  project: EngineProject,
  note: string | null | undefined,
  link: string | null | undefined,
  completedValue: string | null,
  actor: EngineActor,
  now: Date,
): EngineResult {
  if (project.status === 'CONCLUIDO') {
    return { ok: true, project: cloneProject(project), events: [], changed: false };
  }
  if (project.status === 'CANCELADO') return projectClosed();
  if (project.status !== 'EM_ANDAMENTO' || !allowedTransitions(project.status).includes('CONCLUIDO')) {
    return err('PROJECT_NOT_IN_PROGRESS', 'O projeto ainda não está em andamento.');
  }
  if (project.stages.some((s) => s.status !== 'CONCLUIDA')) {
    return err('STAGES_PENDING', 'Conclua todas as etapas antes de concluir o projeto.');
  }
  if (isBlank(note) && isBlank(link)) {
    return err('BLANK_REQUIRED_TEXT', 'Informe a nota ou o link da entrega final.');
  }
  const value = completedValue === null || completedValue === undefined ? '' : completedValue.trim();
  if (!FINAL_VALUE_PATTERN.test(value)) {
    return err(
      'FINAL_VALUE_REQUIRED',
      'Não é possível concluir o projeto sem o valor final negociado. Preencha o valor final no Card e tente de novo.',
    );
  }

  const p = cloneProject(project);
  p.status = 'CONCLUIDO';
  p.completedAt = now;
  p.completedById = actor.id;
  p.completionNote = isBlank(note) ? null : note!.trim();
  p.completionLink = isBlank(link) ? null : link!.trim();
  p.completedValue = value;
  clearTeams(p);

  const events = [
    makeEvent('PROJECT_COMPLETED', 'Projeto concluído.', actor, now, { completedValue: value }),
  ];
  return { ok: true, project: p, events, changed: true };
}

/** Cancela a execução (ou, com origem COMMERCIAL_REVERSAL, o Projeto por reversão comercial). */
export function cancelProject(
  project: EngineProject,
  reason: string,
  actor: EngineActor,
  now: Date,
  origin: 'DIRETORIA' | 'COMMERCIAL_REVERSAL' = 'DIRETORIA',
): EngineResult {
  if (project.status === 'CANCELADO') {
    return { ok: true, project: cloneProject(project), events: [], changed: false };
  }
  if (project.status === 'CONCLUIDO') {
    return err('PROJECT_ALREADY_COMPLETED', 'Um projeto concluído não pode ser cancelado.');
  }
  if (isBlank(reason)) return err('BLANK_REQUIRED_TEXT', 'Informe a justificativa do cancelamento.');
  if (!allowedTransitions(project.status).includes('CANCELADO')) return projectClosed();

  const p = cloneProject(project);
  const byReversal = origin === 'COMMERCIAL_REVERSAL';
  p.status = 'CANCELADO';
  p.cancelledAt = now;
  p.cancelledById = actor.id;
  p.cancelReason = reason.trim();
  p.cancelledByReversal = byReversal;
  p.completedValue = null;
  clearTeams(p);

  const events = [
    makeEvent(
      byReversal ? 'COMMERCIAL_REVERSAL' : 'PROJECT_CANCELLED',
      byReversal ? 'Projeto cancelado pela reversão do ganho comercial.' : 'Execução do projeto cancelada.',
      actor,
      now,
      { reason: reason.trim() },
    ),
  ];
  return { ok: true, project: p, events, changed: true };
}
