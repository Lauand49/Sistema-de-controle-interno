/**
 * Exemplos dos agregadores da área de análise (Etapa 12, tarefa 2.3): buckets sem eventos, semana × mês, conversão
 * sem coorte, origem indisponível, pipeline sem cancelados e escopo da lista de projetos por perfil.
 */
import { describe, expect, it } from 'vitest';
import { analysisWindow, saoPauloDayKey } from '@/lib/dashboards/period';
import { buildBuckets } from '@/lib/paineis/buckets';
import {
  buildNegociosAnalysis,
  cardsOf,
  type NegociosCardRow,
  type NegociosRows,
} from '@/lib/paineis/negocios-aggregate';
import { buildProjetosAnalysis, deadlineBuckets, listOf, projectDeadlineGroup, type ProjetoRow } from '@/lib/paineis/projetos-aggregate';

const NOW = new Date('2026-06-15T15:00:00.000Z'); // segunda-feira, 12:00 em São Paulo
const TODAY = saoPauloDayKey(NOW);
const at = (day: string, hour = 12) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00.000-03:00`);
// 28 dias: 2026-05-19 a 2026-06-15 (quatro semanas a partir de `de`)
const W28 = analysisWindow({ periodo: 'custom', de: '2026-05-19', ate: '2026-06-15' }, NOW);

const PHASES = [
  { id: 'rd', name: 'Reunião marcada', stageType: 'RD', order: 1, pipeName: 'Funil' },
  { id: 'rp', name: 'Proposta', stageType: 'RP', order: 2, pipeName: 'Funil' },
  { id: 'ganho', name: 'Ganho', stageType: 'GANHO', order: 3, pipeName: 'Funil' },
  { id: 'perdido', name: 'Perdido', stageType: 'PERDIDO', order: 4, pipeName: 'Funil' },
];
function card(id: string, over: Partial<NegociosCardRow> = {}): NegociosCardRow {
  return { id, title: `Card ${id}`, phaseId: 'rd', assigneeId: null, assigneeName: null, createdAt: at('2026-05-01'), cancelledAt: null, origin: null, ...over };
}
function rows(over: Partial<NegociosRows> = {}): NegociosRows {
  return { phases: PHASES, cards: [], events: { closings: [], losses: [], proposals: [] }, leads: [], ...over };
}

describe('buckets', () => {
  it('semanas começam em `de`, são contíguas e o último pode ser parcial', () => {
    const b = buildBuckets('2026-05-19', '2026-06-15', 'semana');
    expect(b.map((x) => x.start)).toEqual(['2026-05-19', '2026-05-26', '2026-06-02', '2026-06-09']);
    expect(b[3].end).toBe('2026-06-15');
    const partial = buildBuckets('2026-06-01', '2026-06-10', 'semana');
    expect(partial.map((x) => [x.start, x.end])).toEqual([['2026-06-01', '2026-06-07'], ['2026-06-08', '2026-06-10']]);
  });
  it('meses seguem o calendário; o primeiro e o último são cortados pelo período', () => {
    const b = buildBuckets('2026-04-20', '2026-06-15', 'mes');
    expect(b.map((x) => [x.start, x.end, x.label])).toEqual([
      ['2026-04-20', '2026-04-30', 'abr/26'],
      ['2026-05-01', '2026-05-31', 'mai/26'],
      ['2026-06-01', '2026-06-15', 'jun/26'],
    ]);
  });
});

describe('Negócios: séries', () => {
  const data = rows({
    cards: [card('a', { phaseId: 'ganho' }), card('b', { phaseId: 'perdido' }), card('c', { phaseId: 'rp' })],
    events: {
      closings: [{ cardId: 'a', occurredAt: at('2026-05-28') }],
      losses: [{ cardId: 'b', occurredAt: at('2026-06-10') }],
      proposals: [
        { cardId: 'a', occurredAt: at('2026-05-20'), toStageType: 'GANHO' },
        { cardId: 'c', occurredAt: at('2026-05-21'), toStageType: 'RP' },
        { cardId: 'b', occurredAt: at('2026-05-22'), toStageType: 'PERDIDO' }, // saída para PERDIDO não conta
      ],
    },
  });
  it('semanas sem eventos aparecem com 0 e a soma bate com o total', () => {
    const g = buildNegociosAnalysis(data, { agrupar: 'semana' }, W28).groupedSeries;
    expect(g.buckets).toHaveLength(4);
    expect(g.buckets.map((b) => [b.propostas, b.ganhos, b.perdas])).toEqual([
      [2, 0, 0],
      [0, 1, 0],
      [0, 0, 0],
      [0, 0, 1],
    ]);
    expect(g.totals).toEqual({ propostas: 2, ganhos: 1, perdas: 1 });
  });
  it('por mês: mesmos eventos, buckets do calendário e mesmos totais', () => {
    const g = buildNegociosAnalysis(data, { agrupar: 'mes' }, W28).groupedSeries;
    expect(g.buckets.map((b) => [b.label, b.propostas, b.ganhos, b.perdas])).toEqual([
      ['mai/26', 2, 1, 0],
      ['jun/26', 0, 0, 1],
    ]);
    expect(g.totals).toEqual({ propostas: 2, ganhos: 1, perdas: 1 });
  });
  it('a lista do bucket traz só id, título, etapa e responsável (sem valores)', () => {
    const list = cardsOf(data, { agrupar: 'semana', serie: 'ganhos', bucket: '2026-05-26' }, W28);
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(['assigneeId', 'assigneeName', 'at', 'id', 'phaseId', 'phaseName', 'serie', 'title']);
    expect(cardsOf(data, { agrupar: 'semana', serie: 'ganhos', bucket: '2099-01-01' }, W28)).toEqual([]);
  });
  it('filtro de responsável restringe gráfico e lista da mesma forma', () => {
    const withOwner = rows({ ...data, cards: data.cards.map((c) => (c.id === 'a' ? { ...c, assigneeId: 'u1', assigneeName: 'Ana' } : c)) });
    const a = buildNegociosAnalysis(withOwner, { agrupar: 'semana', resp: 'u1' }, W28);
    expect(a.groupedSeries.totals).toEqual({ propostas: 1, ganhos: 1, perdas: 0 });
    expect(cardsOf(withOwner, { agrupar: 'semana', resp: 'u1', serie: 'propostas' }, W28).map((c) => c.id)).toEqual(['a']);
  });
});

describe('Negócios: pipeline', () => {
  const data = rows({
    cards: [card('a', { phaseId: 'rp' }), card('b', { phaseId: 'ganho' }), card('c', { phaseId: 'ganho', cancelledAt: at('2026-06-01') })],
    events: { closings: [{ cardId: 'b', occurredAt: at('2026-06-02') }], losses: [], proposals: [] },
  });
  it('não conta card cancelado em Ganho e não muda com o período', () => {
    const p = buildNegociosAnalysis(data, { agrupar: 'semana' }, W28).pipelineByPhase;
    expect(p.phases.map((x) => [x.name, x.count])).toEqual([['Reunião marcada', 0], ['Proposta', 1], ['Ganho', 1], ['Perdido', 0]]);
    expect(p.total).toBe(2);
    const w7 = analysisWindow({ periodo: '7d' }, NOW);
    expect(buildNegociosAnalysis(data, { agrupar: 'semana' }, w7).pipelineByPhase).toEqual(p);
  });
});

describe('Negócios: conversão', () => {
  it('é null sem coorte (nenhum card criado no período)', () => {
    const data = rows({ cards: [card('a', { createdAt: at('2026-01-10') })] });
    expect(buildNegociosAnalysis(data, { agrupar: 'semana' }, W28).conversion).toBeNull();
  });
  it('numerador e denominador são da mesma coorte (cards criados no período) e a coorte é informada', () => {
    const data = rows({
      cards: [
        card('a', { createdAt: at('2026-05-25'), phaseId: 'ganho' }),
        card('b', { createdAt: at('2026-05-26') }),
        card('c', { createdAt: at('2026-05-27') }),
        card('d', { createdAt: at('2026-01-02'), phaseId: 'ganho' }), // ganhou, mas é de outra coorte
      ],
      events: {
        closings: [
          { cardId: 'a', occurredAt: at('2026-06-01') },
          { cardId: 'd', occurredAt: at('2026-06-02') },
        ],
        losses: [],
        proposals: [],
      },
    });
    const c = buildNegociosAnalysis(data, { agrupar: 'semana' }, W28).conversion!;
    expect(c).toMatchObject({ cohort: 'Cards criados no período', numerator: 1, denominator: 3, de: '2026-05-19', ate: '2026-06-15' });
    expect(c.rate).toBeCloseTo(1 / 3);
  });
});

describe('Negócios: leads por origem e responsável', () => {
  const lead = (over: Record<string, unknown> = {}) => ({ assigneeId: null, assigneeName: null, createdAt: at('2026-06-01'), origin: null, ...over }) as NegociosRows['leads'][number];
  it('origem é null (indisponível) quando nenhum lead tem origem registrada, com o motivo na resposta', () => {
    const a = buildNegociosAnalysis(rows({ leads: [lead(), lead()] }), { agrupar: 'semana' }, W28);
    expect(a.leadsByOrigin).toBeNull();
    expect(a.leadsByAssignee.items).toEqual([{ key: '', label: 'Sem responsável', count: 2 }]);
  });
  it('com origem: separa por fonte do minerador e "Sem origem registrada"; respeita o período', () => {
    const a = buildNegociosAnalysis(
      rows({
        leads: [
          lead({ origin: 'GOOGLE', assigneeId: 'u1', assigneeName: 'Ana' }),
          lead({ origin: 'GOOGLE', assigneeId: 'u1', assigneeName: 'Ana' }),
          lead({ origin: 'OSM' }),
          lead(),
          lead({ origin: 'OSM', createdAt: at('2025-01-01') }),
        ],
      }),
      { agrupar: 'semana' },
      W28,
    );
    expect(a.leadsByOrigin!.items.map((i) => [i.label, i.count])).toEqual([
      ['Google (minerador)', 2],
      ['OpenStreetMap (minerador)', 1],
      ['Sem origem registrada', 1],
    ]);
    expect(a.leadsByOrigin!.total).toBe(4);
    expect(a.leadsByAssignee.items[0]).toMatchObject({ label: 'Ana', count: 2 });
  });
});

// ───────────────────────────── Projetos ─────────────────────────────
function proj(id: string, over: Partial<ProjetoRow> & { unit?: string; late?: boolean; team?: string[]; effective?: string } = {}): ProjetoRow {
  const { unit = 'TEC', late = false, team = [], effective = '2026-06-30', ...rest } = over;
  return {
    id,
    name: `Projeto ${id}`,
    statusGeral: late ? 'atrasado' : 'em_andamento',
    completedAt: null,
    generalEffective: '2026-08-01',
    visible: true,
    stages: [{ order: 1, status: 'INICIADA', unitCode: unit, unitName: unit === 'TEC' ? 'Tecnologia' : 'Dados', effective, late, teamUserIds: team }],
    ...rest,
  };
}
const concluded = (id: string, day: string, over: Partial<ProjetoRow> = {}): ProjetoRow => ({
  ...proj(id),
  statusGeral: 'concluido',
  completedAt: at(day),
  generalEffective: null,
  stages: [{ order: 1, status: 'CONCLUIDA', unitCode: 'TEC', unitName: 'Tecnologia', effective: null, late: false, teamUserIds: [] }],
  ...over,
});

describe('Projetos', () => {
  const data = [
    proj('p1', { late: true, effective: '2026-06-10' }),
    proj('p2', { unit: 'DADOS', effective: TODAY }),
    proj('p3', { effective: '2026-06-20' }),
    proj('p4', { effective: '2026-07-10' }),
    proj('p5', { effective: '2026-12-01', generalEffective: '2026-12-31' }),
    concluded('p6', '2026-06-03'),
  ];
  it('grupos de prazo pelo dia civil de São Paulo (atrasado, hoje, 7 dias, 8 a 30 dias, depois)', () => {
    expect(data.slice(0, 5).map((p) => projectDeadlineGroup(p, TODAY))).toEqual(['atrasado', 'hoje', '7d', '30d', 'depois']);
    expect(projectDeadlineGroup(data[5], TODAY)).toBeNull();
    expect(deadlineBuckets(data, {}, TODAY).total).toBe(5);
  });
  it('etapas ativas no prazo × atrasadas por setor', () => {
    const s = buildProjetosAnalysis(data, {}, W28, TODAY).stackedBySector;
    expect(s.sectors).toEqual([
      { code: 'DADOS', name: 'Dados', noPrazo: 1, atrasadas: 0 },
      { code: 'TEC', name: 'Tecnologia', noPrazo: 3, atrasadas: 1 },
    ]);
  });
  it('entregas por semana incluem semanas vazias; status inclui encerrados', () => {
    const a = buildProjetosAnalysis(data, {}, W28, TODAY);
    expect(a.deliveriesSeries.agrupar).toBe('semana');
    expect(a.deliveriesSeries.buckets.map((b) => b.count)).toEqual([0, 0, 1, 0]);
    expect(a.statusDistribution.items.find((i) => i.key === 'concluido')!.count).toBe(1);
    expect(a.statusDistribution.total).toBe(6);
  });
  it('filtro de setor e de situação alteram gráfico e lista juntos', () => {
    const a = buildProjetosAnalysis(data, { setor: 'DADOS' }, W28, TODAY);
    expect(a.stackedBySector.totals.total).toBe(1);
    expect(listOf(data, { setor: 'DADOS' }, 'etapas', W28, TODAY).total).toBe(1);
    expect(buildProjetosAnalysis(data, { situacao: 'atrasado' }, W28, TODAY).deadlineBuckets.total).toBe(1);
  });
});

describe('Projetos: escopo da lista por perfil', () => {
  const data = [
    proj('p1', { visible: true, team: ['u1'], late: true, effective: '2026-06-10' }),
    proj('p2', { visible: false, team: ['u1'] }),
    proj('p3', { visible: false }),
  ];
  it('quem não vê o detalhe recebe a contagem (total e hiddenCount) e nenhum nome, id ou link', () => {
    const list = listOf(data.map((p) => ({ ...p, visible: false })), {}, 'prazo', W28, TODAY);
    expect(list.total).toBe(3);
    expect(list.hiddenCount).toBe(3);
    expect(list.items).toEqual([]);
    expect(JSON.stringify(list)).not.toContain('Projeto');
  });
  it('quem vê parte dos projetos recebe só os visíveis e a diferença em hiddenCount', () => {
    const list = listOf(data, {}, 'prazo', W28, TODAY);
    expect(list.items.map((i) => i.projectId)).toEqual(['p1']);
    expect(list).toMatchObject({ total: 3, hiddenCount: 2 });
  });
  it('o filtro resp (pessoa na equipe) só casa com projeto cujo detalhe a pessoa vê', () => {
    expect(deadlineBuckets(data, { resp: 'u1' }, TODAY).total).toBe(1);
    const list = listOf(data, { resp: 'u1' }, 'prazo', W28, TODAY);
    expect(list).toMatchObject({ total: 1, hiddenCount: 0 });
  });
  it('lista de etapas traz setor, ordem e situação da etapa', () => {
    const list = listOf(data, { etapas: 'atrasada' }, 'etapas', W28, TODAY);
    expect(list.items).toEqual([expect.objectContaining({ projectId: 'p1', setor: { code: 'TEC', name: 'Tecnologia' }, stageOrder: 1, late: true })]);
  });
});
