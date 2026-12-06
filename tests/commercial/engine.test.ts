import { describe, expect, it } from 'vitest';
import { decideCommercialMove, decideCommercialReversal, decideValueAdjustment, type CommercialSnapshot } from '@/lib/commercial/engine';

const actor = { id: 'user-1', name: 'João' };
const now = new Date('2026-12-06T12:00:00Z');
function snapshot(overrides: Partial<CommercialSnapshot> = {}): CommercialSnapshot {
  return {
    cardId: 'card-1', phaseId: 'rp', phaseOrder: 2, stageType: 'RP', createdDirectlyInRp: false,
    originalProposalValue: null, finalNegotiatedValue: null, cancelledAt: null, planConfirmed: false,
    projectStatus: null, events: [], ...overrides,
  };
}

describe('commercial decision engine', () => {
  it('is idempotent when the requested phase is already current', () => {
    const result = decideCommercialMove({ snapshot: snapshot(), target: { id: 'rp', order: 2, stageType: 'RP', isFinal: false }, actor, now });
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ changed: false, events: [] }) });
  });

  it('freezes the original proposal value on the first RP conclusion only', () => {
    const result = decideCommercialMove({ snapshot: snapshot(), target: { id: 'next', order: 3, stageType: 'OUTRA', isFinal: false }, actor, now, originalProposalValue: '1500.00' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.nextOriginalProposalValue).toBe('1500.00');
      expect(result.value.events.map((item) => item.type)).toEqual(['RP_CONCLUDED']);
    }
    const repeated = decideCommercialMove({
      snapshot: snapshot({ originalProposalValue: '1500.00', events: [{ type: 'RP_CONCLUDED', occurredAt: now }] }),
      target: { id: 'next', order: 3, stageType: 'OUTRA', isFinal: false }, actor, now,
      originalProposalValue: '1700.00',
    });
    expect(repeated.ok && repeated.value.nextOriginalProposalValue).toBe('1500.00');
  });

  it('requires a confirmed plan and positive final value to close', () => {
    const blocked = decideCommercialMove({ snapshot: snapshot(), target: { id: 'won', order: 4, stageType: 'GANHO', isFinal: true }, actor, now, originalProposalValue: '100.00', finalNegotiatedValue: '100.00' });
    expect(blocked).toMatchObject({ ok: false, code: 'PLAN_NOT_CONFIRMED' });
    const ready = decideCommercialMove({ snapshot: snapshot({ planConfirmed: true, originalProposalValue: '100.00' }), target: { id: 'won', order: 4, stageType: 'GANHO', isFinal: true }, actor, now, originalProposalValue: '100.00', finalNegotiatedValue: '90.00', justification: 'Desconto negociado com o cliente' });
    expect(ready.ok && ready.value.events.map((item) => item.type)).toEqual(['RP_CONCLUDED', 'CLOSED_WON']);
  });

  it('does not allow legacy Ganho cards to be reversed', () => {
    const result = decideCommercialReversal({ snapshot: snapshot({ stageType: 'GANHO' }), action: 'REOPEN', targetPhase: { id: 'rp', order: 2, stageType: 'RP' }, justification: 'Revisão', actor, now });
    expect(result).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
  });

  it('reversal cancels only an unallocated project and returns the plan to draft', () => {
    const result = decideCommercialReversal({
      snapshot: snapshot({ phaseId: 'won', phaseOrder: 3, stageType: 'GANHO', planConfirmed: true, projectStatus: 'AGUARDANDO_ALOCACAO', events: [{ type: 'CLOSED_WON', occurredAt: now }] }),
      action: 'REOPEN', targetPhase: { id: 'rp', order: 2, stageType: 'RP' }, justification: 'Ajustar escopo', actor, now,
    });
    expect(result).toMatchObject({ ok: true, value: { changed: true, nextPhaseId: 'rp', cancelProject: true, resetPlanToDraft: true, clearCancelledAt: true } });
  });

  it('records value changes with before, after and justification', () => {
    const result = decideValueAdjustment({ snapshot: snapshot({ phaseId: 'won', stageType: 'GANHO', finalNegotiatedValue: '100.00', events: [{ type: 'CLOSED_WON', occurredAt: now }] }), value: '90.00', justification: 'Desconto autorizado', actor, now });
    expect(result.ok && result.value.event).toMatchObject({ type: 'VALUE_ADJUSTED', valueBefore: '100.00', valueAfter: '90.00', justification: 'Desconto autorizado' });
  });
});
