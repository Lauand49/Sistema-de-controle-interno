/** Tarefa 3.1: requisitos de passagem por Tipo_de_Etapa em computeTransition (funil classificado). */
import { describe, expect, it } from 'vitest';
import { computeTransition, type FlowPhase } from '@/lib/funnel-gate';
import type { CardGateFacts } from '@/lib/commercial/types';
import type { StageType } from '@/lib/stage-type';

const phase = (id: StageType | string, order: number, stageType: StageType, isFinal = false): FlowPhase => ({ id, name: `x-${id}`, order, stageType, isFinal, fields: [] });
const P = {
  reu: phase('reu', 0, 'REUNIAO_MARCADA'), rd: phase('rd', 1, 'RD'), rp: phase('rp', 2, 'RP'),
  ganho: phase('ganho', 3, 'GANHO', true), perdido: phase('perdido', 4, 'PERDIDO', true),
};
const ALL = Object.values(P);
const when = '2026-12-01T13:00:00.000Z';
const rd = (o: Partial<{ scheduledAt: string | null; heldAt: string | null; hasDocument: boolean }> = {}) => ({ type: 'RD' as const, scheduledAt: when, heldAt: null, hasDocument: false, ...o });
const rp = (o: Partial<{ scheduledAt: string | null; heldAt: string | null }> = {}) => ({ type: 'RP' as const, scheduledAt: when, heldAt: null, hasDocument: false, ...o });
const facts = (o: Partial<CardGateFacts> = {}): CardGateFacts => ({
  fieldValues: {}, hasProposalPdf: false, confirmedPlan: false, originalProposalValue: null, finalNegotiatedValue: null,
  createdDirectlyInRp: false, meetings: [], gainCurrent: false, legacyWon: false, ...o,
});
const run = (source: FlowPhase, target: FlowPhase, f: CardGateFacts, extra: { phases?: FlowPhase[]; originalProposalValue?: string } = {}) =>
  computeTransition({ phases: extra.phases ?? ALL, source, target, values: {}, hasAttachment: false, facts: f, originalProposalValue: extra.originalProposalValue });
const names = (r: ReturnType<typeof run>) => r.missingFields.map((f) => f.name);

describe('gate por Tipo_de_Etapa', () => {
  it('REUNIAO_MARCADA exige RD agendada', () => {
    expect(names(run(P.reu, P.rd, facts()))).toContain('rd-scheduled');
    expect(run(P.reu, P.rd, facts({ meetings: [rd()] })).ready).toBe(true);
  });

  it('RD exige RD realizada e diagnóstico (registro ou documento)', () => {
    const r = run(P.rd, P.rp, facts({ meetings: [rd()] }));
    expect(names(r)).toContain('rd-held');
    expect(r.diagnostic.satisfied).toBe(false);
    expect(run(P.rd, P.rp, facts({ meetings: [rd({ heldAt: when })], fieldValues: { diagnostic_conclusions: '   ' } })).ready).toBe(false);
    expect(run(P.rd, P.rp, facts({ meetings: [rd({ heldAt: when })], fieldValues: { diagnostic_conclusions: 'Ok' } })).ready).toBe(true);
    expect(run(P.rd, P.rp, facts({ meetings: [rd({ heldAt: when, hasDocument: true })] })).ready).toBe(true);
  });

  it('RP para GANHO exige RP realizada, PDF, valor original, plano e valor final', () => {
    const r = run(P.rp, P.ganho, facts());
    expect(names(r)).toEqual(expect.arrayContaining(['rp-held', 'proposal-pdf', 'original-value', 'confirmed-plan', 'final-value']));
    const ok = facts({ meetings: [rp({ heldAt: when })], hasProposalPdf: true, originalProposalValue: '1000.00', confirmedPlan: true, finalNegotiatedValue: '900.00' });
    expect(run(P.rp, P.ganho, ok).ready).toBe(true);
    expect(names(run(P.rp, P.ganho, { ...ok, finalNegotiatedValue: '0.00' }))).toEqual(['final-value']);
  });

  it('RP para fora de GANHO exige valor original ainda não congelado, informado agora', () => {
    const base = facts({ meetings: [rp({ heldAt: when })], hasProposalPdf: true });
    const phases = [P.rp, phase('out', 3, 'OUTRA')];
    expect(names(run(P.rp, phases[1], base, { phases }))).toEqual(['original-value']);
    expect(run(P.rp, phases[1], base, { phases, originalProposalValue: '500.00' }).ready).toBe(true);
  });

  it('Card criado direto na RP exige diagnóstico e RD realizada na saída da RP', () => {
    const base = facts({ createdDirectlyInRp: true, meetings: [rp({ heldAt: when })], hasProposalPdf: true, originalProposalValue: '1.00', confirmedPlan: true, finalNegotiatedValue: '1.00' });
    const r = run(P.rp, P.ganho, base);
    expect(names(r)).toContain('rd-held');
    expect(r.diagnostic.satisfied).toBe(false);
    const done = { ...base, fieldValues: { diagnostic_conclusions: 'x' }, meetings: [rp({ heldAt: when }), rd({ heldAt: when })] };
    expect(run(P.rp, P.ganho, done).ready).toBe(true);
  });

  it('não permite pular RD nem RP', () => {
    expect(names(run(P.reu, P.rp, facts({ meetings: [rd()] })))).toContain('skipped-RD');
    expect(names(run(P.rd, P.ganho, facts({ meetings: [rd({ heldAt: when })], fieldValues: { diagnostic_conclusions: 'x' } })))).toContain('skipped-RP');
  });

  it('PERDIDO e movimentos para trás dispensam os requisitos', () => {
    expect(run(P.rd, P.perdido, facts()).ready).toBe(true);
    expect(run(P.rp, P.perdido, facts()).ready).toBe(true);
    expect(run(P.rp, P.rd, facts()).ready).toBe(true);
  });

  it('OUTRA e funil sem RD/RP não geram erro', () => {
    const outra = phase('outra', 1, 'OUTRA');
    expect(run(P.reu, outra, facts({ meetings: [rd()] }), { phases: [P.reu, outra, P.ganho] }).ready).toBe(true);
    expect(run(outra, P.ganho, facts({ confirmedPlan: true, finalNegotiatedValue: '10.00', originalProposalValue: '10.00', hasProposalPdf: true }), { phases: [P.reu, outra, P.ganho] }).missingFields.map((f) => f.name)).not.toContain('skipped-RP');
  });
});
