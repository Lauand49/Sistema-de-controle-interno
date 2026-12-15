/**
 * Edições da consulta, seleção de gráfico na URL e chips (Etapa 12, tarefa 2.5). Cobre: "Limpar filtros" mantém o
 * período; mudar filtro/período descarta a seleção; `ver` ida e volta; variação só em texto de histórico.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drillFilters, drillLabel, parseDrill, serializeDrill, type ProjetosDrill } from '@/lib/paineis/drill';
import { filterChips } from '@/lib/paineis/filter-chips';
import { parsePanelQuery, serializePanelQuery, type PanelQuery } from '@/lib/paineis/params';
import { clearAllFilters, dataQuery, hasNegociosSelection, withAgrupar, withFilter, withNegociosSelection, withRange } from '@/lib/paineis/query-edit';
import { variation } from '@/lib/paineis/variation';
const parse = (view: 'negocios' | 'projetos', qs: string): PanelQuery => {
  const r = parsePanelQuery(view, new URLSearchParams(qs));
  if (!r.ok) throw new Error(r.message);
  return r.query;
};
const qs = (q: PanelQuery) => serializePanelQuery(q).toString();
describe('edição da consulta', () => {
  it('"Limpar filtros" remove filtros e seleção, mas mantém período, comparação e agrupamento', () => {
    const q = parse('negocios', 'periodo=7d&comparar=1&agrupar=mes&resp=u1&etapa=rd&origem=GOOGLE&serie=ganhos&bucket=2026-05-19');
    expect(qs(clearAllFilters(q))).toBe('periodo=7d&comparar=1&agrupar=mes');
    expect(qs(clearAllFilters(parse('projetos', 'periodo=90d&setor=DESIGN&prazo=7d')))).toBe('periodo=90d');
  });
  it('mudar filtro, período ou agrupamento descarta a seleção de gráfico', () => {
    const q = parse('negocios', 'serie=ganhos&bucket=2026-05-19&resp=u1');
    expect(qs(withFilter(q, 'origem', 'GOOGLE'))).toBe('resp=u1&origem=GOOGLE');
    expect(qs(withRange(q, { periodo: '90d', comparar: false }))).toBe('periodo=90d&resp=u1');
    expect(qs(withAgrupar(q, 'mes'))).toBe('resp=u1&agrupar=mes');
    expect(qs(withFilter(q, 'resp', undefined))).toBe('');
  });
  it('a seleção usa uma família por vez (série+bucket ou fase) e preserva os filtros', () => {
    const q = parse('negocios', 'resp=u1&fase=rd');
    const s = withNegociosSelection(q, { serie: 'perdas', bucket: '2026-06-02' });
    expect(qs(s)).toBe('resp=u1&serie=perdas&bucket=2026-06-02');
    expect(hasNegociosSelection((s as any).filters)).toBe(true);
    expect(qs(withNegociosSelection(s, { fase: 'rp' }))).toBe('resp=u1&fase=rp');
    expect(qs(withNegociosSelection(s, null))).toBe('resp=u1');
  });
  it('os dados da página não dependem da seleção (abrir uma lista não recarrega)', () => {
    const a = parse('negocios', 'resp=u1');
    const b = parse('negocios', 'resp=u1&serie=ganhos&bucket=2026-05-19');
    expect(qs(dataQuery(a))).toBe(qs(dataQuery(b)));
  });
  it('chips trazem o nome legível do valor, e os filtros são removíveis um a um', () => {
    const q = parse('projetos', 'setor=DESIGN&situacao=atrasado&prazo=30d');
    const chips = filterChips(q, { setores: [{ code: 'DESIGN', name: 'Design e Concepção' }] });
    expect(chips.map((c) => `${c.name}: ${c.value}`)).toEqual(['Setor: Design e Concepção', 'Situação: Atrasado', 'Prazo: De 8 a 30 dias']);
    expect(filterChips({ view: 'geral', range: { periodo: '30d', comparar: false } }, {})).toEqual([]);
  });
});
describe('seleção `ver` (Projetos)', () => {
  const drills: ProjetosDrill[] = [
    { alvo: 'etapas', setor: 'TECNOLOGIA' },
    { alvo: 'etapas', setor: 'TECNOLOGIA', etapas: 'atrasada' },
    { alvo: 'prazo', prazo: '7d' },
    { alvo: 'status', situacao: 'em_andamento' },
    { alvo: 'entregas', bucket: '2026-05-19' },
  ];
  it.each(drills)('ida e volta: %o', (d) => {
    expect(parseDrill(serializeDrill(d))).toEqual(d);
  });
  it('valores inválidos viram null', () => {
    for (const raw of ['', 'x', 'etapas:', 'etapas:abc', 'etapas:TEC:outra', 'prazo:ontem', 'status:feliz', 'entregas:2026-13-40', 'prazo:7d:x', 'etapas:TEC:atrasada:x']) {
      expect(parseDrill(raw)).toBeNull();
    }
  });
  it('a seleção sobrepõe só a dimensão clicada, sem perder os outros filtros', () => {
    expect(drillFilters({ situacao: 'atrasado', setor: 'DESIGN', etapas: 'no_prazo' }, { alvo: 'etapas', setor: 'TEC' })).toEqual({ situacao: 'atrasado', setor: 'TEC' });
    expect(drillFilters({ setor: 'DESIGN' }, { alvo: 'prazo', prazo: 'hoje' })).toEqual({ setor: 'DESIGN', prazo: 'hoje' });
    expect(drillFilters({ prazo: '7d' }, { alvo: 'entregas', bucket: '2026-05-19' })).toEqual({ prazo: '7d' });
  });
  it('rótulo do recorte nomeia o setor', () => {
    expect(drillLabel({ alvo: 'etapas', setor: 'TEC', etapas: 'atrasada' }, { setor: () => 'Tecnologia' })).toBe('Etapas atrasadas, Tecnologia');
  });
  it('propriedade: qualquer seleção válida faz ida e volta pela serialização', () => {
    const arb = fc.oneof(
      fc.record({ alvo: fc.constant('etapas' as const), setor: fc.stringMatching(/^[A-Z][A-Z0-9_]{0,10}$/) }),
      fc.record({ alvo: fc.constant('etapas' as const), setor: fc.stringMatching(/^[A-Z][A-Z0-9_]{0,10}$/), etapas: fc.constantFrom('no_prazo' as const, 'atrasada' as const) }),
      fc.record({ alvo: fc.constant('prazo' as const), prazo: fc.constantFrom('atrasado' as const, 'hoje' as const, '7d' as const, '30d' as const, 'depois' as const) }),
      fc.record({ alvo: fc.constant('entregas' as const), bucket: fc.date({ min: new Date('2020-01-01'), max: new Date('2035-01-01') }).map((d) => d.toISOString().slice(0, 10)) }),
    );
    fc.assert(fc.property(arb, (d) => JSON.stringify(parseDrill(serializeDrill(d))) === JSON.stringify(d)), { numRuns: 100 });
  });
});
describe('variação', () => {
  it('direção, valor e percentual; sem base quando o anterior é 0', () => {
    expect(variation(6, 4)).toMatchObject({ delta: 2, direction: 'up', percent: 50, text: '+2 (+50%)' });
    expect(variation(1, 4)).toMatchObject({ direction: 'down', percent: -75, text: '-3 (-75%)' });
    expect(variation(3, 3)).toMatchObject({ direction: 'flat', text: 'sem variação' });
    expect(variation(3, 0)).toMatchObject({ percent: null, text: '+3 (sem base de comparação)' });
  });
});
