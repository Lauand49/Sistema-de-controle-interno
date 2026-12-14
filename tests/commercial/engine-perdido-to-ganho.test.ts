import { describe, expect, it } from 'vitest';
import { decideCommercialMove, type CommercialSnapshot } from '@/lib/commercial/engine';

const actor = { id: 'u1', name: 'João' };
const now = new Date('2026-12-06T12:00:00Z');
const earlier = new Date('2026-12-01T12:00:00Z');
const won = { id: 'won', order: 3, stageType: 'GANHO' as const, isFinal: true };
const snap = (o: Partial<CommercialSnapshot> = {}): CommercialSnapshot => ({
  cardId: 'c', phaseId: 'lost', phaseOrder: 4, stageType: 'PERDIDO', createdDirectlyInRp: false,
  originalProposalValue: '1000.00', finalNegotiatedValue: null, cancelledAt: null, planConfirmed: true, projectStatus: null,
  events: [{ type: 'RP_CONCLUDED', occurredAt: earlier }, { type: 'LOST', occurredAt: earlier }], ...o,
});
const types = (r: ReturnType<typeof decideCommercialMove>) => (r.ok ? r.value.events.map((e) => e.type) : []);

describe('engine: PERDIDO → GANHO', () => {
  it('fecha com CLOSED_WON, sem novo LOST nem REOPENED', () => {
    const r = decideCommercialMove({ snapshot: snap(), target: won, actor, now, finalNegotiatedValue: '1000.00' });
    expect(types(r)).toEqual(['CLOSED_WON']);
    expect(r.ok && r.value).toMatchObject({ changed: true, nextPhaseId: 'won', nextFinalNegotiatedValue: '1000.00' });
  });
  it('congela o valor original informado no corpo quando ainda não existe', () => {
    const r = decideCommercialMove({ snapshot: snap({ originalProposalValue: null, events: [{ type: 'LOST', occurredAt: earlier }] }), target: won, actor, now, originalProposalValue: '1200.00', finalNegotiatedValue: '1200.00' });
    expect(types(r)).toEqual(['RP_CONCLUDED', 'CLOSED_WON']);
    expect(r.ok && r.value.nextOriginalProposalValue).toBe('1200.00');
  });
  it('mantém o valor original já congelado', () => {
    const r = decideCommercialMove({ snapshot: snap(), target: won, actor, now, originalProposalValue: '9999.00', finalNegotiatedValue: '1000.00' });
    expect(r.ok && r.value.nextOriginalProposalValue).toBe('1000.00');
  });
  it('Card que já teve ganho (reabertura) emite novo CLOSED_WON', () => {
    const events = [{ type: 'RP_CONCLUDED' as const, occurredAt: earlier }, { type: 'CLOSED_WON' as const, occurredAt: earlier }, { type: 'REOPENED' as const, occurredAt: new Date('2026-12-02T00:00:00Z') }, { type: 'LOST' as const, occurredAt: new Date('2026-12-03T00:00:00Z') }];
    expect(types(decideCommercialMove({ snapshot: snap({ events }), target: won, actor, now, finalNegotiatedValue: '1000.00' }))).toEqual(['CLOSED_WON']);
  });
  it.each([
    ['plano não confirmado', { planConfirmed: false }, {}, 'PLAN_NOT_CONFIRMED'],
    ['valor final ausente', {}, {}, 'FINAL_VALUE_REQUIRED'],
    ['valor final zero', {}, { finalNegotiatedValue: '0.00' }, 'FINAL_VALUE_REQUIRED'],
    ['valor original ausente', { originalProposalValue: null, events: [] }, { finalNegotiatedValue: '10.00' }, 'ORIGINAL_VALUE_REQUIRED'],
    ['divergência sem justificativa', {}, { finalNegotiatedValue: '900.00' }, 'JUSTIFICATION_REQUIRED'],
    ['justificativa em branco', {}, { finalNegotiatedValue: '900.00', justification: '   ' }, 'JUSTIFICATION_REQUIRED'],
  ])('recusa por %s sem gravação parcial', (_label, snapOverride, body, code) => {
    const snapshot = snap(snapOverride);
    const before = JSON.stringify(snapshot);
    const r = decideCommercialMove({ snapshot, target: won, actor, now, ...body });
    expect(r).toMatchObject({ ok: false, code });
    expect(types(r)).toEqual([]); // nenhum evento, nenhuma mudança de etapa
    expect(JSON.stringify(snapshot)).toBe(before); // o estado de entrada permanece o mesmo (PERDIDO)
    expect(snapshot.stageType).toBe('PERDIDO');
  });
  it('divergência com justificativa é aceita e registrada', () => {
    const r = decideCommercialMove({ snapshot: snap(), target: won, actor, now, finalNegotiatedValue: '900.00', justification: 'Desconto' });
    expect(r.ok && r.value.events[0]).toMatchObject({ type: 'CLOSED_WON', valueBefore: '1000.00', valueAfter: '900.00', justification: 'Desconto' });
  });
});
