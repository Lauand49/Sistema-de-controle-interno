import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { computeTransition } from '@/lib/funnel-gate';
import { buildPhases, facts } from './support/arb-gate';

// Funil comercial misto: etapas legadas sem classificação e etapas oficiais RD/RP/GANHO/PERDIDO.
const mixed = buildPhases(['NAO_CLASSIFICADA', 'NAO_CLASSIFICADA', 'RD', 'NAO_CLASSIFICADA', 'RP', 'NAO_CLASSIFICADA', 'GANHO', 'PERDIDO']);
const go = (from: number, to: number, f = facts(), phs = mixed, unitCode?: string) =>
  computeTransition({ phases: phs, source: phs[from], target: phs[to], values: {}, hasAttachment: false, facts: f, unitCode });
const names = (r: ReturnType<typeof go>) => r.missingFields.map((x) => x.name);

describe('funil comercial misto: origem sem classificação', () => {
  it('avança para a etapa seguinte quando nada oficial é pulado', () => {
    expect(go(0, 1).ready).toBe(true);
    expect(go(0, 2).ready).toBe(true); // vai até a RD, sem pulá-la
    expect(go(3, 4).ready).toBe(true); // vai até a RP
  });
  it('não pula a RD oficial', () => {
    const r = go(0, 4);
    expect(r.ready).toBe(false);
    expect(names(r)).toContain('skipped-RD');
    expect(r.missingFields.find((x) => x.name === 'skipped-RD')?.label).toBe('O Card precisa passar pela etapa RD');
  });
  it('não pula a RP oficial', () => {
    const r = go(3, 6);
    expect(r.ready).toBe(false);
    expect(names(r)).toContain('skipped-RP');
  });
  it('createdDirectlyInRp continua sendo exceção só para a RD', () => {
    expect(names(go(0, 4, facts({ createdDirectlyInRp: true })))).not.toContain('skipped-RD');
    expect(names(go(0, 6, facts({ createdDirectlyInRp: true })))).toContain('skipped-RP');
  });
  it('destino PERDIDO não é barrado', () => {
    expect(names(go(0, 7))).not.toContain('skipped-RD');
  });
  it('destino sem classificação não é afetado', () => {
    expect(names(go(1, 5))).toEqual([]);
    expect(go(0, 3).ready).toBe(true); // pula a RD oficial, mas o destino é legado: regra antiga
    expect(go(0, 5).ready).toBe(true);
  });
  it('funil operacional (unidade que não é a de vendas) segue as regras normais', () => {
    expect(go(0, 4, facts(), mixed, 'GENTE').ready).toBe(true);
    expect(go(0, 4, facts(), mixed, 'NEGOCIOS').ready).toBe(false);
  });
  it('funil sem RD/RP oficial (legado ou só GANHO/PERDIDO) não é afetado', () => {
    const legacy = buildPhases(['NAO_CLASSIFICADA', 'NAO_CLASSIFICADA', 'NAO_CLASSIFICADA'], ['Reunião', 'Diagnóstico', 'Proposta']);
    expect(go(0, 2, facts(), legacy).missingFields).toEqual([]);
    const noOfficial = buildPhases(['NAO_CLASSIFICADA', 'NAO_CLASSIFICADA', 'OUTRA', 'GANHO']);
    expect(names(go(0, 2, facts(), noOfficial))).toEqual([]);
  });
  it('propriedade: origem sem classificação nunca fica pronta ao pular RD/RP oficial', () => {
    fc.assert(fc.property(fc.constantFrom(0, 1, 3, 5), fc.constantFrom(2, 4, 6), (from, to) => {
      fc.pre(from < to);
      const skipsRd = from < 2 && to > 2;
      const skipsRp = from < 4 && to > 4;
      // Plano e valor final informados: só as Etapas oficiais puladas barram (entrar em GANHO tem pendências próprias, abaixo).
      expect(go(from, to, facts({ confirmedPlan: true, finalNegotiatedValue: '1500.00' })).ready).toBe(!(skipsRd || skipsRp));
    }), { numRuns: 100 });
  });
});
describe('funil comercial misto: Etapa sem classificação → GANHO classificado é um Fechamento', () => {
  it('lista plano e valor final como pendências na simulação (não só como recusa do engine)', () => {
    const r = go(5, 6);
    expect(r.ready).toBe(false);
    expect(names(r)).toEqual(expect.arrayContaining(['confirmed-plan', 'final-value']));
  });
  it('plano confirmado e valor final positivo liberam o Fechamento', () => {
    expect(go(5, 6, facts({ confirmedPlan: true, finalNegotiatedValue: '1500.00' })).ready).toBe(true);
  });
  it('quando a Etapa legada "Proposta" fica no caminho, o PDF também é pendência e a versão nova do PDF o satisfaz', () => {
    const funil = buildPhases(['RD', 'NAO_CLASSIFICADA', 'NAO_CLASSIFICADA', 'GANHO'], ['Diagnóstico', 'Proposta', 'Contrato', 'Fechado/Ganho']);
    const pronto = { confirmedPlan: true, finalNegotiatedValue: '1500.00' };
    const semPdf = go(1, 3, facts({ ...pronto, hasProposalPdf: false }), funil);
    expect(semPdf.ready).toBe(false);
    expect(semPdf.attachment).toEqual({ required: true, present: false });
    expect(names(semPdf)).toContain('proposal-pdf');
    const comPdf = go(1, 3, facts({ ...pronto, hasProposalPdf: true }), funil);
    expect(comPdf.ready).toBe(true);
    expect(names(comPdf)).not.toContain('proposal-pdf');
  });
  it('funil operacional (outra unidade) não recebe as pendências de Fechamento', () => {
    expect(go(5, 6, facts(), mixed, 'GENTE').ready).toBe(true);
  });
  it('funil sem RD/RP oficial (só GANHO classificado) mantém a regra antiga', () => {
    const soGanho = buildPhases(['NAO_CLASSIFICADA', 'NAO_CLASSIFICADA', 'GANHO']);
    expect(names(go(1, 2, facts(), soGanho))).toEqual([]);
  });
});
