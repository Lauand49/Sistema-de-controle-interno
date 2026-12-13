// Feature: fluxo-comercial-funil-dashboard, Property 18: Reversão devolve o plano a rascunho sem perder conteúdo
/**
 * **Validates: Requirements 9.6, 9.12, 12.8**
 *
 * Usa o `reverseCommercialCard` real com o Prisma simulado e um plano em memória: para qualquer plano confirmado (unidades,
 * ordens, tamanhos e prazos aleatórios) e qualquer Reabertura ou Cancelamento aceito, o plano resultante tem
 * `confirmed = false`, `confirmedAt = null`, `confirmedById = null` e exatamente as mesmas unidades; nenhuma linha de unidade é
 * escrita. E o motor recusa um Fechamento seguinte até nova confirmação.
 */
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';

const store = vi.hoisted(() => ({ plan: null as any, writes: [] as string[], event: null as any, card: null as any, action: 'REOPEN' as 'REOPEN' | 'CANCEL' }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));
vi.mock('@/lib/prisma', () => {
  const T = new Date('2027-01-01T12:00:00Z');
  const tx: any = {
    card: {
      findUnique: async () => ({
        id: 'c1', phaseId: 'ganho', cancelledAt: null, createdDirectlyInRp: false, originalProposalValue: null, finalNegotiatedValue: null, updatedAt: T,
        phase: { id: 'ganho', name: 'Ganho', order: 3, stageType: 'GANHO', pipeId: 'p', pipe: { unit: { code: 'NEGOCIOS' } }, fields: [] },
        values: [], meetings: [], documentAttachments: [], projects: [],
        commercialEvents: [{ type: 'CLOSED_WON', occurredAt: T, valueAfter: null }],
        projectPlan: store.plan,
      }),
      updateMany: async () => { store.writes.push('card.updateMany'); return { count: 1 }; },
    },
    phase: { findUnique: async () => ({ id: 'rd', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false, pipeId: 'p' }) },
    cardProjectPlan: {
      // Só colunas do próprio plano, como o `updateMany` real; o conteúdo das unidades não é tocado.
      updateMany: async ({ data }: any) => { store.writes.push('plan.updateMany'); Object.assign(store.plan, data); return { count: 1 }; },
    },
    cardProjectPlanUnit: new Proxy({}, { get: (_t, method: string) => async () => { store.writes.push(`unit.${method}`); return {}; } }),
    commercialEvent: { create: async ({ data }: any) => { store.event = data; store.writes.push('event.create'); return {}; } },
    cardActivity: { create: async () => ({}) },
    project: { findFirst: async () => null },
  };
  return { prisma: { $transaction: async (callback: any) => callback(tx) } };
});

import { reverseCommercialCard } from '@/lib/commercial/repository';
import { decideCommercialMove } from '@/lib/commercial/engine';

const arbUnit = fc.record({
  unitId: fc.uuid(), order: fc.integer({ min: 1, max: 9 }),
  plannedSize: fc.option(fc.integer({ min: 1, max: 12 }), { nil: null }),
  dueDate: fc.option(fc.integer({ min: Date.UTC(2027, 0, 1), max: Date.UTC(2028, 0, 1) }).map((ms) => new Date(ms)), { nil: null }),
  source: fc.constantFrom('MANUAL', 'IA_SUGERIDO'),
});

describe('Property 18: Reversão devolve o plano a rascunho sem perder conteúdo', () => {
  it('Reabertura ou Cancelamento: confirmação retirada, conteúdo idêntico, nenhuma unidade escrita', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbUnit, { maxLength: 6 }), fc.constantFrom('REOPEN' as const, 'CANCEL' as const), fc.date({ min: new Date('2027-01-01'), max: new Date('2027-12-31') }), async (units, action, confirmedAt) => {
        const original = {
          id: 'plan1', cardId: 'c1', confirmed: true, confirmedAt, confirmedById: 'diretor', generalDueDate: new Date('2027-12-31T12:00:00Z'),
          units: units.map((unit) => ({ ...unit })),
        };
        store.plan = structuredClone(original);
        store.writes = [];
        await reverseCommercialCard({ cardId: 'c1', action, targetPhaseId: action === 'REOPEN' ? 'rd' : undefined, justification: 'Cliente revisou o escopo.', actor: { id: 'u1', name: 'Ana' } });
        expect(store.plan).toEqual({ ...original, confirmed: false, confirmedAt: null, confirmedById: null });
        expect(store.plan.units).toEqual(original.units);
        expect(store.writes.filter((entry) => entry.startsWith('unit.'))).toEqual([]);
        expect(store.writes.filter((entry) => entry === 'plan.updateMany')).toHaveLength(1);
        expect(store.event.type).toBe(action === 'REOPEN' ? 'REOPENED' : 'CANCELLED');
        // Um Fechamento seguinte é recusado até nova confirmação (a decisão lê o plano gravado).
        const next = decideCommercialMove({
          snapshot: {
            cardId: 'c1', phaseId: 'rp', phaseOrder: 2, stageType: 'RP', createdDirectlyInRp: false, originalProposalValue: '1000.00', finalNegotiatedValue: '900.00',
            cancelledAt: null, planConfirmed: store.plan.confirmed, projectStatus: null, events: [{ type: 'RP_CONCLUDED', occurredAt: confirmedAt }],
          },
          target: { id: 'ganho', order: 3, stageType: 'GANHO', isFinal: true }, actor: { id: 'u1', name: 'Ana' }, now: new Date(), finalNegotiatedValue: '1000.00',
        });
        expect(next).toMatchObject({ ok: false, code: 'PLAN_NOT_CONFIRMED' });
      }),
      { numRuns: 100 },
    );
  });

  it('Card sem plano: nenhuma escrita de plano', async () => {
    store.plan = null;
    store.writes = [];
    await reverseCommercialCard({ cardId: 'c1', action: 'CANCEL', justification: 'Cliente desistiu.', actor: { id: 'u1', name: 'Ana' } });
    expect(store.writes).not.toContain('plan.updateMany');
  });
});
