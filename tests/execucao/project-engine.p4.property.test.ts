// Feature: execucao-projetos, Property 4
// Property 4: Iniciar exige equipe
// **Validates: Requirements 5.1, 5.2**
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  completeStage,
  confirmStageTeam,
  reopenLastCompletedStage,
  startStage,
  type EngineProject,
} from '@/lib/execucao/project-engine';
import { NOW, OFFICIAL_ACTOR, freshProject } from './support/arb-project';

type Op =
  | { kind: 'team'; idx: number; members: string[] }
  | { kind: 'start'; idx: number }
  | { kind: 'complete'; idx: number }
  | { kind: 'reopen'; idx: number };

const arbOp: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant('team' as const),
    idx: fc.integer({ min: 0, max: 7 }),
    members: fc.array(fc.constantFrom('m1', 'm2', 'm3'), { maxLength: 3 }),
  }),
  fc.record({ kind: fc.constant('start' as const), idx: fc.integer({ min: 0, max: 7 }) }),
  fc.record({ kind: fc.constant('complete' as const), idx: fc.integer({ min: 0, max: 7 }) }),
  fc.record({ kind: fc.constant('reopen' as const), idx: fc.integer({ min: 0, max: 7 }) }),
);

const arbScenario = fc.record({
  n: fc.integer({ min: 1, max: 6 }),
  ops: fc.array(arbOp, { minLength: 1, maxLength: 40 }),
});

const ordered = (p: EngineProject) => [...p.stages].sort((a, b) => a.order - b.order);

describe('Property 4: iniciar exige equipe', () => {
  it('startStage só inicia etapa com equipe confirmada; sem equipe recusa e não altera o projeto', () => {
    fc.assert(
      fc.property(arbScenario, ({ n, ops }) => {
        let project = freshProject(n);
        for (const op of ops) {
          const stage = ordered(project)[op.idx];
          const stageId = stage ? stage.id : 'inexistente';

          if (op.kind === 'start') {
            const before = project;
            const hadTeam = !!stage && stage.team.length >= 1;
            const wasLiberada = !!stage && stage.status === 'LIBERADA';
            const res = startStage(project, stageId, OFFICIAL_ACTOR, NOW);
            if (res.ok) {
              // Só inicia com equipe prévia.
              expect(hadTeam).toBe(true);
              const started = res.project.stages.find((s) => s.id === stageId)!;
              expect(started.status).toBe('INICIADA');
              expect(started.team.length).toBeGreaterThanOrEqual(1);
              project = res.project;
            } else {
              if (wasLiberada && !hadTeam) expect(res.code).toBe('STAGE_NEEDS_TEAM');
              // Recusa não muda o estado.
              expect(project).toBe(before);
              expect(res.ok).toBe(false);
            }
          } else if (op.kind === 'team') {
            const res = confirmStageTeam(project, stageId, op.members, OFFICIAL_ACTOR, NOW);
            if (op.members.length === 0) expect(res.ok).toBe(false);
            if (res.ok) project = res.project;
          } else if (op.kind === 'complete') {
            const res = completeStage(project, stageId, 'feito', null, OFFICIAL_ACTOR, NOW);
            if (res.ok) project = res.project;
          } else {
            const res = reopenLastCompletedStage(project, stageId, 'motivo', OFFICIAL_ACTOR, NOW);
            if (res.ok) project = res.project;
          }

          // Invariante: toda etapa INICIADA tem equipe.
          for (const s of project.stages) {
            if (s.status === 'INICIADA') expect(s.team.length).toBeGreaterThanOrEqual(1);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
