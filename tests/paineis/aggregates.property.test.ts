/**
 * Agregadores da área de análise (Etapa 12, tarefa 2.3).
 *
 * Feature: paineis-analise, Property 1: Gráfico, total e lista concordam
 * Feature: paineis-analise, Property 2: Situação atual não depende do período
 */
import { afterAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { addDays, analysisWindow, saoPauloDayKey } from '@/lib/dashboards/period';
import { calculateCommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { toPeriodWindow } from '@/lib/dashboards/period';
import {
  SERIES,
  buildNegociosAnalysis,
  cardsOf,
  pipelineCards,
  type NegociosCardRow,
  type NegociosRows,
} from '@/lib/paineis/negocios-aggregate';
import {
  buildProjetosAnalysis,
  deadlineItems,
  deliveryItems,
  listOf,
  stackedItems,
  statusItems,
  type ProjetoRow,
  type ProjetoStageRow,
} from '@/lib/paineis/projetos-aggregate';
import type { NegociosFilters, Prazo, ProjetosFilters } from '@/lib/paineis/params';

const NOW = new Date('2026-06-15T15:00:00.000Z');
const TODAY = saoPauloDayKey(NOW);
const RUNS = { numRuns: 100 };
/** Garante que as 100 execuções não foram vazias (a propriedade valeria por vacuidade). */
const seen = { negociosComDados: 0, projetosComEtapas: 0, projetosComEntregas: 0 };

const arbWindow = fc
  .record({ back: fc.integer({ min: 0, max: 100 }), days: fc.integer({ min: 1, max: 120 }) })
  .map(({ back, days }) => {
    const ate = addDays(TODAY, -back);
    return analysisWindow({ periodo: 'custom', de: addDays(ate, -(days - 1)), ate }, NOW);
  });
const arbInstant = fc.integer({ min: -150 * 24, max: 2 * 24 }).map((hours) => new Date(NOW.getTime() + hours * 3600 * 1000));

// ───────────────────────────── Negócios ─────────────────────────────
const STAGE_TYPES = ['NAO_CLASSIFICADA', 'RD', 'RP', 'GANHO', 'PERDIDO'];
const arbNegociosRows: fc.Arbitrary<NegociosRows> = fc
  .record({
    phaseTypes: fc.array(fc.constantFrom(...STAGE_TYPES), { minLength: 2, maxLength: 5 }),
    cardCount: fc.integer({ min: 0, max: 25 }),
  })
  .chain(({ phaseTypes, cardCount }) => {
    const phases = phaseTypes.map((stageType, i) => ({ id: `ph${i}`, name: `Etapa ${i}`, stageType, order: i, pipeName: 'Funil' }));
    const arbCard = fc.record({
      phase: fc.integer({ min: 0, max: phases.length - 1 }),
      assignee: fc.constantFrom<string | null>(null, 'u1', 'u2'),
      createdAt: arbInstant,
      cancelled: fc.boolean(),
      origin: fc.constantFrom<string | null>(null, 'GOOGLE', 'OSM'),
      closing: fc.array(arbInstant, { maxLength: 2 }),
      loss: fc.array(arbInstant, { maxLength: 2 }),
      proposal: fc.array(fc.record({ at: arbInstant, lost: fc.boolean() }), { maxLength: 2 }),
    });
    const arbLead = fc.record({
      assigneeId: fc.constantFrom<string | null>(null, 'u1', 'u2'),
      createdAt: arbInstant,
      origin: fc.constantFrom<string | null>(null, 'GOOGLE', 'OSM', 'MISTA'),
    });
    return fc.tuple(fc.array(arbCard, { minLength: cardCount, maxLength: cardCount }), fc.array(arbLead, { maxLength: 20 })).map(([cards, leads]) => {
      const rows: NegociosRows = {
        phases,
        cards: cards.map((c, i): NegociosCardRow => ({
          id: `c${i}`,
          title: `Card ${i}`,
          phaseId: phases[c.phase].id,
          assigneeId: c.assignee,
          assigneeName: c.assignee ? `Pessoa ${c.assignee}` : null,
          createdAt: c.createdAt,
          cancelledAt: c.cancelled ? NOW : null,
          origin: c.origin,
        })),
        events: {
          closings: cards.flatMap((c, i) => c.closing.map((at) => ({ cardId: `c${i}`, occurredAt: at }))),
          losses: cards.flatMap((c, i) => c.loss.map((at) => ({ cardId: `c${i}`, occurredAt: at }))),
          proposals: cards.flatMap((c, i) => c.proposal.map((p) => ({ cardId: `c${i}`, occurredAt: p.at, toStageType: p.lost ? 'PERDIDO' : 'RP' }))),
        },
        leads,
      };
      return rows;
    });
  });
const arbNegociosFilters: fc.Arbitrary<NegociosFilters> = fc.record(
  {
    resp: fc.constantFrom('u1', 'u2'),
    etapa: fc.constantFrom('ph0', 'ph1'),
    origem: fc.constantFrom('GOOGLE', 'OSM', 'SEM_ORIGEM'),
    agrupar: fc.constantFrom('semana' as const, 'mes' as const),
  },
  { requiredKeys: ['agrupar'] },
);

describe('Property 1 (Negócios): gráfico, total e lista concordam', () => {
  /** **Validates: Requirements 3.2, 5.7** */
  it('soma dos buckets = total da série = tamanho da lista; cada bucket = lista do bucket; pipeline = lista de etapas', () => {
    fc.assert(
      fc.property(arbNegociosRows, arbNegociosFilters, arbWindow, (rows, f, window) => {
        const analysis = buildNegociosAnalysis(rows, f, window);
        const g = analysis.groupedSeries;
        if (g.totals.ganhos + g.totals.perdas + g.totals.propostas > 0 && analysis.pipelineByPhase.total > 0) seen.negociosComDados++;
        for (const serie of SERIES) {
          const sum = g.buckets.reduce((a, b) => a + b[serie], 0);
          expect(sum).toBe(g.totals[serie]);
          expect(analysis.totals[serie]).toBe(sum);
          expect(cardsOf(rows, { ...f, serie }, window)).toHaveLength(sum);
          for (const b of g.buckets) {
            expect(cardsOf(rows, { ...f, serie, bucket: b.start }, window)).toHaveLength(b[serie]);
          }
        }
        // Grupo de colunas: um item por card e série do bucket.
        for (const b of g.buckets) {
          expect(cardsOf(rows, { ...f, bucket: b.start }, window)).toHaveLength(b.propostas + b.ganhos + b.perdas);
        }
        const p = analysis.pipelineByPhase;
        expect(p.phases.reduce((a, ph) => a + ph.count, 0)).toBe(p.total);
        expect(cardsOf(rows, f, window)).toHaveLength(p.total);
        expect(pipelineCards(rows, f)).toHaveLength(p.total);
        for (const ph of p.phases) expect(cardsOf(rows, { ...f, fase: ph.id }, window)).toHaveLength(ph.count);
      }),
      RUNS,
    );
  });

  /** **Validates: Requirements 3.2, 5.7** */
  it('sem filtros, os totais são as métricas comerciais oficiais do mesmo período', () => {
    fc.assert(
      fc.property(arbNegociosRows, arbWindow, (rows, window) => {
        const f: NegociosFilters = { agrupar: 'semana' };
        const official = calculateCommercialMetrics({
          rows: { ...rows.events, reversals: [], proposalsOpenNow: 0 },
          period: toPeriodWindow(window),
        });
        const t = buildNegociosAnalysis(rows, f, window).totals;
        expect(t.ganhos).toBe(official.wins);
        expect(t.perdas).toBe(official.lost);
        expect(t.propostas).toBe(official.proposalsCompleted);
      }),
      RUNS,
    );
  });
});

describe('Property 2 (Negócios): situação atual não depende do período', () => {
  /** **Validates: Requirements 5.6** */
  it('pipeline por etapa e propostas em aberto são iguais para duas janelas quaisquer', () => {
    fc.assert(
      fc.property(arbNegociosRows, arbNegociosFilters, arbWindow, arbWindow, (rows, f, w1, w2) => {
        const a = buildNegociosAnalysis(rows, f, w1);
        const b = buildNegociosAnalysis(rows, f, w2);
        expect(a.pipelineByPhase).toEqual(b.pipelineByPhase);
        expect(a.totals.propostasAbertas).toBe(b.totals.propostasAbertas);
        expect(cardsOf(rows, { ...f, fase: 'ph0' }, w1)).toEqual(cardsOf(rows, { ...f, fase: 'ph0' }, w2));
      }),
      RUNS,
    );
  });
});

// ───────────────────────────── Projetos ─────────────────────────────
const UNITS = [
  { code: 'TEC', name: 'Tecnologia' },
  { code: 'DADOS', name: 'Dados' },
  { code: 'DESIGN', name: 'Design' },
];
const arbDay = fc.integer({ min: -40, max: 90 }).map((d) => addDays(TODAY, d));
const arbStage: fc.Arbitrary<ProjetoStageRow> = fc
  .record({
    order: fc.integer({ min: 1, max: 5 }),
    status: fc.constantFrom('LIBERADA', 'INICIADA', 'CONCLUIDA', 'BLOQUEADA'),
    unit: fc.constantFrom(...UNITS),
    effective: arbDay,
    late: fc.boolean(),
    team: fc.subarray(['u1', 'u2'], { minLength: 0 }),
  })
  .map((s) => ({
    order: s.order,
    status: s.status,
    unitCode: s.unit.code,
    unitName: s.unit.name,
    effective: s.effective,
    late: s.late,
    teamUserIds: s.team,
  }));
const arbProjetoRows: fc.Arbitrary<ProjetoRow[]> = fc
  .array(
    fc.record({
      status: fc.constantFrom('aguardando_alocacao', 'em_andamento', 'atrasado', 'concluido', 'cancelado' as const),
      stages: fc.array(arbStage, { minLength: 1, maxLength: 3 }),
      general: arbDay,
      completedAt: arbInstant,
      visible: fc.boolean(),
    }),
    { maxLength: 14 },
  )
  .map((list) =>
    list.map((p, i): ProjetoRow => {
      const closed = p.status === 'concluido' || p.status === 'cancelado';
      return {
        id: `p${i}`,
        name: `Projeto ${i}`,
        statusGeral: p.status as ProjetoRow['statusGeral'],
        completedAt: p.status === 'concluido' ? p.completedAt : null,
        generalEffective: closed ? null : p.general,
        stages: p.stages.map((s) => (closed ? { ...s, effective: null, late: false } : s)),
        visible: p.visible,
      };
    }),
  );
const arbProjetosFilters: fc.Arbitrary<ProjetosFilters> = fc.record(
  {
    setor: fc.constantFrom('TEC', 'DADOS'),
    situacao: fc.constantFrom('em_andamento' as const, 'atrasado' as const, 'concluido' as const),
    prazo: fc.constantFrom<Prazo>('atrasado', 'hoje', '7d', '30d', 'depois'),
    etapas: fc.constantFrom('no_prazo' as const, 'atrasada' as const),
    resp: fc.constantFrom('u1', 'u2'),
  },
  { requiredKeys: [] },
);

describe('Property 1 (Projetos): gráfico, total e lista concordam', () => {
  /** **Validates: Requirements 4.4, 5.7** */
  it('em cada gráfico: soma dos buckets = total = tamanho da lista (visíveis + ocultos); bucket/seleção = sua lista', () => {
    fc.assert(
      fc.property(arbProjetoRows, arbProjetosFilters, arbWindow, (rows, f, window) => {
        const charts = buildProjetosAnalysis(rows, f, window, TODAY);
        const check = (alvo: 'etapas' | 'prazo' | 'status' | 'entregas', expected: number, filters = f, bucket?: string) => {
          const list = listOf(rows, filters, alvo, window, TODAY, bucket);
          expect(list.total).toBe(expected);
          expect(list.items.length + list.hiddenCount).toBe(list.total);
          expect(list.items.every((i) => rows.find((p) => p.id === i.projectId)!.visible)).toBe(true);
        };
        const st = charts.stackedBySector;
        const open = buildProjetosAnalysis(rows, {}, window, TODAY);
        if (open.stackedBySector.totals.total > 0) seen.projetosComEtapas++;
        if (open.deliveriesSeries.total > 0) seen.projetosComEntregas++;
        expect(st.sectors.reduce((a, s) => a + s.noPrazo + s.atrasadas, 0)).toBe(st.totals.total);
        expect(stackedItems(rows, f, TODAY)).toHaveLength(st.totals.total);
        check('etapas', st.totals.total);
        for (const s of st.sectors) {
          // Selecionar o setor mantém os filtros ativos; segmento (etapas) só se não houver filtro de etapas.
          check('etapas', s.noPrazo + s.atrasadas, { ...f, setor: s.code });
          if (f.etapas === undefined) {
            check('etapas', s.atrasadas, { ...f, setor: s.code, etapas: 'atrasada' });
            check('etapas', s.noPrazo, { ...f, setor: s.code, etapas: 'no_prazo' });
          }
        }
        const dl = charts.deadlineBuckets;
        expect(dl.groups.reduce((a, g) => a + g.count, 0)).toBe(dl.total);
        expect(deadlineItems(rows, f, TODAY)).toHaveLength(dl.total);
        check('prazo', dl.total);
        if (f.prazo === undefined) for (const g of dl.groups) check('prazo', g.count, { ...f, prazo: g.key });
        const sd = charts.statusDistribution;
        expect(sd.items.reduce((a, i) => a + i.count, 0)).toBe(sd.total);
        expect(statusItems(rows, f, TODAY)).toHaveLength(sd.total);
        check('status', sd.total);
        if (f.situacao === undefined) for (const i of sd.items) check('status', i.count, { ...f, situacao: i.key });
        const ds = charts.deliveriesSeries;
        expect(ds.buckets.reduce((a, b) => a + b.count, 0)).toBe(ds.total);
        expect(deliveryItems(rows, f, window, TODAY)).toHaveLength(ds.total);
        check('entregas', ds.total);
        for (const b of ds.buckets) check('entregas', b.count, f, b.start);
      }),
      RUNS,
    );
  });
});

describe('Property 2 (Projetos): situação atual não depende do período', () => {
  /** **Validates: Requirements 5.6** */
  it('etapas por setor, grupos de prazo e status são iguais para duas janelas quaisquer', () => {
    fc.assert(
      fc.property(arbProjetoRows, arbProjetosFilters, arbWindow, arbWindow, (rows, f, w1, w2) => {
        const a = buildProjetosAnalysis(rows, f, w1, TODAY);
        const b = buildProjetosAnalysis(rows, f, w2, TODAY);
        expect(a.stackedBySector).toEqual(b.stackedBySector);
        expect(a.deadlineBuckets).toEqual(b.deadlineBuckets);
        expect(a.statusDistribution).toEqual(b.statusDistribution);
      }),
      RUNS,
    );
  });
});

afterAll(() => {
  expect(seen.negociosComDados).toBeGreaterThan(5);
  expect(seen.projetosComEtapas).toBeGreaterThan(5);
  expect(seen.projetosComEntregas).toBeGreaterThan(0);
});
