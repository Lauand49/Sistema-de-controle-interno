import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  cancelProject,
  completeProject,
  type EngineProject,
  type EngineStageStatus,
} from '@/lib/execucao/project-engine';
import { arbNonBlank, makeProject, makeStage, NOW, OFFICIAL_ACTOR as actor } from './support/arb-project';

const arbTeam = fc.uniqueArray(fc.constantFrom('m1', 'm2', 'm3', 'm4', 'm5'), { minLength: 1, maxLength: 5 });

/** Projeto EM_ANDAMENTO com `n` etapas; as `done` primeiras CONCLUIDA, as demais no `restStatus`, todas com equipe. */
function build(
  n: number,
  done: number,
  restStatus: EngineStageStatus,
  teams: string[][],
): EngineProject {
  const stages = Array.from({ length: n }, (_, i) => {
    const order = i + 1;
    const team = teams[i % teams.length];
    const status: EngineStageStatus = order <= done ? 'CONCLUIDA' : restStatus;
    return makeStage({
      id: `s${order}`,
      order,
      status,
      team: [...team],
      actualSize: team.length,
      completionNote: status === 'CONCLUIDA' ? 'ok' : null,
    });
  });
  return makeProject(stages, { status: 'EM_ANDAMENTO' });
}

describe('project-engine — Property 8', () => {
  // Feature: execucao-projetos, Property 8: Equipe some na conclusão e no cancelamento
  // Validates: Requirements 4.17, 6.3, 6.4
  it('completeProject esvazia todas as equipes e mantém actualSize', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.array(arbTeam, { minLength: 1, maxLength: 6 }),
        arbNonBlank,
        (n, teams, note) => {
          const before = build(n, n, 'CONCLUIDA', teams);
          const sizes = before.stages.map((s) => s.actualSize);
          const r = completeProject(before, note, null, '100.00', actor, NOW);
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          expect(r.project.stages.every((s) => s.team.length === 0)).toBe(true);
          expect(r.project.stages.map((s) => s.actualSize)).toEqual(sizes);
          // entrada não é alterada
          expect(before.stages.every((s) => s.team.length > 0)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: execucao-projetos, Property 8: Equipe some na conclusão e no cancelamento
  // Validates: Requirements 4.17, 6.3, 6.4
  it('cancelar (Diretoria ou reversão comercial) esvazia todas as equipes e mantém actualSize', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.nat(6),
        fc.constantFrom<EngineStageStatus>('PENDENTE', 'LIBERADA', 'INICIADA'),
        fc.constantFrom<'DIRETORIA' | 'COMMERCIAL_REVERSAL'>('DIRETORIA', 'COMMERCIAL_REVERSAL'),
        fc.constantFrom<EngineProject['status']>('AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO'),
        fc.array(arbTeam, { minLength: 1, maxLength: 6 }),
        arbNonBlank,
        (n, doneRaw, rest, origin, status, teams, reason) => {
          const before = { ...build(n, doneRaw % (n + 1), rest, teams), status };
          const sizes = before.stages.map((s) => s.actualSize);
          const r = cancelProject(before, reason, actor, NOW, origin);
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          expect(r.project.status).toBe('CANCELADO');
          expect(r.project.stages.every((s) => s.team.length === 0)).toBe(true);
          expect(r.project.stages.map((s) => s.actualSize)).toEqual(sizes);
          expect(before.stages.every((s) => s.team.length > 0)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});
