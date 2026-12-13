/**
 * Rascunho do plano sugerido pela IA (tarefa 7.3; cobre também a 7.14): só unidades existentes, com evidência, sem prazo
 * nem quantidade de pessoas, validado por schema, e nada de dados do Card ou do catálogo de unidades vai à IA (R8.8, R8.13,
 * R8.16, D-43).
 */
import { describe, expect, it, vi } from 'vitest';
import { buildProposalPrompt, extractProposalFromPdf, matchPlanUnits, parseProposalResponse } from '@/lib/proposal-extraction';

const UNIDADES = [
  { code: 'DESIGN', name: 'Design e Concepção' },
  { code: 'DADOS', name: 'Dados e Inteligência' },
  { code: 'TECNOLOGIA', name: 'Tecnologia e Software' },
  { code: 'ENGENHARIA', name: 'Engenharia e Inovação' },
];
const candidato = (name: string, order: number, evidence = `trecho sobre ${name}`) => ({ name, order, evidence });
const resposta = (unidadesPlano: unknown) => JSON.stringify({ valorProposto: 100, escopo: 'x', validadeData: null, dataEnvio: null, observacoes: null, unidadesPlano });

describe('matchPlanUnits (função pura de correspondência)', () => {
  it('associa nome completo, nome parcial por palavras inteiras e código, sem acento nem caixa, na ordem da sequência', () => {
    const r = matchPlanUnits([candidato('tecnologia e software', 2), candidato('Design', 1), candidato('DADOS', 3)], UNIDADES);
    expect(r.map((u) => [u.unitCode, u.order])).toEqual([['DESIGN', 1], ['TECNOLOGIA', 2], ['DADOS', 3]]);
    expect(r[0]).toEqual({ unitCode: 'DESIGN', unitName: 'Design e Concepção', order: 1, evidence: 'trecho sobre Design' });
  });

  it('nome sem unidade correspondente, curto, no meio de palavra, ambíguo ou repetido fica sem sugestão', () => {
    const r = matchPlanUnits([
      candidato('Unidade inexistente', 1),
      candidato('ad', 2), // curto
      candidato('ado', 3), // pedaço de "Dados", não palavra inteira
      candidato('e', 4),
      candidato('Inovação e Dados', 5), // não é nome nem código de unidade
      candidato('Design', 6),
      candidato('Design e Concepção', 7), // mesma unidade já sugerida
    ], UNIDADES);
    expect(r.map((u) => u.unitCode)).toEqual(['DESIGN']);
    const ambiguas = matchPlanUnits([candidato('Software', 1)], [{ code: 'A', name: 'Software Livre' }, { code: 'B', name: 'Software Embarcado' }]);
    expect(ambiguas).toEqual([]);
  });

  it('sem unidades cadastradas ou sem candidatos devolve lista vazia', () => {
    expect(matchPlanUnits([candidato('Design', 1)], [])).toEqual([]);
    expect(matchPlanUnits([], UNIDADES)).toEqual([]);
  });
});

describe('parseProposalResponse: unidadesPlano', () => {
  it('guarda só nome, ordem e evidência: prazo e quantidade de pessoas vindos da IA são descartados', () => {
    const r = parseProposalResponse(resposta([{ nome: 'Design', ordem: 1, evidencia: 'Design começa primeiro.', prazo: '2027-06-30', pessoas: 3, dueDate: '2027-06-30', plannedSize: 3 }]));
    expect(r?.planUnits).toEqual([{ name: 'Design', order: 1, evidence: 'Design começa primeiro.' }]);
    expect(JSON.stringify(r?.planUnits)).not.toMatch(/prazo|pessoas|dueDate|plannedSize|2027/);
  });

  it('ausente → lista vazia; item fora do esquema (sem evidência, ordem 0, nome vazio) recusa a resposta inteira', () => {
    expect(parseProposalResponse(resposta(undefined))?.planUnits).toEqual([]);
    expect(parseProposalResponse(resposta(null))?.planUnits).toEqual([]);
    expect(parseProposalResponse(resposta([{ nome: 'Design', ordem: 1 }]))).toBeNull();
    expect(parseProposalResponse(resposta([{ nome: 'Design', ordem: 0, evidencia: 'x' }]))).toBeNull();
    expect(parseProposalResponse(resposta([{ nome: ' ', ordem: 1, evidencia: 'x' }]))).toBeNull();
    expect(parseProposalResponse(resposta('Design'))).toBeNull();
  });
});

describe('o que vai à IA', () => {
  it('o prompt não leva o catálogo de unidades e proíbe inventar prazo e equipe; só prompt e PDF são enviados', async () => {
    const prompt = buildProposalPrompt();
    for (const unidade of UNIDADES) expect(prompt).not.toContain(unidade.name);
    expect(prompt).toMatch(/Não invente etapas, prazos ou tamanho de equipe/);
    const generateFromPdf = vi.fn(async () => resposta([{ nome: 'Design', ordem: 1, evidencia: 'Design primeiro.' }]));
    const outcome = await extractProposalFromPdf(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
      client: { generate: async () => '', generateFromPdf } as any,
      usage: { reserve: async () => true, count: async () => 0 },
      limit: 10,
      now: () => new Date('2027-03-01T00:00:00Z'),
    });
    expect(outcome.status).toBe('ok');
    expect(generateFromPdf).toHaveBeenCalledTimes(1);
    const [enviado, pdf] = generateFromPdf.mock.calls[0] as unknown as [string, Uint8Array];
    expect(enviado).toBe(prompt);
    expect(pdf).toBeInstanceOf(Uint8Array);
  });
});
