/** Construtores e geradores fast-check para os testes de `lib/execucao/project-engine.ts`. */
import fc from 'fast-check';
import type {
  EngineActor,
  EngineProject,
  EngineStage,
  ProjectPlanInput,
} from '@/lib/execucao/project-engine';

export const NOW = new Date('2026-03-10T12:00:00.000Z');
export const DAY = 86_400_000;

export const OFFICIAL_ACTOR: EngineActor = { id: 'u-actor', name: 'Gerente', capacity: 'OFFICIAL' };

export function makeStage(over: Partial<EngineStage> & { id: string; order: number }): EngineStage {
  return {
    unitId: `unit-${over.order}`,
    status: 'PENDENTE',
    releasedAt: null,
    plannedSize: 2,
    actualSize: null,
    dueDateOriginal: new Date(NOW.getTime() + over.order * 10 * DAY),
    dueDateCurrent: new Date(NOW.getTime() + over.order * 10 * DAY),
    deliverable: null,
    startedAt: null,
    startedById: null,
    completedAt: null,
    completedById: null,
    completionNote: null,
    completionLink: null,
    reopenedAt: null,
    reopenJustification: null,
    team: [],
    ...over,
  };
}

export function makeProject(
  stages: EngineStage[],
  over: Partial<EngineProject> = {},
): EngineProject {
  return {
    id: 'p1',
    cardId: 'card-1',
    status: 'AGUARDANDO_ALOCACAO',
    generalDueDateOriginal: new Date(NOW.getTime() + 90 * DAY),
    generalDueDateCurrent: new Date(NOW.getTime() + 90 * DAY),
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
    ...over,
  };
}

/** Projeto de `n` etapas recém-criado: a 1ª LIBERADA, as demais PENDENTE. */
export function freshProject(n = 3): EngineProject {
  const stages = Array.from({ length: n }, (_, i) =>
    makeStage({
      id: `s${i + 1}`,
      order: i + 1,
      status: i === 0 ? 'LIBERADA' : 'PENDENTE',
      releasedAt: i === 0 ? NOW : null,
    }),
  );
  return makeProject(stages);
}

/** Plano de entrada com `n` unidades distintas. */
export function makePlan(n = 3, over: Partial<ProjectPlanInput> = {}): ProjectPlanInput {
  return {
    projectId: 'p-new',
    cardId: 'card-1',
    generalDueDate: new Date(NOW.getTime() + 90 * DAY),
    stages: Array.from({ length: n }, (_, i) => ({
      id: `ns${i + 1}`,
      unitId: `unit-${i + 1}`,
      plannedSize: 2,
      dueDate: new Date(NOW.getTime() + (i + 1) * 10 * DAY),
    })),
    ...over,
  };
}

// ── Geradores ──────────────────────────────────────────────────────────────────────────────────

export const arbActor: fc.Arbitrary<EngineActor> = fc
  .tuple(
    fc.constantFrom('OFFICIAL', 'COVERAGE', 'DELEGATION') as fc.Arbitrary<EngineActor['capacity']>,
    fc.string({ minLength: 1, maxLength: 8 }),
  )
  .map(([capacity, id]) => ({
    id: `u-${id}`,
    name: `Pessoa ${id}`,
    capacity,
    delegatedById: capacity === 'DELEGATION' ? 'u-delegator' : null,
  }));

export const arbPlan: fc.Arbitrary<ProjectPlanInput> = fc
  .integer({ min: 1, max: 6 })
  .chain((n) =>
    fc.array(fc.integer({ min: 1, max: 10 }), { minLength: n, maxLength: n }).map((sizes) =>
      makePlan(n, {
        stages: sizes.map((size, i) => ({
          id: `ns${i + 1}`,
          unitId: `unit-${i + 1}`,
          plannedSize: size,
          dueDate: new Date(NOW.getTime() + (i + 1) * 10 * DAY),
        })),
      }),
    ),
  );

/** Texto que o motor trata como vazio. */
export const arbBlank = fc
  .array(fc.constantFrom(' ', '\t', '\n'), { maxLength: 5 })
  .map((a) => a.join(''));

export const arbNonBlank = fc
  .string({ minLength: 1, maxLength: 20 })
  .filter((s) => s.trim().length > 0);

// ── Helpers da Property 15 (reabertura) ────────────────────────────────────────────────────────

/** Projeto de `n` etapas com as `k` primeiras CONCLUIDA; a seguinte (se houver) LIBERADA ou PENDENTE conforme `nextReleased`. */
export function projectWithCompleted(n: number, k: number, nextReleased: boolean): EngineProject {
  const stages = Array.from({ length: n }, (_, i) => {
    const order = i + 1;
    if (order <= k) {
      return makeStage({
        id: `s${order}`,
        order,
        status: 'CONCLUIDA',
        releasedAt: NOW,
        team: ['m1'],
        actualSize: 1,
        startedAt: NOW,
        startedById: 'u-actor',
        completedAt: NOW,
        completedById: 'u-actor',
        completionNote: 'ok',
      });
    }
    if (order === k + 1 && nextReleased) {
      return makeStage({ id: `s${order}`, order, status: 'LIBERADA', releasedAt: NOW, team: ['m1'], actualSize: 1 });
    }
    return makeStage({ id: `s${order}`, order });
  });
  return makeProject(stages, { status: 'EM_ANDAMENTO' });
}
