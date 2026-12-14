/**
 * Tarefa 3.5: gate de passagem por Tipo_de_Etapa (R1.4, R4.1 a R4.3, R4.6, R5.1 a R5.5, R5.7, R5.10, R7.1, R7.4, R7.5, R17.5).
 * Complementa (sem repetir) `gate-stage-requirements.test.ts` e `gate-diagnostic-document.test.ts`, que já cobrem a
 * saída da RD por registro/documento, o documento de reunião oculta, o Card criado direto na RP e o pulo de RD/RP.
 */
import { describe, expect, it } from 'vitest';
import { computeTransition, transitionMessage, type FlowPhase } from '@/lib/funnel-gate';
import type { StageType } from '@/lib/stage-type';
import { WHEN, buildPhases, facts, meeting, satisfiedFacts } from './support/arb-gate';

const TYPES: StageType[] = ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO'];
const [REU, RD, RP, GANHO, PERDIDO] = [0, 1, 2, 3, 4];

type Facts = ReturnType<typeof facts>;
function go(phases: FlowPhase[], from: number, to: number, f: Facts, extra: { values?: Record<string, unknown>; originalProposalValue?: string } = {}) {
  return computeTransition({ phases, source: phases[from], target: phases[to], values: extra.values ?? {}, hasAttachment: false, facts: f, originalProposalValue: extra.originalProposalValue });
}
const names = (r: ReturnType<typeof go>) => r.missingFields.map((field) => field.name);

describe('REUNIAO_MARCADA → RD: reunião RD com data marcada', () => {
  const phases = buildPhases(TYPES);

  it('sem reunião, ou só com reunião RP marcada, não sai', () => {
    expect(names(go(phases, REU, RD, facts()))).toEqual(['rd-scheduled']);
    expect(names(go(phases, REU, RD, facts({ meetings: [meeting('RP', { scheduledAt: WHEN })] })))).toEqual(['rd-scheduled']);
  });

  it('reunião RD marcada atende; reunião RD oculta não atende', () => {
    expect(go(phases, REU, RD, facts({ meetings: [meeting('RD', { scheduledAt: WHEN })] })).ready).toBe(true);
    expect(names(go(phases, REU, RD, facts({ meetings: [meeting('RD', { scheduledAt: WHEN, hiddenAt: WHEN })] })))).toEqual(['rd-scheduled']);
    expect(go(phases, REU, RD, facts({ meetings: [meeting('RD', { scheduledAt: WHEN, hiddenAt: WHEN }), meeting('RD', { scheduledAt: WHEN })] })).ready).toBe(true);
  });

  it('reunião RD sem data marcada não atende', () => {
    expect(names(go(phases, REU, RD, facts({ meetings: [meeting('RD')] })))).toEqual(['rd-scheduled']);
  });
});

describe('RD → RP e RP → saída: reunião só marcada não libera', () => {
  const phases = buildPhases(TYPES);
  const diagnosed = { fieldValues: { diagnostic_conclusions: 'ok' } };

  it('RD só marcada não libera a saída da RD (mesmo com diagnóstico)', () => {
    const r = go(phases, RD, RP, facts({ ...diagnosed, meetings: [meeting('RD', { scheduledAt: WHEN })] }));
    expect(names(r)).toEqual(['rd-held']);
    expect(r.diagnostic.satisfied).toBe(true);
  });

  it('RP só marcada não libera a saída da RP', () => {
    const r = go(phases, RP, GANHO, satisfiedFacts({ meetings: [meeting('RP', { scheduledAt: WHEN })] }));
    expect(names(r)).toEqual(['rp-held']);
    expect(r.ready).toBe(false);
  });

  it('reunião realizada oculta não libera a saída (RD e RP)', () => {
    expect(names(go(phases, RD, RP, facts({ ...diagnosed, meetings: [meeting('RD', { heldAt: WHEN, hiddenAt: WHEN })] })))).toContain('rd-held');
    expect(names(go(phases, RP, GANHO, satisfiedFacts({ meetings: [meeting('RP', { heldAt: WHEN, hiddenAt: WHEN })] })))).toContain('rp-held');
  });

  it('diagnóstico só com espaços, tabulação ou quebra de linha não atende', () => {
    for (const blank of ['   ', '\t', '\n', ' \r\n\t ']) {
      const r = go(phases, RD, RP, facts({ fieldValues: { diagnostic_conclusions: blank }, meetings: [meeting('RD', { heldAt: WHEN })] }));
      expect(r.diagnostic.satisfied, JSON.stringify(blank)).toBe(false);
      expect(r.ready).toBe(false);
    }
  });
});

describe('RP: saída (valor original, PDF, plano, valor final)', () => {
  const phases = buildPhases(TYPES);
  const base = satisfiedFacts({ originalProposalValue: null });

  it('primeira saída sem valor original informado é recusada; informado e válido libera', () => {
    expect(names(go(phases, RP, GANHO, base))).toEqual(['original-value']);
    expect(go(phases, RP, GANHO, base, { originalProposalValue: '1500.00' }).ready).toBe(true);
  });

  it.each(['0.00', '-5.00', '10,00', '10', 'R$ 10', ''])('valor original informado "%s" não é número maior que zero com duas casas', (value) => {
    expect(names(go(phases, RP, GANHO, base, { originalProposalValue: value }))).toContain('original-value');
  });

  it('valor original já congelado no Card não é pedido de novo, nem informado', () => {
    expect(go(phases, RP, GANHO, satisfiedFacts({ originalProposalValue: '800.00' })).ready).toBe(true);
    expect(go(phases, RP, GANHO, satisfiedFacts({ originalProposalValue: '800.00' }), { originalProposalValue: 'lixo' }).ready).toBe(true);
  });

  it('valor original só é exigido ao sair da RP, não nas outras saídas', () => {
    expect(names(go(phases, RD, RP, facts({ fieldValues: { diagnostic_conclusions: 'ok' }, meetings: [meeting('RD', { heldAt: WHEN })] })))).not.toContain('original-value');
  });

  it('entrar em GANHO exige plano confirmado e valor final negociado maior que zero', () => {
    const r = go(phases, RP, GANHO, satisfiedFacts({ confirmedPlan: false, finalNegotiatedValue: null }));
    expect(names(r)).toEqual(['confirmed-plan', 'final-value']);
    for (const bad of ['0.00', '-1.00', 'abc', '900,00', '']) {
      expect(names(go(phases, RP, GANHO, satisfiedFacts({ finalNegotiatedValue: bad }))), bad).toEqual(['final-value']);
    }
  });

  it('sem valor final nos fatos, o valor digitado no campo final_value da Etapa de ganho é lido', () => {
    const withField = buildPhases(TYPES).map((phase) =>
      phase.stageType === 'GANHO' ? { ...phase, fields: [{ id: 'f-final', name: 'final_value', label: 'Valor final', type: 'CURRENCY', required: true }] } : phase,
    );
    const noFinal = satisfiedFacts({ finalNegotiatedValue: null });
    expect(go(withField, RP, GANHO, noFinal, { values: { 'f-final': '900.00' } }).ready).toBe(true);
    expect(names(go(withField, RP, GANHO, noFinal, { values: { 'f-final': '900,00' } }))).toEqual(['final-value']);
    expect(names(go(withField, RP, GANHO, noFinal, {}))).toEqual(expect.arrayContaining(['final-value']));
  });

  it('plano e valor final só são exigidos para GANHO, não para outra Etapa depois da RP', () => {
    const phasesWithOutra = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'OUTRA', 'GANHO', 'PERDIDO']);
    const r = go(phasesWithOutra, RP, 3, satisfiedFacts({ confirmedPlan: false, finalNegotiatedValue: null }));
    expect(r.ready).toBe(true);
  });
});

describe('GANHO e PERDIDO como destino: campos da própria Etapa', () => {
  const field = (id: string, name: string, required: boolean) => ({ id, name, label: name, type: 'TEXT', required, options: null });
  const phases = buildPhases(TYPES).map((phase) => {
    if (phase.stageType === 'GANHO') return { ...phase, fields: [field('g-date', 'closing_date', true), field('g-notes', 'closing_notes', false)] };
    if (phase.stageType === 'PERDIDO') return { ...phase, fields: [field('l-reason', 'loss_reason', true), field('l-notes', 'loss_notes', false)] };
    return phase;
  });

  it('GANHO exige os campos obrigatórios da Etapa de ganho e lista os opcionais', () => {
    const r = go(phases, RP, GANHO, satisfiedFacts());
    expect(r.missingFields.map((f) => f.id)).toEqual(['g-date']);
    expect(r.optionalFields.map((f) => f.id)).toEqual(['g-notes']);
    expect(r.isConclusion).toBe(true);
    expect(go(phases, RP, GANHO, satisfiedFacts(), { values: { 'g-date': '2026-12-01' } }).ready).toBe(true);
  });

  it('PERDIDO dispensa reunião, diagnóstico, PDF e plano, mas exige o motivo da perda', () => {
    for (const from of [REU, RD, RP]) {
      const r = go(phases, from, PERDIDO, facts());
      expect(r.diagnostic.applies).toBe(false);
      expect(r.attachment.required).toBe(false);
      expect(r.missingFields.map((f) => f.id)).toEqual(['l-reason']);
      expect(r.isConclusion).toBe(true);
      expect(go(phases, from, PERDIDO, facts(), { values: { 'l-reason': 'Preço' } }).ready).toBe(true);
    }
  });
});

describe('movimento para trás e reordenação', () => {
  const phases = buildPhases(TYPES);

  it('para trás (inclusive a partir de GANHO) e na mesma Etapa não exigem nada', () => {
    for (const [from, to] of [[RP, RD], [RP, REU], [GANHO, RP], [GANHO, REU], [RD, REU]]) {
      const r = go(phases, from, to, facts());
      expect(r, `${from}→${to}`).toMatchObject({ direction: 'backward', ready: true, fields: [], missingFields: [] });
      expect(r.attachment.required).toBe(false);
      expect(r.diagnostic.applies).toBe(false);
    }
    expect(go(phases, RD, RD, facts())).toMatchObject({ direction: 'same', ready: true, missingFields: [] });
  });
});

describe('renomear a Etapa não muda o resultado (R1.5)', () => {
  const requirements = (names: string[]) => {
    const phases = buildPhases(TYPES, names);
    return {
      leaveRd: go(phases, RD, RP, facts({ meetings: [meeting('RD', { heldAt: WHEN })] })),
      leaveRp: go(phases, RP, GANHO, satisfiedFacts({ hasProposalPdf: false })),
      skip: go(phases, REU, RP, facts()),
    };
  };
  const strip = (r: ReturnType<typeof requirements>) =>
    JSON.parse(JSON.stringify(r, (key, value) => (key === 'name' && typeof value === 'string' && !/^[a-z-]+$/.test(value) ? undefined : value)));

  it('nomes em outro idioma, vazios ou com as palavras antigas dão o mesmo resultado', () => {
    const original = strip(requirements(['Reunião marcada', 'Diagnóstico', 'Proposta', 'Fechado/Ganho', 'Perdido']));
    expect(strip(requirements(['Meeting', 'Discovery', 'Quote', 'Won', 'Lost']))).toEqual(original);
    expect(strip(requirements(['', '', '', '', '']))).toEqual(original);
    expect(strip(requirements(['Proposta', 'Perdido', 'Diagnóstico', 'Reunião', 'Ganho']))).toEqual(original);
  });

  it('uma Etapa OUTRA chamada "Diagnóstico" não trava a passagem da Reunião marcada para a RD (nome só como rótulo)', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'OUTRA', 'RD', 'RP', 'GANHO', 'PERDIDO'], ['Reunião marcada', 'Diagnóstico interno', 'x', 'y', 'z', 'w']);
    const r = go(phases, 0, 2, facts({ meetings: [meeting('RD', { scheduledAt: WHEN })] }));
    expect(r.diagnostic.applies).toBe(false);
    expect(r.ready).toBe(true);
  });

  it('o destino PERDIDO é reconhecido pelo tipo, mesmo com outro nome, ao passar por uma Etapa chamada "Diagnóstico"', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'OUTRA', 'RD', 'RP', 'GANHO', 'PERDIDO'], ['Reunião marcada', 'Diagnóstico', 'a', 'b', 'c', 'Encerrado']);
    const r = go(phases, 0, 5, facts());
    expect(r.diagnostic.applies).toBe(false);
    expect(r.ready).toBe(true);
  });
});

describe('funil sem RD e sem RP (R17.5)', () => {
  it('funil sem RD: a RP sai sem pendência de RD e a Reunião marcada passa para a RP', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RP', 'GANHO', 'PERDIDO']);
    const toRp = go(phases, 0, 1, facts({ meetings: [meeting('RD', { scheduledAt: WHEN })] }));
    expect(names(toRp)).toEqual([]);
    expect(toRp.ready).toBe(true);
    const leaveRp = go(phases, 1, 2, satisfiedFacts());
    expect(leaveRp.ready).toBe(true);
    expect(names(leaveRp)).not.toContain('skipped-RD');
  });

  it('funil sem RP: sair da RD para GANHO não pede RP, PDF nem valor original', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RD', 'GANHO', 'PERDIDO']);
    const r = go(phases, 1, 2, satisfiedFacts({ hasProposalPdf: false, originalProposalValue: null }));
    expect(names(r)).not.toContain('skipped-RP');
    expect(names(r)).not.toContain('proposal-pdf');
    expect(names(r)).not.toContain('original-value');
    expect(r.attachment.required).toBe(false);
    expect(r.ready).toBe(true);
  });

  it('Card criado direto na RP, em funil sem Etapa RD: a saída da RP ainda exige a RD realizada e o diagnóstico (R5.10)', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RP', 'GANHO', 'PERDIDO']);
    const blocked = go(phases, 1, 2, satisfiedFacts({ createdDirectlyInRp: true, fieldValues: {}, meetings: [meeting('RP', { heldAt: WHEN })] }));
    expect(names(blocked)).toEqual(['rd-held']);
    expect(blocked.diagnostic).toMatchObject({ applies: true, satisfied: false, phase: { id: 'p1' } });
    const done = go(phases, 1, 2, satisfiedFacts({ createdDirectlyInRp: true }));
    expect(done.ready).toBe(true);
  });

  it('Etapa OUTRA no meio não gera pendência de reunião, diagnóstico nem PDF', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'OUTRA', 'GANHO', 'PERDIDO']);
    const r = go(phases, 1, 2, satisfiedFacts({ hasProposalPdf: false, originalProposalValue: null }));
    expect(r.ready).toBe(true);
  });
});

describe('pendências comerciais em português', () => {
  const phases = buildPhases(TYPES);
  const labelOf = (r: ReturnType<typeof go>, name: string) => r.missingFields.find((f) => f.name === name)?.label;

  it('cada pendência tem rótulo próprio, em português, e id comercial reservado', () => {
    const rdScheduled = go(phases, REU, RD, facts());
    expect(labelOf(rdScheduled, 'rd-scheduled')).toBe('Agendar a reunião de diagnóstico (RD)');
    const rdHeld = go(phases, RD, RP, facts());
    expect(labelOf(rdHeld, 'rd-held')).toBe('Registrar a realização da reunião de diagnóstico (RD)');
    const rp = go(phases, RP, GANHO, facts());
    expect(labelOf(rp, 'rp-held')).toBe('Registrar a realização da reunião de proposta (RP)');
    expect(labelOf(rp, 'proposal-pdf')).toBe('Anexar o PDF da proposta');
    expect(labelOf(rp, 'original-value')).toBe('Informar e confirmar o valor original da proposta');
    expect(labelOf(rp, 'confirmed-plan')).toBe('Plano do projeto confirmado pela Diretoria de Projetos');
    expect(labelOf(rp, 'final-value')).toBe('Informar um valor final negociado maior que zero');
    for (const field of [...rdScheduled.missingFields, ...rdHeld.missingFields, ...rp.missingFields]) {
      expect(field.id).toBe(`__commercial:${field.name}`);
      expect(field.required).toBe(true);
    }
  });

  it('a mensagem do servidor cita a Etapa de destino e a primeira pendência comercial', () => {
    expect(transitionMessage(go(phases, REU, RD, facts()), 'Diagnóstico')).toBe('Para avançar para "Diagnóstico", agendar a reunião de diagnóstico (RD).');
    expect(transitionMessage(go(phases, REU, RP, facts()), 'Proposta')).toMatch(/^Para avançar para "Proposta", /);
    expect(transitionMessage(go(phases, RD, RP, satisfiedFacts({ meetings: [] })), 'Proposta')).toMatch(/^Para avançar para "Proposta", registrar a realização da reunião de diagnóstico/);
  });

  it('não repete a mesma pendência, mesmo quando duas regras a geram', () => {
    // Card criado direto na RP: a RD realizada é pedida pela regra da RP e não pela da RD; aparece uma única vez.
    const r = go(phases, RP, GANHO, satisfiedFacts({ createdDirectlyInRp: true, meetings: [meeting('RP', { heldAt: WHEN })] }));
    expect(names(r).filter((name) => name === 'rd-held')).toHaveLength(1);
  });
});
