import fc from 'fast-check';
import { describe, it } from 'vitest';
import { expect } from 'vitest';
import {
  completeStage,
  reopenLastCompletedStage,
  startStage,
  type EngineProject,
} from '@/lib/execucao/project-engine';
import { arbNonBlank, DAY, NOW, OFFICIAL_ACTOR as actor, projectWithCompleted } from './support/arb-project';

const active = (p: EngineProject) => p.stages.filter((s) => s.status === 'LIBERADA' || s.status === 'INICIADA');

describe('project-engine — Property 15', () => {
  // Feature: execucao-projetos, Property 15: Reabertura de etapa mantém uma só etapa disponível e preserva a liberação
  // Validates: Requirements 2.8, 2.9, 2.12, 2.13 (decisão D-26: releasedAt nulo enquanto PENDENTE; evento preservado)
  it('reabrir a última concluída libera só ela, zera releasedAt da seguinte e preserva o evento', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.nat(5),
        fc.boolean(),
        arbNonBlank,
        fc.integer({ min: 1, max: 30 }),
        (n, kRaw, nextReleased, why, days) => {
          const k = (kRaw % n) + 1;
          const hasNext = k < n;
          const base = projectWithCompleted(n, k, hasNext && nextReleased);
          const later = new Date(NOW.getTime() + days * DAY);
          const r = reopenLastCompletedStage(base, `s${k}`, why, actor, later);
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          const s = r.project.stages;
          expect(s[k - 1].status).toBe('LIBERADA');
          expect(active(r.project).length).toBeLessThanOrEqual(1);
          expect(r.events.some((e) => e.type === 'STAGE_RELEASED')).toBe(false);
          expect(r.events.some((e) => e.type === 'STAGE_REOPENED' && e.metadata.justification === why.trim())).toBe(true);
          const reverted = r.events.some((e) => e.type === 'STAGE_RELEASE_REVERTED');
          if (hasNext) {
            expect(s[k].status).toBe('PENDENTE');
            expect(s[k].releasedAt).toBeNull();
            expect(reverted).toBe(nextReleased);
            // nova liberação recebe novo releasedAt
            const started = startStage(r.project, `s${k}`, actor, later);
            expect(started.ok).toBe(true);
            if (!started.ok) return;
            const t = new Date(later.getTime() + DAY);
            const done = completeStage(started.project, `s${k}`, 'refeito', null, actor, t);
            expect(done.ok).toBe(true);
            if (!done.ok) return;
            expect(done.project.stages[k].status).toBe('LIBERADA');
            expect(done.project.stages[k].releasedAt).toEqual(t);
            expect(done.events.some((e) => e.type === 'STAGE_RELEASED')).toBe(true);
            expect(active(done.project).length).toBe(1);
          } else {
            expect(reverted).toBe(false);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: execucao-projetos, Property 15 (recusa)
  it('recusa quando a seguinte está INICIADA ou CONCLUIDA e quando a justificativa é vazia', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 6 }),
        fc.constantFrom('INICIADA', 'CONCLUIDA') as fc.Arbitrary<'INICIADA' | 'CONCLUIDA'>,
        fc.array(fc.constantFrom(' ', '\t', '\n'), { maxLength: 4 }).map((a) => a.join('')),
        (n, nextStatus, blank) => {
          const base = projectWithCompleted(n, 1, true);
          const p: EngineProject = {
            ...base,
            stages: base.stages.map((s) => (s.id === 's2' ? { ...s, status: nextStatus } : s)),
          };
          const r = reopenLastCompletedStage(p, 's1', 'motivo', actor, NOW);
          expect(r.ok).toBe(false);
          if (!r.ok) expect(r.code).toBe('NOT_LAST_COMPLETED_STAGE');
          const b = reopenLastCompletedStage(projectWithCompleted(n, 1, true), 's1', blank, actor, NOW);
          expect(b.ok).toBe(false);
          if (!b.ok) expect(b.code).toBe('BLANK_REQUIRED_TEXT');
        },
      ),
      { numRuns: 100 },
    );
  });
});
