import { describe, expect, it } from 'vitest';
import { computeTransition, transitionMessage } from '@/lib/funnel-gate';
import { buildPhases, facts, satisfiedFacts } from './support/arb-gate';

// Ordem: REUNIAO_MARCADA, RD, RP, GANHO, PERDIDO. PERDIDO (4) → GANHO (3) é "para trás" pela ordem.
const phases = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
const lost = phases[4];
const won = phases[3];
// Card perdido que nunca teve reunião realizada nem diagnóstico: esses requisitos não são reexigidos.
const closingFacts = (o = {}) => facts({ hasProposalPdf: true, confirmedPlan: true, originalProposalValue: '1000.00', finalNegotiatedValue: '900.00', ...o });
const run = (f: ReturnType<typeof facts>, extra: { originalProposalValue?: string } = {}, target = won, phs = phases) =>
  computeTransition({ phases: phs, source: phs.find((p) => p.stageType === 'PERDIDO')!, target, values: {}, hasAttachment: false, facts: f, ...extra });
const names = (r: ReturnType<typeof run>) => r.missingFields.map((field) => field.name);

describe('PERDIDO → GANHO é tratado como Fechamento', () => {
  it('fica pronto com PDF, plano, valor final e valor original, sem reexigir reunião ou diagnóstico', () => {
    const r = run(closingFacts());
    expect(r.ready).toBe(true);
    expect(r.attachment).toEqual({ required: true, present: true });
    expect(r.diagnostic.applies).toBe(false);
  });
  it('vale também quando GANHO vem depois de PERDIDO na ordem', () => {
    const swapped = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'PERDIDO', 'GANHO']);
    expect(run(closingFacts(), {}, swapped[4], swapped).ready).toBe(true);
    expect(names(run(closingFacts({ hasProposalPdf: false }), {}, swapped[4], swapped))).toContain('proposal-pdf');
  });
  it('o valor original pode vir do corpo quando ainda não foi congelado', () => {
    expect(names(run(closingFacts({ originalProposalValue: null })))).toContain('original-value');
    expect(run(closingFacts({ originalProposalValue: null }), { originalProposalValue: '1000.00' }).ready).toBe(true);
    expect(names(run(closingFacts({ originalProposalValue: null }), { originalProposalValue: '0.00' }))).toContain('original-value');
  });
  it.each([
    ['PDF da proposta', { hasProposalPdf: false }, 'proposal-pdf'],
    ['plano confirmado', { confirmedPlan: false }, 'confirmed-plan'],
    ['valor final', { finalNegotiatedValue: null }, 'final-value'],
    ['valor final zero', { finalNegotiatedValue: '0.00' }, 'final-value'],
    ['valor original', { originalProposalValue: null }, 'original-value'],
  ])('sem %s não fica pronto', (_label, override, pending) => {
    const r = run(closingFacts(override));
    expect(r.ready).toBe(false);
    expect(names(r)).toContain(pending);
    expect(transitionMessage(r, 'Ganho')).toMatch(/Para avançar para "Ganho"/);
  });
  it('campos obrigatórios da própria Etapa GANHO continuam exigidos', () => {
    const custom = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
    custom[3] = { ...custom[3], fields: [{ id: 'f1', name: 'contrato', label: 'Contrato', type: 'TEXT', required: true }] };
    expect(names(run(closingFacts(), {}, custom[3], custom))).toContain('contrato');
    expect(run(closingFacts(), {}, custom[3], custom).missingFields.map((f) => f.id)).toContain('f1');
  });
  it('não reexige reunião realizada, diagnóstico nem pula RD/RP', () => {
    const r = run(closingFacts({ meetings: [], fieldValues: {} }));
    expect(names(r)).not.toEqual(expect.arrayContaining(['rd-held']));
    expect(names(r).some((n) => n.startsWith('skipped-') || n === 'rp-held' || n === 'rd-scheduled')).toBe(false);
  });
  it('valores satisfeitos de ponta a ponta continuam prontos', () => {
    expect(run(satisfiedFacts()).ready).toBe(true);
  });
  it('Etapa NAO_CLASSIFICADA permanece com o comportamento legado (sem requisitos comerciais)', () => {
    const legacy = buildPhases(['NAO_CLASSIFICADA', 'NAO_CLASSIFICADA', 'NAO_CLASSIFICADA'], ['Ganho', 'Proposta', 'Perdido']);
    const r = computeTransition({ phases: legacy, source: legacy[2], target: legacy[0], values: {}, hasAttachment: false, facts: facts() });
    expect(r.missingFields).toEqual([]);
    expect(r.ready).toBe(true);
    // origem PERDIDO classificada → destino legado: nenhuma regra de fechamento
    const mixed = buildPhases(['REUNIAO_MARCADA', 'NAO_CLASSIFICADA', 'PERDIDO']);
    const r2 = computeTransition({ phases: mixed, source: mixed[2], target: mixed[1], values: {}, hasAttachment: false, facts: facts() });
    expect(r2.ready).toBe(true);
  });
});
