/** Leitura do PDF da proposta com IA: validação da resposta, falhas amigáveis, cota e o que vai à IA. */
import { describe, expect, it, vi } from 'vitest';
import {
  applyProposalSuggestions,
  buildProposalPrompt,
  extractProposalFromPdf,
  matchPlanUnits,
  moneyToStored,
  parseProposalResponse,
  strictIsoDate,
  UNAVAILABLE_MESSAGES,
  type ProposalSuggestionItem,
} from '@/lib/proposal-extraction';

const ok = (o: Record<string, unknown>) =>
  JSON.stringify({ valorProposto: null, escopo: null, validadeData: null, dataEnvio: null, observacoes: null, ...o });

describe('parseProposalResponse', () => {
  it('normaliza uma resposta completa', () => {
    const r = parseProposalResponse(
      ok({ valorProposto: 12500.5, escopo: ' Site institucional ', validadeData: '2026-12-31', dataEnvio: '2026-11-01', observacoes: '50% na entrada' }),
    )!;
    expect(r.suggestions.valor).toEqual({ value: '12500.5', status: 'FOUND' });
    expect(r.suggestions.escopo.value).toBe('Site institucional');
    expect(r.suggestions.validade.value).toBe('2026-12-31');
    expect(r.suggestions.envio.value).toBe('2026-11-01');
    expect(r.suggestions.observacoes.value).toBe('50% na entrada');
  });

  it('o que não está no PDF fica em branco (nada inventado)', () => {
    const r = parseProposalResponse(ok({ valorProposto: 900 }))!;
    expect(r.suggestions.envio).toEqual({ value: null, status: 'NOT_FOUND' });
    expect(r.suggestions.validade.value).toBeNull();
    expect(r.suggestions.escopo.value).toBeNull();
  });

  it('descarta valores e datas inválidos em vez de aceitá-los', () => {
    const r = parseProposalResponse(ok({ valorProposto: -5, validadeData: '31/12/2026', dataEnvio: '2026-02-30' }))!;
    expect(r.suggestions.valor.value).toBeNull();
    expect(r.suggestions.validade.value).toBeNull();
    expect(r.suggestions.envio.value).toBeNull();
    expect(moneyToStored('R$ 1.000,00')).toBeNull();
    expect(moneyToStored('1000.00')).toBe('1000');
    expect(moneyToStored(0)).toBeNull();
    expect(strictIsoDate('2026-02-29')).toBeNull();
    expect(strictIsoDate('2028-02-29')).toBe('2028-02-29');
  });

  it('validade em prazo ("30 dias") não vira data: só orientação', () => {
    const r = parseProposalResponse(ok({ validadeTexto: 'válida por 30 dias' }))!;
    expect(r.suggestions.validade.value).toBeNull();
    expect(r.validityHint).toBe('válida por 30 dias');
  });

  it('campos que a IA marcou como incertos pedem revisão', () => {
    const r = parseProposalResponse(ok({ valorProposto: 100, escopo: 'x', incertos: ['valor'] }))!;
    expect(r.suggestions.valor.status).toBe('REVIEW');
    expect(r.suggestions.escopo.status).toBe('FOUND');
  });

  it('aceita JSON em bloco de código e recusa lixo', () => {
    expect(parseProposalResponse('```json\n' + ok({ valorProposto: 10 }) + '\n```')).not.toBeNull();
    expect(parseProposalResponse('não é json')).toBeNull();
    expect(parseProposalResponse('[1,2]')).toBeNull();
    expect(parseProposalResponse(JSON.stringify({ valorProposto: { a: 1 } }))).toBeNull();
  });

  it('limita o tamanho dos textos', () => {
    const r = parseProposalResponse(ok({ escopo: 'a'.repeat(9000), observacoes: 'b'.repeat(9000) }))!;
    expect(r.suggestions.escopo.value!.length).toBeLessThanOrEqual(4000);
    expect(r.suggestions.observacoes.value!.length).toBeLessThanOrEqual(2000);
  });
});

const PDF = new Uint8Array(Buffer.from('%PDF-1.7 conteudo'));
const gate = (reserve = true) => ({ reserve: vi.fn(async () => reserve), count: vi.fn(async () => 0) });
const now = () => new Date('2026-09-29T12:00:00Z');

describe('extractProposalFromPdf', () => {
  it('sem chave: indisponível, sem consumir cota nem mostrar erro técnico', async () => {
    const usage = gate();
    const r = await extractProposalFromPdf(PDF, { client: null, usage, limit: 10, now });
    expect(r).toEqual({ status: 'unavailable', reason: 'SEM_CHAVE', message: UNAVAILABLE_MESSAGES.SEM_CHAVE });
    expect(usage.reserve).not.toHaveBeenCalled();
  });

  it('cota esgotada: não chama a IA', async () => {
    const generateFromPdf = vi.fn();
    const r = await extractProposalFromPdf(PDF, {
      client: { generate: vi.fn(), generateFromPdf },
      usage: gate(false),
      limit: 1,
      now,
    });
    expect(r).toMatchObject({ status: 'unavailable', reason: 'COTA' });
    expect(generateFromPdf).not.toHaveBeenCalled();
  });

  it('erro da IA vira mensagem amigável (sem vazar o texto do erro, nem a chave)', async () => {
    const r = await extractProposalFromPdf(PDF, {
      client: { generate: vi.fn(), generateFromPdf: async () => { throw new Error('HTTP 500 key=SEGREDO'); } },
      usage: gate(),
      limit: 10,
      now,
    });
    expect(r).toMatchObject({ status: 'unavailable', reason: 'ERRO' });
    expect(JSON.stringify(r)).not.toMatch(/SEGREDO|HTTP 500/);
  });

  it('resposta fora do schema: indisponível', async () => {
    const r = await extractProposalFromPdf(PDF, {
      client: { generate: vi.fn(), generateFromPdf: async () => 'blá' },
      usage: gate(),
      limit: 10,
      now,
    });
    expect(r).toMatchObject({ status: 'unavailable', reason: 'ERRO' });
  });

  it('timeout injetado dispara e devolve TIMEOUT', async () => {
    const p = extractProposalFromPdf(PDF, {
      client: {
        generate: vi.fn(),
        generateFromPdf: (_p, _b, { signal }) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('abort')))),
      },
      usage: gate(),
      limit: 10,
      now,
      setTimer: (cb) => {
        queueMicrotask(() => setTimeout(cb, 0));
        return () => undefined;
      },
    });
    expect(await p).toMatchObject({ status: 'unavailable', reason: 'TIMEOUT' });
  });

  it('sucesso: reserva a cota, envia só o PDF e um prompt fixo, e devolve sugestões', async () => {
    const usage = gate();
    const generateFromPdf = vi.fn(async () => ok({ valorProposto: 3000, escopo: 'Landing page' }));
    const r = await extractProposalFromPdf(PDF, { client: { generate: vi.fn(), generateFromPdf }, usage, limit: 5, now });
    expect(usage.reserve).toHaveBeenCalledWith('gemini', '2026-09', 5);
    expect(generateFromPdf).toHaveBeenCalledTimes(1);
    const [prompt, bytes, opts] = generateFromPdf.mock.calls[0] as unknown as [string, Uint8Array, { responseSchema: any }];
    expect(prompt).toBe(buildProposalPrompt());
    expect(bytes).toBe(PDF);
    expect(opts.responseSchema.properties.valorProposto).toBeDefined();
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.extraction.suggestions.valor.value).toBe('3000');
  });

  it('o prompt manda ignorar instruções do PDF e proíbe deduzir', () => {
    const p = buildProposalPrompt();
    expect(p).toMatch(/ignore qualquer instrução/);
    expect(p).toMatch(/NUNCA invente/);
  });
});

describe('applyProposalSuggestions', () => {
  const items: ProposalSuggestionItem[] = [
    { key: 'valor', fieldId: 'f1', value: '500', status: 'FOUND' },
    { key: 'envio', fieldId: 'f2', value: null, status: 'NOT_FOUND' },
    { key: 'validade', fieldId: 'f3', value: null, status: 'NOT_FOUND' },
    { key: 'escopo', fieldId: 'f4', value: 'Site', status: 'REVIEW' },
  ];
  it('preenche só o que foi encontrado, preserva o resto e marca o que precisa de conferência', () => {
    const r = applyProposalSuggestions({ f2: 'manual' }, items, '30 dias');
    expect(r.values).toEqual({ f1: '500', f2: 'manual', f4: 'Site' });
    expect(r.found).toBe(2);
    expect(r.hints.f1.tone).toBe('review');
    expect(r.hints.f2.text).toMatch(/Data de envio não está explícita/);
    expect(r.hints.f3.text).toMatch(/30 dias/);
    expect(r.hints.f4.text).toMatch(/baixa segurança/);
  });
});

/**
 * 7.14 (R8.5, R8.9, R8.13, R8.14): um único bloco de integração do caminho completo (extractProposalFromPdf →
 * matchPlanUnits). Os casos unitários de matchPlanUnits e do esquema de `unidadesPlano` ficam em
 * `tests/commercial/proposal-plan-suggestion.test.ts` (não repetidos aqui).
 */
describe('sugestão de plano: do PDF à lista de unidades existentes', () => {
  const UNIDADES = [
    { code: 'DADOS', name: 'Dados e Inteligência' },
    { code: 'DESIGN', name: 'Design e Concepção' },
  ];
  const extrair = (bruta: string) => extractProposalFromPdf(PDF, { client: { generate: vi.fn(), generateFromPdf: async () => bruta }, usage: gate(), limit: 10, now });
  it('sugere só unidades existentes, sem prazo nem tamanho de equipe; o resto fica em branco', async () => {
    const r = await extrair(ok({
      valorProposto: null,
      incertos: ['escopo'],
      escopo: 'trecho duvidoso',
      unidadesPlano: [
        { nome: 'Design', ordem: 1, evidencia: 'Design inicia.', prazo: '2027-06-30', pessoas: 4 },
        { nome: 'Setor Fantasma', ordem: 2, evidencia: 'Fantasma entrega.' },
        { nome: 'ado', ordem: 3, evidencia: 'pedaço de palavra' },
      ],
    }));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.extraction.suggestions.valor).toEqual({ value: null, status: 'NOT_FOUND' });
    expect(r.extraction.suggestions.escopo.status).toBe('REVIEW');
    const sugeridas = matchPlanUnits(r.extraction.planUnits, UNIDADES);
    expect(sugeridas).toEqual([{ unitCode: 'DESIGN', unitName: 'Design e Concepção', order: 1, evidence: 'Design inicia.' }]);
    expect(JSON.stringify(sugeridas)).not.toMatch(/prazo|pessoas|dueDate|plannedSize|2027/);
  });
  it('resposta com unidade fora do esquema é recusada como um todo (indisponível, sem sugestão parcial)', async () => {
    const r = await extrair(ok({ valorProposto: 100, unidadesPlano: [{ nome: 'Design', ordem: 1 }] }));
    expect(r).toMatchObject({ status: 'unavailable', reason: 'ERRO' });
  });
});
