/** Tarefa 9.8 (R5.1, R5.3, R5.10): o diagnóstico por DOCUMENTO atende só com documento de reunião RD não oculta. */
import { describe, expect, it } from 'vitest';
import { computeTransition, type FlowPhase } from '@/lib/funnel-gate';
import type { CardGateFacts } from '@/lib/commercial/types';
import type { StageType } from '@/lib/stage-type';

const phase = (id: string, order: number, stageType: StageType, isFinal = false): FlowPhase => ({ id, name: `x-${id}`, order, stageType, isFinal, fields: [] });
const rd = phase('rd', 1, 'RD'); const rp = phase('rp', 2, 'RP'); const ganho = phase('ganho', 3, 'GANHO', true);
const PHASES = [phase('reu', 0, 'REUNIAO_MARCADA'), rd, rp, ganho];
const when = '2026-12-01T13:00:00.000Z';
type M = { type: 'RD' | 'RP'; scheduledAt: string | null; heldAt: string | null; hasDocument: boolean; hiddenAt?: string | null };
const meeting = (o: Partial<M> = {}): M => ({ type: 'RD', scheduledAt: when, heldAt: when, hasDocument: false, hiddenAt: null, ...o });
const facts = (meetings: M[], o: Partial<CardGateFacts> = {}): CardGateFacts => ({
  fieldValues: {}, hasProposalPdf: true, confirmedPlan: true, originalProposalValue: '1.00', finalNegotiatedValue: '1.00',
  createdDirectlyInRp: false, meetings, gainCurrent: false, legacyWon: false, ...o,
});
const leaveRd = (f: CardGateFacts) => computeTransition({ phases: PHASES, source: rd, target: rp, values: {}, hasAttachment: false, facts: f });
const names = (r: ReturnType<typeof leaveRd>) => r.missingFields.map((field) => field.name);

describe('diagnóstico por documento na saída da RD', () => {
  it('documento em reunião RD não oculta atende, sem registro de texto', () => {
    const r = leaveRd(facts([meeting({ hasDocument: true })]));
    expect(r.diagnostic.satisfied).toBe(true);
    expect(r.ready).toBe(true);
  });
  it('reunião RD sem documento não atende e informa o motivo', () => {
    const r = leaveRd(facts([meeting()]));
    expect(r.diagnostic.satisfied).toBe(false);
    expect(r.ready).toBe(false);
  });
  it('documento em reunião RD OCULTA não atende (nem a realização da reunião oculta)', () => {
    const r = leaveRd(facts([meeting({ hasDocument: true, hiddenAt: when })]));
    expect(r.diagnostic.satisfied).toBe(false);
    expect(names(r)).toContain('rd-held');
    expect(r.ready).toBe(false);
  });
  it('só a reunião oculta com documento não basta, mas outra reunião RD visível com documento atende', () => {
    const r = leaveRd(facts([meeting({ hasDocument: true, hiddenAt: when }), meeting({ hasDocument: true })]));
    expect(r.diagnostic.satisfied).toBe(true);
    expect(r.ready).toBe(true);
  });
  it('documento em reunião do tipo RP não atende o diagnóstico', () => {
    const r = leaveRd(facts([meeting(), meeting({ type: 'RP', hasDocument: true })]));
    expect(r.diagnostic.satisfied).toBe(false);
  });
  it('registro só com espaços não atende, mas com documento atende', () => {
    expect(leaveRd(facts([meeting()], { fieldValues: { diagnostic_conclusions: '   ' } })).diagnostic.satisfied).toBe(false);
    expect(leaveRd(facts([meeting({ hasDocument: true })], { fieldValues: { diagnostic_conclusions: '   ' } })).diagnostic.satisfied).toBe(true);
  });
  it('documento atende o diagnóstico mas a reunião RD ainda precisa estar realizada', () => {
    const r = leaveRd(facts([meeting({ heldAt: null, hasDocument: true })]));
    expect(r.diagnostic.satisfied).toBe(true);
    expect(names(r)).toContain('rd-held');
  });
  it('PERDIDO e movimento para trás dispensam o diagnóstico', () => {
    const lost = phase('lost', 4, 'PERDIDO', true);
    expect(computeTransition({ phases: [...PHASES, lost], source: rd, target: lost, values: {}, hasAttachment: false, facts: facts([]) }).ready).toBe(true);
  });
});

describe('Card criado direto na RP (R5.10, R5.11)', () => {
  const leaveRp = (meetings: M[]) => computeTransition({ phases: PHASES, source: rp, target: ganho, values: {}, hasAttachment: false, facts: facts([meeting({ type: 'RP', hasDocument: false }), ...meetings], { createdDirectlyInRp: true }) });
  it('documento da reunião RD registrada na RP satisfaz o diagnóstico sem mudar de Etapa', () => {
    const r = leaveRp([meeting({ hasDocument: true })]);
    expect(r.diagnostic.applies).toBe(true);
    expect(r.diagnostic.satisfied).toBe(true);
    expect(r.ready).toBe(true);
  });
  it('sem reunião RD realizada ou sem diagnóstico a saída da RP é recusada', () => {
    const r = leaveRp([]);
    expect(r.diagnostic.satisfied).toBe(false);
    expect(names(r as any)).toContain('rd-held');
    expect(r.ready).toBe(false);
  });
  it('documento em reunião RD oculta não conta', () => {
    const r = leaveRp([meeting({ hasDocument: true, hiddenAt: when })]);
    expect(r.diagnostic.satisfied).toBe(false);
    expect(r.ready).toBe(false);
  });
});

/**
 * R5.1 a R5.3, R5.8, D-22: com o campo "Conclusão do diagnóstico" configurado como OBRIGATÓRIO, o documento de reunião RD
 * não oculta dispensa o texto (o gate não o lista como campo pendente); sem texto e sem documento ele continua pendente.
 */
describe('campo obrigatório "Conclusão do diagnóstico" com documento (R5.1 a R5.3, D-22)', () => {
  const field = (id: string, name: string) => ({ id, name, label: name === 'diagnostic_conclusions' ? 'Conclusão do diagnóstico' : 'Necessidade do cliente', type: 'TEXTAREA', required: true, options: null });
  const CONC = field('f-conc', 'diagnostic_conclusions');
  const NEED = field('f-need', 'client_need');
  const rdWithFields: FlowPhase = { ...rd, fields: [CONC, NEED] };
  const phases = [PHASES[0], rdWithFields, rp, ganho];
  const filledOthers = { 'f-need': 'Integrar sistemas' };
  const leave = (f: CardGateFacts, values: Record<string, unknown> = filledOthers) =>
    computeTransition({ phases, source: rdWithFields, target: rp, values, hasAttachment: false, facts: f });
  const conclusionPending = (r: ReturnType<typeof leave>) => r.missingFields.filter((field) => field.name === 'diagnostic_conclusions');

  it('só o documento (campo de texto vazio ou ausente) deixa a saída pronta, sem listar o campo como pendente', () => {
    const r = leave(facts([meeting({ hasDocument: true })]));
    expect(r.requiredFields.map((f) => f.id)).toContain('f-conc');
    expect(r.missingFields).toEqual([]);
    expect(r.diagnostic).toMatchObject({ applies: true, satisfied: true });
    expect(r.ready).toBe(true);
  });

  it('campo só com espaços, tabulação ou quebra de linha mais documento: pronto', () => {
    for (const blank of ['   ', '\t', '\n', ' \r\n\t ']) {
      const r = leave(facts([meeting({ hasDocument: true })]), { ...filledOthers, 'f-conc': blank });
      expect(r.missingFields, JSON.stringify(blank)).toEqual([]);
      expect(r.ready, JSON.stringify(blank)).toBe(true);
    }
  });

  it('sem documento e sem texto: o diagnóstico e o campo obrigatório continuam pendentes, uma vez só', () => {
    const r = leave(facts([meeting()]));
    expect(r.diagnostic).toMatchObject({ applies: true, satisfied: false, reason: 'NONE_FILLED' });
    expect(conclusionPending(r)).toHaveLength(1);
    expect(names(r)).toEqual(['diagnostic_conclusions']);
    expect(r.ready).toBe(false);
    const blank = leave(facts([meeting()]), { ...filledOthers, 'f-conc': '   ' });
    expect(conclusionPending(blank)).toHaveLength(1);
    expect(blank.ready).toBe(false);
  });

  it('só com texto (sem documento) também fica pronto', () => {
    const r = leave(facts([meeting()]), { ...filledOthers, 'f-conc': 'Cliente precisa de integração.' });
    expect(r.missingFields).toEqual([]);
    expect(r.ready).toBe(true);
  });

  it('documento de reunião RD OCULTA ou de reunião RP não dispensa o campo', () => {
    for (const meetings of [[meeting({ hasDocument: true, hiddenAt: when })], [meeting(), meeting({ type: 'RP', hasDocument: true })]]) {
      const r = leave(facts(meetings));
      expect(conclusionPending(r)).toHaveLength(1);
      expect(r.diagnostic.satisfied).toBe(false);
      expect(r.ready).toBe(false);
    }
  });

  it('os demais campos obrigatórios da RD continuam exigidos, mesmo com o documento', () => {
    const r = leave(facts([meeting({ hasDocument: true })]), {});
    expect(r.missingFields.map((f) => f.id)).toEqual(['f-need']);
    expect(r.ready).toBe(false);
  });

  it('o documento não dispensa a reunião RD realizada', () => {
    const r = leave(facts([meeting({ heldAt: null, hasDocument: true })]));
    expect(names(r)).toEqual(['rd-held']);
  });

  it('PERDIDO e movimento para trás seguem sem exigir o campo', () => {
    const lost = phase('lost', 4, 'PERDIDO', true);
    const r = computeTransition({ phases: [...phases, lost], source: rdWithFields, target: lost, values: {}, hasAttachment: false, facts: facts([]) });
    expect(r.ready).toBe(true);
    expect(computeTransition({ phases, source: rdWithFields, target: phases[0], values: {}, hasAttachment: false, facts: facts([]) }).ready).toBe(true);
  });

  describe('Etapa NAO_CLASSIFICADA (regra antiga, F-10, R5.9)', () => {
    const legacy = (name: string, order: number, fields: ReturnType<typeof field>[] = [], isFinal = false): FlowPhase => ({ id: `l${order}`, name, order, isFinal, fields });
    const lDiag = legacy('Diagnóstico', 1, [CONC, NEED]);
    const lPhases = [legacy('Reunião marcada', 0), lDiag, legacy('Proposta', 2)];
    const run = (values: Record<string, unknown>, meetings: M[]) =>
      computeTransition({ phases: lPhases, source: lDiag, target: lPhases[2], values, hasAttachment: false, facts: facts(meetings) });

    it('o documento NÃO dispensa o campo obrigatório nem satisfaz o diagnóstico', () => {
      const r = run(filledOthers, [meeting({ hasDocument: true })]);
      expect(r.missingFields.map((f) => f.id)).toEqual(['f-conc']);
      expect(r.diagnostic.satisfied).toBe(true); // "ao menos um campo do Diagnóstico preenchido": `client_need`
      expect(r.ready).toBe(false);
      const none = run({}, [meeting({ hasDocument: true })]);
      expect(none.missingFields.map((f) => f.id)).toEqual(['f-conc', 'f-need']);
      expect(none.diagnostic).toMatchObject({ satisfied: false, reason: 'NONE_FILLED' });
    });
  });

  describe('Card criado direto na RP, saída da RP (R5.10)', () => {
    // O campo vive na Etapa RD (anterior à RP): a saída da RP não o lista como pendência; o requisito `diagnostic` decide.
    const leaveRp = (meetings: M[], pipeline: FlowPhase[], source: FlowPhase) =>
      computeTransition({ phases: pipeline, source, target: ganho, values: {}, hasAttachment: false, facts: facts([meeting({ type: 'RP' }), ...meetings], { createdDirectlyInRp: true }) });

    it('documento da reunião RD atende o diagnóstico e o campo obrigatório da RD não trava a saída', () => {
      const r = leaveRp([meeting({ hasDocument: true })], phases, rp);
      expect(r.diagnostic).toMatchObject({ applies: true, satisfied: true });
      expect(conclusionPending(r)).toEqual([]);
      expect(r.ready).toBe(true);
    });

    it('sem documento e sem texto o diagnóstico continua pendente, sem duplicar o campo', () => {
      const r = leaveRp([meeting()], phases, rp);
      expect(r.diagnostic).toMatchObject({ applies: true, satisfied: false });
      expect(conclusionPending(r)).toHaveLength(0);
      expect(r.ready).toBe(false);
    });

    it('mesmo quando a própria RP traz o campo obrigatório, o documento da RD o dispensa e documento oculto não', () => {
      const rpWithField: FlowPhase = { ...rp, fields: [CONC] };
      const custom = [PHASES[0], rd, rpWithField, ganho];
      const withDoc = leaveRp([meeting({ hasDocument: true })], custom, rpWithField);
      expect(withDoc.missingFields).toEqual([]);
      expect(withDoc.ready).toBe(true);
      const hidden = leaveRp([meeting({ hasDocument: true, hiddenAt: when })], custom, rpWithField);
      expect(conclusionPending(hidden)).toHaveLength(1);
      expect(hidden.ready).toBe(false);
    });
  });
});
