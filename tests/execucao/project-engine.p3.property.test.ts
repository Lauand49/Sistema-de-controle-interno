// Feature: execucao-projetos, Property 3
// Property 3: No máximo uma etapa disponível por vez
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  completeStage,
  confirmStageTeam,
  reopenLastCompletedStage,
  startStage,
  type EngineProject,
  type EngineResult,
} from '@/lib/execucao/project-engine';
import { NOW, OFFICIAL_ACTOR, freshProject } from './support/arb-project';

type Op =
  | { kind: 'start'; idx: number }
  | { kind: 'complete'; idx: number }
  | { kind: 'reopen'; idx: number };

const arbOp: fc.Arbitrary<Op> = fc.record({
  kind: fc.constantFrom('start', 'complete', 'reopen') as fc.Arbitrary<Op['kind']>,
  idx: fc.integer({ min: 0, max: 7 }),
});

const arbScenario = fc.record({
  n: fc.integer({ min: 1, max: 6 }),
  ops: fc.array(arbOp, { minLength: 1, maxLength: 40 }),
});

function apply(project: EngineProject, op: Op): EngineProject {
  const ordered = [...project.stages].sort((a, b) => a.order - b.order);
  // idx fora do alcance usa o último id: cobre também etapa inexistente.
  const stage = ordered[op.idx];
  const stageId = stage ? stage.id : 'inexistente';
  let current = project;
  let res: EngineResult;

  if (op.kind === 'start') {
    if (stage && stage.status === 'LIBERADA' && stage.team.length === 0) {
      const t = confirmStageTeam(current, stageId, ['m1', 'm2'], OFFICIAL_ACTOR, NOW);
      if (t.ok) current = t.project;
    }
    res = startStage(current, stageId, OFFICIAL_ACTOR, NOW);
  } else if (op.kind === 'complete') {
    res = completeStage(current, stageId, 'feito', null, OFFICIAL_ACTOR, NOW);
  } else {
    res = reopenLastCompletedStage(current, stageId, 'motivo', OFFICIAL_ACTOR, NOW);
  }
  // Operação recusada deixa o projeto como estava (com a equipe confirmada, se houve).
  return res.ok ? res.project : current;
}

function checkInvariant(project: EngineProject): void {
  const ordered = [...project.stages].sort((a, b) => a.order - b.order);
  const available = ordered.filter((s) => s.status === 'LIBERADA' || s.status === 'INICIADA');
  expect(available.length).toBeLessThanOrEqual(1);

  // A liberação só ocorre com a anterior concluída.
  ordered.forEach((s, i) => {
    if (s.status !== 'PENDENTE') {
      expect(ordered.slice(0, i).every((p) => p.status === 'CONCLUIDA')).toBe(true);
    }
    // Etapa PENDENTE não carrega liberação (reabrir limpa releasedAt da seguinte).
    if (s.status === 'PENDENTE') expect(s.releasedAt).toBeNull();
    if (s.status === 'LIBERADA') expect(s.releasedAt).not.toBeNull();
  });
}

describe('Property 3: no máximo uma etapa disponível por vez', () => {
  it('vale após cada passo de sequências aleatórias de iniciar, concluir e reabrir', () => {
    fc.assert(
      fc.property(arbScenario, ({ n, ops }) => {
        let project = freshProject(n);
        checkInvariant(project);
        for (const op of ops) {
          project = apply(project, op);
          checkInvariant(project);
        }
      }),
      { numRuns: 100 },
    );
  });
});
