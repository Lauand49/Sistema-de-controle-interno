// Feature: execucao-projetos, Property 5
// Property 5: Prazo original nunca muda
// **Validates: Requirements 3.3, 3.4, 3.5, 3.6**
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  applySuggestion,
  changeFuturePlan,
  completeStage,
  confirmStageTeam,
  reopenLastCompletedStage,
  startStage,
  type EngineProject,
  type EngineSuggestion,
} from '@/lib/execucao/project-engine';
import { effectiveDayKey, pausesAffecting, type PauseInterval } from '@/lib/execucao/deadlines';
import { dueDayKey } from '@/lib/dashboards/period';
import { DAY, NOW, OFFICIAL_ACTOR, freshProject } from './support/arb-project';
import { arbDue } from './support/arb-deadlines';

type Op =
  | { kind: 'start'; idx: number }
  | { kind: 'complete'; idx: number }
  | { kind: 'reopen'; idx: number }
  | { kind: 'suggest'; idx: number; general: boolean; approve: boolean; due: Date; reDecide: boolean }
  | { kind: 'plan'; idx: number; due: Date }
  | { kind: 'pendencyOpen'; order: number }
  | { kind: 'pendencyClose'; which: number; afterDays: number };

const arbOp: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('start' as const), idx: fc.integer({ min: 0, max: 7 }) }),
  fc.record({ kind: fc.constant('complete' as const), idx: fc.integer({ min: 0, max: 7 }) }),
  fc.record({ kind: fc.constant('reopen' as const), idx: fc.integer({ min: 0, max: 7 }) }),
  fc.record({
    kind: fc.constant('suggest' as const),
    idx: fc.integer({ min: 0, max: 7 }),
    general: fc.boolean(),
    approve: fc.boolean(),
    due: arbDue,
    reDecide: fc.boolean(),
  }),
  fc.record({ kind: fc.constant('plan' as const), idx: fc.integer({ min: 0, max: 7 }), due: arbDue }),
  fc.record({ kind: fc.constant('pendencyOpen' as const), order: fc.integer({ min: 1, max: 6 }) }),
  fc.record({
    kind: fc.constant('pendencyClose' as const),
    which: fc.integer({ min: 0, max: 7 }),
    afterDays: fc.integer({ min: 0, max: 30 }),
  }),
);

const arbScenario = fc.record({
  n: fc.integer({ min: 1, max: 6 }),
  ops: fc.array(arbOp, { minLength: 1, maxLength: 40 }),
});

interface State {
  project: EngineProject;
  pauses: PauseInterval[];
  clock: number;
  seq: number;
}

function step(st: State, op: Op): State {
  let { project } = st;
  const pauses = [...st.pauses];
  const ordered = [...project.stages].sort((a, b) => a.order - b.order);
  const stage = ordered[(op as { idx?: number }).idx ?? 0];
  const stageId = stage ? stage.id : 'inexistente';
  const now = new Date(st.clock);

  switch (op.kind) {
    case 'start': {
      if (stage && stage.status === 'LIBERADA' && stage.team.length === 0) {
        const t = confirmStageTeam(project, stageId, ['m1'], OFFICIAL_ACTOR, now);
        if (t.ok) project = t.project;
      }
      const r = startStage(project, stageId, OFFICIAL_ACTOR, now);
      if (r.ok) project = r.project;
      break;
    }
    case 'complete': {
      const r = completeStage(project, stageId, 'feito', null, OFFICIAL_ACTOR, now);
      if (r.ok) project = r.project;
      break;
    }
    case 'reopen': {
      const r = reopenLastCompletedStage(project, stageId, 'motivo', OFFICIAL_ACTOR, now);
      if (r.ok) project = r.project;
      break;
    }
    case 'suggest': {
      const sug: EngineSuggestion = {
        id: `sg${st.seq}`,
        stageId: op.general ? null : stageId,
        proposedDueDate: op.due,
        proposedDeliverable: null,
        status: 'PENDENTE',
        decidedById: null,
        decisionReason: null,
        decidedAt: null,
      };
      const r = applySuggestion(
        project,
        sug,
        { approve: op.approve, reason: op.approve ? null : 'sem motivo' },
        OFFICIAL_ACTOR,
        now,
      );
      if (r.ok) {
        project = r.project;
        if (op.reDecide) {
          // Segunda decisão sobre a mesma sugestão é recusada e não altera nada.
          const again = applySuggestion(project, r.suggestion, { approve: true }, OFFICIAL_ACTOR, now);
          expect(again.ok).toBe(false);
        }
      }
      break;
    }
    case 'plan': {
      const future = ordered.filter((s) => s.status !== 'INICIADA' && s.status !== 'CONCLUIDA');
      const r = changeFuturePlan(
        project,
        future.map((s, i) => ({
          stageId: s.id,
          unitId: s.unitId,
          plannedSize: s.plannedSize,
          dueDate: i === op.idx % Math.max(future.length, 1) ? op.due : undefined,
        })),
        OFFICIAL_ACTOR,
        now,
      );
      if (r.ok) project = r.project;
      break;
    }
    case 'pendencyOpen': {
      pauses.push({ startedAt: now, endedAt: null, stageOrder: op.order });
      break;
    }
    case 'pendencyClose': {
      const open = pauses.map((p, i) => ({ p, i })).filter((x) => x.p.endedAt === null);
      if (open.length > 0) {
        const { p, i } = open[op.which % open.length];
        pauses[i] = { ...p, endedAt: new Date(Math.max(st.clock, p.startedAt.getTime()) + op.afterDays * DAY) };
      }
      break;
    }
  }
  return { project, pauses, clock: st.clock + DAY, seq: st.seq + 1 };
}

describe('Property 5: prazo original nunca muda', () => {
  it('sugestões aprovadas/recusadas, pendências do cliente e reaberturas intercaladas só mexem no prazo vigente', () => {
    fc.assert(
      fc.property(arbScenario, ({ n, ops }) => {
        const initial = freshProject(n);
        const generalOriginal = initial.generalDueDateOriginal.getTime();
        const stageOriginals = new Map(initial.stages.map((s) => [s.id, s.dueDateOriginal.getTime()]));

        let st: State = { project: initial, pauses: [], clock: NOW.getTime(), seq: 0 };
        for (const op of ops) {
          st = step(st, op);

          expect(st.project.generalDueDateOriginal.getTime()).toBe(generalOriginal);
          for (const s of st.project.stages) {
            // Etapa criada pelo plano (não ocorre aqui) registraria seu original na 1ª aparição.
            if (!stageOriginals.has(s.id)) stageOriginals.set(s.id, s.dueDateOriginal.getTime());
            expect(s.dueDateOriginal.getTime()).toBe(stageOriginals.get(s.id));
          }

          // Pendências: o cálculo do prazo efetivo é derivado e não toca os prazos gravados.
          const now = new Date(st.clock);
          const curGeneral = st.project.generalDueDateCurrent.getTime();
          const curStages = st.project.stages.map((s) => s.dueDateCurrent.getTime());
          const eff = effectiveDayKey(
            st.project.generalDueDateCurrent,
            pausesAffecting({ kind: 'GENERAL' }, st.pauses),
            now,
          );
          expect(eff >= dueDayKey(st.project.generalDueDateCurrent)).toBe(true);
          for (const s of st.project.stages) {
            effectiveDayKey(
              s.dueDateCurrent,
              pausesAffecting({ kind: 'STAGE', order: s.order, completed: s.status === 'CONCLUIDA' }, st.pauses),
              now,
            );
          }
          expect(st.project.generalDueDateCurrent.getTime()).toBe(curGeneral);
          expect(st.project.stages.map((s) => s.dueDateCurrent.getTime())).toEqual(curStages);
          expect(st.project.generalDueDateOriginal.getTime()).toBe(generalOriginal);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('recusar uma sugestão não altera nenhum prazo, nem o vigente', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 6 }), arbDue, fc.boolean(), (n, due, general) => {
        const project = freshProject(n);
        const sug: EngineSuggestion = {
          id: 'sg',
          stageId: general ? null : 's1',
          proposedDueDate: due,
          proposedDeliverable: null,
          status: 'PENDENTE',
          decidedById: null,
          decisionReason: null,
          decidedAt: null,
        };
        const r = applySuggestion(project, sug, { approve: false, reason: 'não' }, OFFICIAL_ACTOR, NOW);
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.project.generalDueDateCurrent).toEqual(project.generalDueDateCurrent);
          expect(r.project.stages.map((s) => s.dueDateCurrent)).toEqual(project.stages.map((s) => s.dueDateCurrent));
          expect(r.project.generalDueDateOriginal).toEqual(project.generalDueDateOriginal);
        }
      }),
      { numRuns: 100 },
    );
  });
});
