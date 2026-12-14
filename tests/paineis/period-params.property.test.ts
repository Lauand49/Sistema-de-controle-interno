/**
 * Propriedades do período e dos filtros de URL da área de análise (/paineis; Etapa 12).
 * Feature: paineis-analise, Property 4 e Property 5.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  MAX_CUSTOM_DAYS,
  addDays,
  analysisWindow,
  daysInclusive,
  saoPauloDayKey,
  type AnalysisPeriodKey,
} from '@/lib/dashboards/period';
import {
  AGRUPAR_VALUES,
  PRAZO_VALUES,
  SERIE_VALUES,
  SITUACAO_VALUES,
  parsePanelQuery,
  serializePanelQuery,
  type PanelQuery,
} from '@/lib/paineis/params';

const RUNS = { numRuns: 100 };
const MS_2015 = Date.UTC(2015, 0, 1);
const MS_2032 = Date.UTC(2032, 0, 1);
const arbDay = fc.integer({ min: MS_2015, max: MS_2032 }).map((ms) => new Date(ms).toISOString().slice(0, 10));
const arbPreset = fc.constantFrom<AnalysisPeriodKey>('7d', '30d', '90d');

/** Intervalo personalizado válido: início qualquer e duração de 1 a 366 dias. */
const arbCustom = fc
  .tuple(arbDay, fc.integer({ min: 1, max: MAX_CUSTOM_DAYS }))
  .map(([de, days]) => ({ de, ate: addDays(de, days - 1), days }));

// Feature: paineis-analise, Property 4: Comparação com o período anterior
describe('Property 4: Comparação com o período anterior', () => {
  /** **Validates: Requirements 5.1** */
  it('personalizado: o anterior tem a mesma duração, termina onde o período começa e não se sobrepõe', () => {
    fc.assert(
      fc.property(arbCustom, ({ de, ate, days }) => {
        const w = analysisWindow({ periodo: 'custom', de, ate, comparar: true }, new Date());
        const prev = w.previous!;
        expect(w.days).toBe(days);
        expect(prev.days).toBe(w.days);
        expect(daysInclusive(prev.de, prev.ate)).toBe(w.days);
        expect(prev.ate).toBe(addDays(w.de, -1));
        // Janelas fechadas: o último milissegundo do anterior vem logo antes do primeiro do período.
        expect(prev.to.getTime() + 1).toBe(w.from.getTime());
        expect(prev.from.getTime()).toBeLessThan(prev.to.getTime());
        expect(prev.to.getTime()).toBeLessThan(w.from.getTime());
      }),
      RUNS,
    );
  });

  /** **Validates: Requirements 5.1** */
  it('presets terminam hoje (America/Sao_Paulo) e o anterior segue a mesma regra', () => {
    fc.assert(
      fc.property(arbPreset, fc.integer({ min: MS_2015, max: MS_2032 }), (periodo, ms) => {
        const now = new Date(ms);
        const w = analysisWindow({ periodo, comparar: true }, now);
        expect(w.ate).toBe(saoPauloDayKey(now));
        expect(w.days).toBe(Number.parseInt(periodo, 10));
        expect(w.previous!.days).toBe(w.days);
        expect(w.previous!.to.getTime() + 1).toBe(w.from.getTime());
      }),
      RUNS,
    );
  });

  it('sem comparar, não há período anterior', () => {
    expect(analysisWindow({ periodo: '7d' }, new Date()).previous).toBeNull();
  });
});

const arbText = fc
  .string({ minLength: 1, maxLength: 40 })
  .filter((s) => s === s.trim() && !/[\u0000-\u001f\u007f]/.test(s));
const arbRange = fc.oneof(
  fc.record({ periodo: arbPreset, comparar: fc.boolean() }),
  fc.record({ periodo: fc.constant<AnalysisPeriodKey>('custom'), comparar: fc.boolean(), custom: arbCustom }).map(({ custom, ...r }) => ({
    ...r,
    de: custom.de,
    ate: custom.ate,
  })),
  fc.record({ periodo: fc.constant<AnalysisPeriodKey>('30d'), comparar: fc.boolean() }),
);
const optional = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });
const strip = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const arbQuery: fc.Arbitrary<PanelQuery> = fc.oneof(
  arbRange.map((range) => ({ view: 'geral' as const, range })),
  fc
    .record({
      range: arbRange,
      filters: fc.record({
        resp: optional(arbText),
        etapa: optional(arbText),
        origem: optional(arbText),
        agrupar: fc.constantFrom(...AGRUPAR_VALUES),
        serie: optional(fc.constantFrom(...SERIE_VALUES)),
        bucket: optional(arbDay),
        fase: optional(arbText),
      }),
    })
    .map(({ range, filters }) => ({ view: 'negocios' as const, range, filters: strip(filters) })),
  fc
    .record({
      range: arbRange,
      filters: fc.record({
        setor: optional(fc.stringMatching(/^[A-Z][A-Z0-9_]{0,10}$/)),
        situacao: optional(fc.constantFrom(...SITUACAO_VALUES)),
        prazo: optional(fc.constantFrom(...PRAZO_VALUES)),
        resp: optional(arbText),
      }),
    })
    .map(({ range, filters }) => ({ view: 'projetos' as const, range, filters: strip(filters) })),
);

// Feature: paineis-analise, Property 5: Filtros na URL são ida e volta
describe('Property 5: Filtros na URL são ida e volta', () => {
  /** **Validates: Requirements 5.4** */
  it('serializar e interpretar de novo devolve a mesma consulta', () => {
    fc.assert(
      fc.property(arbQuery, (query) => {
        const normalized = { ...query, range: strip(query.range) } as PanelQuery;
        const url = serializePanelQuery(normalized).toString();
        const back = parsePanelQuery(query.view, new URLSearchParams(url));
        expect(back).toEqual({ ok: true, query: normalized });
      }),
      RUNS,
    );
  });

  /** **Validates: Requirements 5.8** */
  it('valor inválido é recusado com mensagem em português', () => {
    const invalid = fc.oneof(
      fc.record({ view: fc.constant('geral' as const), name: fc.constant('periodo'), value: fc.constantFrom('1y', 'tudo', '15d', 'x') }),
      fc.record({ view: fc.constantFrom('geral' as const, 'negocios' as const, 'projetos' as const), name: fc.constant('comparar'), value: fc.constantFrom('2', 'sim', 'true') }),
      fc.record({ view: fc.constant('negocios' as const), name: fc.constant('agrupar'), value: fc.constantFrom('dia', 'ano', 'x') }),
      fc.record({ view: fc.constant('negocios' as const), name: fc.constant('serie'), value: fc.constantFrom('vendas', 'x') }),
      fc.record({ view: fc.constant('negocios' as const), name: fc.constant('bucket'), value: fc.constantFrom('2026-02-30', '26-01-01', 'x') }),
      fc.record({ view: fc.constant('projetos' as const), name: fc.constant('situacao'), value: fc.constantFrom('pausado', 'x') }),
      fc.record({ view: fc.constant('projetos' as const), name: fc.constant('prazo'), value: fc.constantFrom('amanha', 'x') }),
      fc.record({ view: fc.constant('projetos' as const), name: fc.constant('setor'), value: fc.constantFrom('tec soft', 'a;b', 'minúsculo') }),
      fc.record({ view: fc.constant('negocios' as const), name: fc.constant('resp'), value: fc.constantFrom(' x', 'x\n', 'a'.repeat(101)) }),
    );
    fc.assert(
      fc.property(invalid, ({ view, name, value }) => {
        const result = parsePanelQuery(view, new URLSearchParams({ [name]: value }));
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.message).toMatch(/[a-zçãé]/i);
      }),
      RUNS,
    );
  });

  /** **Validates: Requirements 5.1, 5.8** */
  it('intervalo personalizado: datas obrigatórias, ate >= de, máximo de 366 dias; datas só com custom', () => {
    const bad = (qs: string) => parsePanelQuery('geral', new URLSearchParams(qs));
    expect(bad('periodo=custom').ok).toBe(false);
    expect(bad('periodo=custom&de=2026-03-10&ate=2026-03-09').ok).toBe(false);
    expect(bad('periodo=custom&de=2025-01-01&ate=2026-01-02').ok).toBe(false); // 367 dias
    expect(bad('periodo=custom&de=2025-01-01&ate=2026-01-01').ok).toBe(true); // 366 dias
    expect(bad('periodo=7d&de=2026-03-01&ate=2026-03-02').ok).toBe(false);
  });
});
