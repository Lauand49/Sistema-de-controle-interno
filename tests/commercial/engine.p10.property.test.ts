// Feature: fluxo-comercial-funil-dashboard, Property 10: Concorrência otimista nunca perde uma escrita silenciosamente
/**
 * **Validates: Requirements 3.5**
 *
 * Duas provas: (1) modelo puro da guarda pela fase lida, com o motor real decidindo e uma comparação-e-troca sobre a fase
 * (o `where: { phaseId }` do `updateMany`); (2) o `moveCommercialCard` real sobre um Prisma simulado cujo `card.updateMany`
 * faz a comparação-e-troca de verdade: `count = 0` vira 409 `CONCURRENT_MODIFICATION` e a perdedora não grava evento nem
 * atividade. A prova com Postgres está na tarefa 10.2.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { arbRpWalk, run, step, STAGES, newSim, type Action, type Sim } from './support/arb-commercial';
import type { CommercialEventDraft } from '@/lib/commercial/engine';

// Prisma simulado com comparação-e-troca real em `card.updateMany`, para provar a guarda no repositório de verdade.
const db = vi.hoisted(() => ({ phaseId: 'rp', updatedAt: new Date('2027-01-01T00:00:00Z'), events: [] as any[], activities: [] as any[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));
vi.mock('@/lib/prisma', async () => {
  const { STAGES: stages } = await import('./support/arb-commercial');
  const phaseRow = (id: string) => ({ ...stages[id], name: stages[id].id, pipeId: 'p', fields: [] as unknown[], pipe: { unit: { code: 'NEGOCIOS' } } });
  const tx: any = {
    card: {
      findUnique: async () => ({
        id: 'c1', phaseId: db.phaseId, updatedAt: db.updatedAt, cancelledAt: null, createdDirectlyInRp: false, originalProposalValue: null, finalNegotiatedValue: null,
        phase: phaseRow(db.phaseId), values: [], meetings: [], documentAttachments: [], commercialEvents: db.events.map((event) => ({ ...event })), projectPlan: null, projects: [],
      }),
      updateMany: async ({ where, data }: any) => {
        if (where.phaseId !== db.phaseId || where.updatedAt.getTime() !== db.updatedAt.getTime()) return { count: 0 };
        db.phaseId = data.phaseId ?? db.phaseId;
        db.updatedAt = new Date(db.updatedAt.getTime() + 1);
        return { count: 1 };
      },
    },
    phase: {
      findUnique: async ({ where }: any) => phaseRow(where.id),
      findMany: async () => Object.keys(stages).map(phaseRow),
    },
    commercialEvent: { create: async ({ data }: any) => { db.events.push({ type: data.type, occurredAt: data.occurredAt, valueAfter: null }); return {}; } },
    cardActivity: { create: async ({ data }: any) => { db.activities.push(data); return {}; } },
    cardFieldValue: { upsert: async () => ({}) },
    cardMeeting: { findMany: async () => [] },
  };
  return { prisma: { $transaction: async (callback: any) => callback(tx) } };
});
import { moveCommercialCard } from '@/lib/commercial/repository';

interface Row { phaseId: string; events: CommercialEventDraft[] }
type Outcome = 'applied' | 'conflict' | 'rejected';

/** Decide sobre o estado LIDO e grava só se a fase gravada ainda é a lida (o `where` do `updateMany`). */
function attempt(row: Row, read: Sim, action: Action): { outcome: Outcome; sim: Sim } {
  const result = step(read, action);
  if (!result.ok || !result.changed) return { outcome: 'rejected', sim: result.sim };
  if (row.phaseId !== read.snapshot.phaseId) return { outcome: 'conflict', sim: read };
  row.phaseId = result.sim.snapshot.phaseId;
  row.events.push(...result.events);
  return { outcome: 'applied', sim: result.sim };
}

const arbMove = (targets: string[]) => fc.record({
  kind: fc.constant('move' as const), to: fc.constantFrom(...targets), original: fc.constant('1000.00'), final: fc.constant('900.00'),
  justification: fc.constant('Desconto'), lossReason: fc.constant('Sem orçamento'),
});

describe('Property 10: Concorrência otimista nunca perde uma escrita silenciosamente', () => {
  it('duas Movimentações da mesma fase lida: exatamente uma é aplicada e a outra recebe conflito, em qualquer ordem', () => {
    let both = 0;
    fc.assert(
      fc.property(arbRpWalk, arbMove(Object.keys(STAGES)), arbMove(Object.keys(STAGES)), fc.boolean(), (walk, a, b, aFirst) => {
        const read = run(newSim('rp', { planConfirmed: true }), walk).final;
        const row: Row = { phaseId: read.snapshot.phaseId, events: [] };
        const order = aFirst ? [a, b] : [b, a];
        const outcomes = order.map((action) => attempt(row, read, action));
        const applied = outcomes.filter((item) => item.outcome === 'applied');
        const conflicts = outcomes.filter((item) => item.outcome === 'conflict');
        const decided = order.filter((action) => { const r = step(read, action); return r.ok && r.changed; });
        // Nunca duas aplicadas; nunca as duas perdidas quando ao menos uma era válida.
        expect(applied.length).toBeLessThanOrEqual(1);
        expect(applied.length).toBe(decided.length > 0 ? 1 : 0);
        // Toda decisão válida além da primeira aplicada recebe conflito: nada se perde em silêncio.
        expect(conflicts.length).toBe(Math.max(0, decided.length - 1));
        if (decided.length === 2) both++;
        // O estado final é o da escrita aplicada; a perdedora não deixou evento nem fase.
        if (applied.length === 1) {
          expect(row.phaseId).toBe(applied[0].sim.snapshot.phaseId);
          expect(row.events).toEqual(step(read, decided[0]).events);
        } else {
          expect(row.phaseId).toBe(read.snapshot.phaseId);
          expect(row.events).toEqual([]);
        }
      }),
      { numRuns: 100 },
    );
    expect(both).toBeGreaterThan(10); // há corridas reais entre duas Movimentações válidas
  });

  it('a repetição depois do conflito lê o estado novo e é idempotente quando o destino já foi aplicado (R3.6)', () => {
    const read = newSim('rd');
    const row: Row = { phaseId: 'rd', events: [] };
    const first = attempt(row, read, { kind: 'move', to: 'rp', original: '1.00', final: '1.00', justification: '', lossReason: '' });
    const second = attempt(row, read, { kind: 'move', to: 'rp', original: '1.00', final: '1.00', justification: '', lossReason: '' });
    expect([first.outcome, second.outcome]).toEqual(['applied', 'conflict']);
    const fresh = step(first.sim, { kind: 'move', to: 'rp', original: '1.00', final: '1.00', justification: '', lossReason: '' });
    expect(fresh).toMatchObject({ ok: true, changed: false, events: [] });
  });

  describe('repositório real (`moveCommercialCard`) com comparação-e-troca no `card.updateMany`', () => {
    beforeEach(() => { db.phaseId = 'rp'; db.updatedAt = new Date('2027-01-01T00:00:00Z'); db.events = []; db.activities = []; });
    const move = (to: string) => moveCommercialCard({ cardId: 'c1', targetPhaseId: to, lossReason: 'Sem orçamento', actor: { id: 'u1', name: 'Ana' } });

    it('duas Movimentações simultâneas da mesma fase lida: uma é aplicada e a outra recebe 409 CONCURRENT_MODIFICATION, sem evento nem atividade dela', async () => {
      await fc.assert(
        fc.asyncProperty(fc.constantFrom(['perdido', 'rd'], ['rd', 'perdido'], ['perdido', 'reu'], ['reu', 'rd']), async ([first, second]) => {
          db.phaseId = 'rp'; db.updatedAt = new Date('2027-01-01T00:00:00Z'); db.events = []; db.activities = [];
          const results = await Promise.allSettled([move(first), move(second)]);
          const fulfilled = results.filter((item) => item.status === 'fulfilled');
          const rejected = results.filter((item): item is PromiseRejectedResult => item.status === 'rejected');
          expect(fulfilled).toHaveLength(1);
          expect(rejected).toHaveLength(1);
          expect(rejected[0].reason).toMatchObject({ code: 'CONCURRENT_MODIFICATION', status: 409 });
          expect(db.phaseId).toBe(first); // a primeira escrita vence; a perdedora não grava fase
          expect(db.activities).toHaveLength(1);
          expect(db.activities[0].metadata).toContain(`"toPhaseId":"${first}"`);
          expect(db.events.filter((event) => event.type === 'LOST')).toHaveLength(first === 'perdido' ? 1 : 0);
        }),
        { numRuns: 100 },
      );
    });

    it('a repetição depois do conflito lê a fase nova: destino já aplicado vira sucesso sem efeito', async () => {
      await move('rd');
      const repeated = await move('rd');
      expect(repeated.changed).toBe(false);
      expect(db.activities).toHaveLength(1);
    });
  });
});
