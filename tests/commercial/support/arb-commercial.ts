/**
 * Geradores e simulador do motor de decisão comercial (`lib/commercial/engine.ts`) para as propriedades 6, 9, 13, 14, 17,
 * 18 e 21. O simulador aplica as decisões do motor ao `CommercialSnapshot` como o repositório faz (fase, valores, eventos,
 * `cancelledAt`, plano e Projeto), sem banco. Só o que é do motor é decidido aqui; a escolha da Etapa de destino da
 * Reabertura segue o repositório (aberta e anterior a GANHO, R12.5).
 */
import fc from 'fast-check';
import {
  decideCommercialMove,
  decideCommercialReversal,
  decideValueAdjustment,
  type CommercialEventDraft,
  type CommercialProjectStatus,
  type CommercialSnapshot,
} from '@/lib/commercial/engine';
import type { StageType } from '@/lib/stage-type';

export interface SimStage { id: string; order: number; stageType: StageType; isFinal: boolean }

/** Funil inicial da SciTec jr.: Reunião marcada, RD, RP, Ganho e Perdido (ordem 0..4). */
export const STAGES: Record<string, SimStage> = {
  reu: { id: 'reu', order: 0, stageType: 'REUNIAO_MARCADA', isFinal: false },
  rd: { id: 'rd', order: 1, stageType: 'RD', isFinal: false },
  rp: { id: 'rp', order: 2, stageType: 'RP', isFinal: false },
  ganho: { id: 'ganho', order: 3, stageType: 'GANHO', isFinal: true },
  perdido: { id: 'perdido', order: 4, stageType: 'PERDIDO', isFinal: true },
};
export const STAGE_IDS = Object.keys(STAGES);
export const OPEN_STAGE_IDS = ['reu', 'rd', 'rp'];

export const ACTOR = { id: 'user-1', name: 'Ana' };
const T0 = Date.UTC(2027, 0, 1, 12, 0, 0);

export interface Sim {
  snapshot: CommercialSnapshot;
  /** Todos os eventos gravados desde o início, em ordem. */
  log: CommercialEventDraft[];
  tick: number;
}

export function newSim(stageId: string, over: Partial<CommercialSnapshot> = {}): Sim {
  const stage = STAGES[stageId];
  return {
    tick: 0,
    log: [],
    snapshot: {
      cardId: 'card-1', phaseId: stage.id, phaseOrder: stage.order, stageType: stage.stageType, createdDirectlyInRp: false,
      originalProposalValue: null, finalNegotiatedValue: null, cancelledAt: null, planConfirmed: false, projectStatus: null,
      events: [], ...over,
    },
  };
}

export type Action =
  | { kind: 'move'; to: string; original: string; final: string; justification: string; lossReason: string }
  | { kind: 'plan'; confirmed: boolean }
  | { kind: 'adjust'; value: string; justification: string }
  | { kind: 'reopen'; to: string; justification: string }
  | { kind: 'cancel'; justification: string }
  /** O módulo de execução avança o Projeto (AGUARDANDO_ALOCACAO → EM_ANDAMENTO → CONCLUIDO). */
  | { kind: 'advanceProject' };

export interface StepResult {
  sim: Sim;
  ok: boolean;
  /** Código de recusa do motor ou do repositório simulado (`TARGET_PHASE_INVALID`, `PLAN_LOCKED`). */
  code?: string;
  changed: boolean;
  /** Eventos gravados por este passo. */
  events: CommercialEventDraft[];
  /** Decisão crua do motor (reversão), para propriedades que olham `cancelProject` e afins. */
  decision?: unknown;
}

const at = (tick: number) => new Date(T0 + tick * 60_000);

function append(sim: Sim, events: CommercialEventDraft[], patch: Partial<CommercialSnapshot>): Sim {
  return {
    tick: sim.tick,
    log: [...sim.log, ...events],
    snapshot: {
      ...sim.snapshot,
      ...patch,
      events: [...sim.snapshot.events, ...events.map((item) => ({ type: item.type, occurredAt: item.occurredAt, valueAfter: item.valueAfter }))],
    },
  };
}

function rejected(sim: Sim, code: string): StepResult {
  return { sim, ok: false, code, changed: false, events: [] };
}

export function step(before: Sim, action: Action): StepResult {
  const sim: Sim = { ...before, tick: before.tick + 1 };
  const now = at(sim.tick);
  const { snapshot } = sim;
  switch (action.kind) {
    case 'move': {
      const target = STAGES[action.to];
      const decision = decideCommercialMove({
        snapshot, target, actor: ACTOR, now,
        originalProposalValue: action.original, finalNegotiatedValue: action.final,
        justification: action.justification, lossReason: action.lossReason,
      });
      if (!decision.ok) return { ...rejected(sim, decision.code), decision };
      const { value } = decision;
      if (!value.changed) return { sim, ok: true, changed: false, events: [], decision };
      const project: CommercialProjectStatus = target.stageType === 'GANHO' && snapshot.stageType !== 'GANHO' && snapshot.projectStatus === null ? 'AGUARDANDO_ALOCACAO' : snapshot.projectStatus;
      const next = append(sim, value.events, {
        phaseId: target.id, phaseOrder: target.order, stageType: target.stageType,
        originalProposalValue: value.nextOriginalProposalValue, finalNegotiatedValue: value.nextFinalNegotiatedValue,
        projectStatus: project,
      });
      return { sim: next, ok: true, changed: true, events: value.events, decision };
    }
    case 'plan': {
      if (snapshot.stageType === 'GANHO' || snapshot.stageType === 'PERDIDO') return rejected(sim, 'PLAN_LOCKED');
      return { sim: { ...sim, snapshot: { ...snapshot, planConfirmed: action.confirmed } }, ok: true, changed: true, events: [] };
    }
    case 'adjust': {
      const decision = decideValueAdjustment({ snapshot, value: action.value, justification: action.justification, actor: ACTOR, now });
      if (!decision.ok) return { ...rejected(sim, decision.code), decision };
      const next = append(sim, [decision.value.event], { finalNegotiatedValue: decision.value.value });
      return { sim: next, ok: true, changed: true, events: [decision.value.event], decision };
    }
    case 'reopen':
    case 'cancel': {
      let targetPhase: { id: string; order: number; stageType: StageType } | undefined;
      if (action.kind === 'reopen') {
        const stage = STAGES[action.to];
        // Etapa aberta e anterior à Etapa de GANHO do Card (R12.5), como no repositório.
        if (stage.stageType === 'GANHO' || stage.stageType === 'PERDIDO' || stage.isFinal || stage.order >= snapshot.phaseOrder) return rejected(sim, 'TARGET_PHASE_INVALID');
        targetPhase = stage;
      }
      const decision = decideCommercialReversal({ snapshot, action: action.kind === 'reopen' ? 'REOPEN' : 'CANCEL', targetPhase, justification: action.justification, actor: ACTOR, now });
      if (!decision.ok) return { ...rejected(sim, decision.code), decision };
      const { value } = decision;
      if (!value.changed) return { sim, ok: true, changed: false, events: [], decision };
      const stage = Object.values(STAGES).find((item) => item.id === value.nextPhaseId)!;
      const next = append(sim, value.event ? [value.event] : [], {
        phaseId: stage.id, phaseOrder: stage.order, stageType: stage.stageType, cancelledAt: value.cancelledAt,
        planConfirmed: value.resetPlanToDraft ? false : snapshot.planConfirmed,
        projectStatus: value.cancelProject ? null : snapshot.projectStatus,
      });
      return { sim: next, ok: true, changed: true, events: value.event ? [value.event] : [], decision };
    }
    case 'advanceProject': {
      const order: CommercialProjectStatus[] = ['AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO', 'CONCLUIDO'];
      const index = order.indexOf(snapshot.projectStatus);
      if (index === -1 || index === order.length - 1) return rejected(sim, 'NO_PROJECT_TO_ADVANCE');
      return { sim: { ...sim, snapshot: { ...snapshot, projectStatus: order[index + 1] } }, ok: true, changed: true, events: [] };
    }
  }
}

export interface TraceStep { action: Action; before: Sim; result: StepResult }

export function run(initial: Sim, actions: readonly Action[]): { final: Sim; trace: TraceStep[] } {
  const trace: TraceStep[] = [];
  let current = initial;
  for (const action of actions) {
    const result = step(current, action);
    trace.push({ action, before: current, result });
    current = result.sim;
  }
  return { final: current, trace };
}

/** Card que passou pela RP e foi fechado: original 1000.00, final 900.00 (com justificativa), plano confirmado. */
export function closedSim(over: Partial<CommercialSnapshot> = {}): Sim {
  let sim = newSim('rp', { planConfirmed: true, ...over });
  const result = step(sim, { kind: 'move', to: 'ganho', original: '1000.00', final: '900.00', justification: 'Desconto negociado.', lossReason: '' });
  if (!result.ok) throw new Error(`closedSim recusado: ${result.code}`);
  sim = result.sim;
  return sim;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geradores
// ---------------------------------------------------------------------------------------------------------------------

export const arbMoney = fc.integer({ min: 1, max: 5_000_000 }).map((cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`);
/** Texto de justificativa/motivo: válido, vazio, só espaços e acima de 1.000 caracteres. */
export const arbReason = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('Desconto autorizado', 'Escopo ampliado', 'Cliente voltou a negociar', 'Ação corretiva') },
  { weight: 1, arbitrary: fc.constantFrom('', '   ', '\t\n') },
  { weight: 1, arbitrary: fc.constant('x'.repeat(1_001)) },
);
const arbStageId = fc.constantFrom(...STAGE_IDS);
const arbOpenStageId = fc.constantFrom(...OPEN_STAGE_IDS);

export const arbAction: fc.Arbitrary<Action> = fc.oneof(
  { weight: 8, arbitrary: fc.record({ kind: fc.constant('move' as const), to: arbStageId, original: arbMoney, final: arbMoney, justification: arbReason, lossReason: arbReason }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('plan' as const), confirmed: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('adjust' as const), value: arbMoney, justification: arbReason }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('reopen' as const), to: arbOpenStageId, justification: arbReason }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('cancel' as const), justification: arbReason }) },
  { weight: 2, arbitrary: fc.constant({ kind: 'advanceProject' as const }) },
);

export const arbActions = fc.array(arbAction, { maxLength: 30 });
export const arbStartStage = fc.constantFrom('reu', 'rd', 'rp');

/** Passeio centrado na RP (idas e vindas por RD, RP, GANHO e PERDIDO, com Reabertura e plano), para exercitar o congelamento. */
const arbRpMove = (targets: string[]) => fc.record({
  kind: fc.constant('move' as const), to: fc.constantFrom(...targets), original: arbMoney, final: arbMoney,
  justification: fc.constantFrom('Desconto autorizado', 'Escopo ampliado'), lossReason: fc.constantFrom('Sem orçamento', 'Desistiu'),
});
export const arbRpWalk: fc.Arbitrary<Action[]> = fc.array(
  fc.oneof(
    { weight: 6, arbitrary: arbRpMove(['rd', 'rp', 'ganho', 'perdido']) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant('reopen' as const), to: fc.constantFrom('rd', 'rp'), justification: fc.constant('Revisar escopo') }) },
    { weight: 2, arbitrary: fc.constant({ kind: 'plan' as const, confirmed: true }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('adjust' as const), value: arbMoney, justification: fc.constant('Ajuste') }) },
  ),
  { maxLength: 25 },
);
