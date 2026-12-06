import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  changeFuturePlan,
  type EngineProject,
  type FuturePlanStageInput,
} from '@/lib/execucao/project-engine';
import { DAY, makeProject, makeStage, NOW, OFFICIAL_ACTOR as actor } from './support/arb-project';

/** Projeto de `n` etapas: `c` CONCLUIDA, depois (opcional) uma INICIADA ou uma LIBERADA, o resto PENDENTE. */
function buildProject(n: number, c: number, started: boolean): EngineProject {
  const stages = Array.from({ length: n }, (_, i) => {
    const order = i + 1;
    const id = `s${order}`;
    if (order <= c) {
      return makeStage({ id, order, status: 'CONCLUIDA', releasedAt: NOW, completedAt: NOW, completedById: 'u-actor', completionNote: 'ok', team: ['m1'] });
    }
    if (order === c + 1) {
      return started
        ? makeStage({ id, order, status: 'INICIADA', releasedAt: NOW, startedAt: NOW, startedById: 'u-actor', team: ['m1'] })
        : makeStage({ id, order, status: 'LIBERADA', releasedAt: NOW });
    }
    return makeStage({ id, order });
  });
  return makeProject(stages, { status: 'EM_ANDAMENTO' });
}

const arbScenario = fc
  .tuple(fc.integer({ min: 1, max: 6 }), fc.nat(6), fc.boolean())
  .chain(([n, cRaw, started]) => {
    const c = cRaw % (n + 1);
    const project = buildProject(n, c, started && c < n);
    const editableIds = project.stages
      .filter((s) => s.status !== 'INICIADA' && s.status !== 'CONCLUIDA')
      .map((s) => s.id);
    return fc
      .tuple(
        fc.shuffledSubarray(editableIds),
        fc.integer({ min: 0, max: 2 }),
        fc.boolean(),
        fc.integer({ min: 1, max: 9 }),
        fc.integer({ min: 1, max: 60 }),
      )
      .map(([keep, newCount, changeUnits, size, days]) => ({
        project,
        keep,
        newCount,
        changeUnits,
        size,
        days,
      }));
  });

describe('project-engine — Property 14', () => {
  // Feature: execucao-projetos, Property 14: Alteração de plano respeita o início
  // Validates: Requirements 2.6, 2.7
  it('changeFuturePlan nunca altera unitId/order nem exclui etapas INICIADA/CONCLUIDA', () => {
    fc.assert(
      fc.property(arbScenario, ({ project, keep, newCount, changeUnits, size, days }) => {
        const future: FuturePlanStageInput[] = [
          ...keep.map((id, i) => ({
            stageId: id,
            unitId: changeUnits ? `swap-${i}` : project.stages.find((s) => s.id === id)!.unitId,
            plannedSize: size,
            dueDate: new Date(NOW.getTime() + days * DAY),
          })),
          ...Array.from({ length: newCount }, (_, i) => ({
            newId: `new-${i}`,
            unitId: `fresh-${i}`,
            plannedSize: size,
            dueDate: new Date(NOW.getTime() + (days + i) * DAY),
          })),
        ];
        const before = JSON.parse(JSON.stringify(project)) as EngineProject;
        const r = changeFuturePlan(project, future, actor, NOW);
        // a entrada não é mutada
        expect(JSON.parse(JSON.stringify(project))).toEqual(before);
        if (!r.ok) {
          // único erro legítimo neste cenário: plano vazio
          expect(r.code).toBe('EMPTY_PLAN');
          return;
        }
        const lockedBefore = project.stages.filter((s) => s.status === 'INICIADA' || s.status === 'CONCLUIDA');
        for (const s of lockedBefore) {
          const after = r.project.stages.find((x) => x.id === s.id);
          expect(after).toBeDefined();
          expect(after!.unitId).toBe(s.unitId);
          expect(after!.order).toBe(s.order);
          expect(after!.status).toBe(s.status);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: execucao-projetos, Property 14 (recusa)
  it('recusa com PLAN_LOCKED qualquer referência a etapa INICIADA/CONCLUIDA', () => {
    fc.assert(
      fc.property(arbScenario, fc.nat(), ({ project }, pick) => {
        const locked = project.stages.filter((s) => s.status === 'INICIADA' || s.status === 'CONCLUIDA');
        if (locked.length === 0) return;
        const target = locked[pick % locked.length];
        const r = changeFuturePlan(
          project,
          [{ stageId: target.id, unitId: 'other', plannedSize: 1 }],
          actor,
          NOW,
        );
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.code).toBe('PLAN_LOCKED');
      }),
      { numRuns: 100 },
    );
  });
});
