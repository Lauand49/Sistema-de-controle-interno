/**
 * Tarefa 8.4 (fluxo-comercial-funil-dashboard): agregação no banco dos indicadores comerciais (Req. 15.9, 15.11, 18.2).
 *
 * Usa o repositório REAL (`loadCommercialAggregates`) e a calculadora real sobre um cliente Prisma em memória que
 * avalia os `where` gerados (mesmo avaliador dos painéis). Sem rede e sem banco.
 */
import { describe, expect, it, vi } from 'vitest';
import { evalWhere } from './support/where-eval';
vi.mock('server-only', () => ({}));
import { loadCommercialAggregates } from '@/lib/dashboards/commercial-repository';
import { calculateCommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { periodWindow } from '@/lib/dashboards/period';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';

const d = (iso: string) => new Date(iso);
const NOW = d('2026-09-29T15:00:00.000Z');
const SALES = COMMERCIAL_CONFIG.salesUnitCode;

const PHASES: Record<string, { stageType: string; unit: string }> = {
  rd: { stageType: 'RD', unit: SALES },
  rp: { stageType: 'RP', unit: SALES },
  ganho: { stageType: 'GANHO', unit: SALES },
  perdido: { stageType: 'PERDIDO', unit: SALES },
  outraGanho: { stageType: 'GANHO', unit: 'GENTE' },
};
interface C { id: string; phaseId: string; cancelledAt?: Date | null }
interface E { cardId: string; type: string; at: string; to?: string | null }

function makeDb(cards: C[], events: E[]) {
  const calls: { model: string; method: string; args: unknown }[] = [];
  const cardRec = (c: C) => {
    const ph = PHASES[c.phaseId];
    return { cancelledAt: c.cancelledAt ?? null, phase: { stageType: ph.stageType, pipe: { unit: { code: ph.unit } } } };
  };
  const eventRec = (e: E) => ({ cardId: e.cardId, type: e.type, occurredAt: d(e.at), toPhaseId: e.to ?? null, card: cardRec(cards.find((c) => c.id === e.cardId)!) });
  const db: any = {
    phase: {
      findMany: async (args: any) => {
        calls.push({ model: 'phase', method: 'findMany', args });
        return Object.entries(PHASES)
          .map(([id, ph]) => ({ id, stageType: ph.stageType, pipe: { unit: { code: ph.unit } } }))
          .filter((p) => evalWhere(args.where, p))
          .map((p) => ({ id: p.id }));
      },
    },
    card: {
      count: async (args: any) => {
        calls.push({ model: 'card', method: 'count', args });
        return cards.filter((c) => evalWhere(args.where, cardRec(c))).length;
      },
    },
    commercialEvent: {
      groupBy: async (args: any) => {
        calls.push({ model: 'commercialEvent', method: 'groupBy', args });
        const groups = new Map<string, any[]>();
        for (const e of events.map(eventRec).filter((r) => evalWhere(args.where, r))) {
          const key = JSON.stringify(args.by.map((k: string) => (e as any)[k]));
          groups.set(key, [...(groups.get(key) ?? []), e]);
        }
        return [...groups.values()].map((rows) => {
          const out: any = Object.fromEntries(args.by.map((k: string) => [k, (rows[0] as any)[k]]));
          const times = rows.map((r) => r.occurredAt.getTime());
          if (args._min) out._min = { occurredAt: new Date(Math.min(...times)) };
          if (args._max) out._max = { occurredAt: new Date(Math.max(...times)) };
          if (args._count) out._count = { _all: rows.length };
          return out;
        });
      },
    },
  };
  return { db, calls };
}

async function run(cards: C[], events: E[], periodo: '7d' | '30d' | 'tudo' = '30d') {
  const { db, calls } = makeDb(cards, events);
  const rows = await loadCommercialAggregates(db);
  return { metrics: calculateCommercialMetrics({ rows, period: periodWindow(periodo, NOW) }), rows, calls };
}

describe('commercial-repository: semântica dos indicadores', () => {
  it('fechado, reaberto e fechado de novo conta 1 vez, pela data do primeiro fechamento (D-32)', async () => {
    const cards = [{ id: 'a', phaseId: 'ganho' }];
    const events: E[] = [
      { cardId: 'a', type: 'CLOSED_WON', at: '2026-09-01T12:00:00Z' },
      { cardId: 'a', type: 'REOPENED', at: '2026-09-10T12:00:00Z' },
      { cardId: 'a', type: 'CLOSED_WON', at: '2026-09-25T12:00:00Z' },
    ];
    expect((await run(cards, events, '30d')).metrics.wins).toBe(1);
    // O segundo fechamento está nos últimos 7 dias, mas o ganho é o primeiro.
    expect((await run(cards, events, '7d')).metrics.wins).toBe(0);
    expect((await run(cards, events, '30d')).metrics.reopened).toBe(1);
  });

  it('Card cancelado fica fora dos ganhos, entra em revertidos e não conta na Etapa de GANHO (D-35)', async () => {
    const cards = [{ id: 'a', phaseId: 'ganho', cancelledAt: d('2026-09-12T12:00:00Z') }];
    const events: E[] = [
      { cardId: 'a', type: 'CLOSED_WON', at: '2026-09-05T12:00:00Z' },
      { cardId: 'a', type: 'CANCELLED', at: '2026-09-12T12:00:00Z' },
    ];
    const { metrics } = await run(cards, events);
    expect(metrics.wins).toBe(0);
    expect(metrics.cancelled).toBe(1);
    expect(metrics.reopened).toBe(0);
  });

  it('Card_Legado_em_Ganho (sem CLOSED_WON) e Card sem evento nunca contam (D-26, D-45)', async () => {
    const cards = [
      { id: 'legado', phaseId: 'ganho' },
      { id: 'teste', phaseId: 'perdido' },
      { id: 'teste2', phaseId: 'rp' },
    ];
    const { metrics } = await run(cards, [], 'tudo');
    expect(metrics).toMatchObject({ wins: 0, lost: 0, reopened: 0, cancelled: 0, proposalsCompleted: 0 });
    // "Em aberto agora" é foto atual da etapa, não depende de evento.
    expect(metrics.proposalsOpenNow).toBe(1);
  });

  it('perdidos: só Card em PERDIDO agora, pelo evento de perda mais recente', async () => {
    const cards = [
      { id: 'a', phaseId: 'perdido' },
      { id: 'b', phaseId: 'rd' }, // perdeu, saiu de PERDIDO: não conta
    ];
    const events: E[] = [
      { cardId: 'a', type: 'LOST', at: '2026-05-01T12:00:00Z' },
      { cardId: 'a', type: 'LOST', at: '2026-09-20T12:00:00Z' },
      { cardId: 'b', type: 'LOST', at: '2026-09-20T12:00:00Z' },
    ];
    expect((await run(cards, events, '30d')).metrics.lost).toBe(1);
    expect((await run([cards[0]], [events[0]], '30d')).metrics.lost).toBe(0);
  });

  it('propostas concluídas excluem, no banco, a saída da RP para PERDIDO (R15.5)', async () => {
    const cards = [
      { id: 'a', phaseId: 'rd' },
      { id: 'b', phaseId: 'perdido' },
      { id: 'c', phaseId: 'ganho' },
    ];
    const events: E[] = [
      { cardId: 'a', type: 'RP_CONCLUDED', at: '2026-09-20T12:00:00Z', to: 'rd' },
      { cardId: 'b', type: 'RP_CONCLUDED', at: '2026-09-20T12:00:00Z', to: 'perdido' },
      { cardId: 'c', type: 'RP_CONCLUDED', at: '2026-09-20T12:00:00Z', to: null },
    ];
    const { metrics, rows } = await run(cards, events);
    // O Card que saiu para PERDIDO nem chega ao cálculo: o filtro é da consulta.
    expect(rows.proposals.map((p) => p.cardId).sort()).toEqual(['a', 'c']);
    expect(metrics.proposalsCompleted).toBe(2);
  });

  it('só considera a unidade de vendas', async () => {
    const cards = [{ id: 'g', phaseId: 'outraGanho' }];
    const events: E[] = [
      { cardId: 'g', type: 'CLOSED_WON', at: '2026-09-20T12:00:00Z' },
      { cardId: 'g', type: 'REOPENED', at: '2026-09-21T12:00:00Z' },
    ];
    expect((await run(cards, events, 'tudo')).metrics).toEqual({ wins: 0, reopened: 0, cancelled: 0, lost: 0, proposalsCompleted: 0, proposalsOpenNow: 0 });
  });

  it('propostas em aberto agora: foto atual, igual em qualquer período', async () => {
    const cards = [{ id: 'a', phaseId: 'rp' }, { id: 'b', phaseId: 'rp' }];
    for (const p of ['7d', '30d', 'tudo'] as const) expect((await run(cards, [], p)).metrics.proposalsOpenNow).toBe(2);
  });
});

describe('commercial-repository: o que as consultas leem (Req. 15.9, 15.11, 18.2)', () => {
  it('usa só agregações sobre CommercialEvent, Card e Phase, sem campos, descrição, contatos ou binário', async () => {
    const { calls } = await run([{ id: 'a', phaseId: 'ganho' }], [{ cardId: 'a', type: 'CLOSED_WON', at: '2026-09-20T12:00:00Z' }]);
    expect(new Set(calls.map((c) => `${c.model}.${c.method}`))).toEqual(
      new Set(['phase.findMany', 'card.count', 'commercialEvent.groupBy']),
    );
    expect(calls.some((c) => c.method === 'findMany' && c.model !== 'phase')).toBe(false);
    const dump = JSON.stringify(calls.map((c) => c.args));
    expect(dump).not.toMatch(/fieldValues?|CardFieldValue|description|contact|attachment|data|valueBefore|valueAfter|FinalNegotiated|OriginalProposal/i);
    // O único select é o id das Etapas PERDIDO da unidade.
    expect(calls.find((c) => c.model === 'phase')!.args).toMatchObject({ select: { id: true } });
  });

  it('o código da unidade vem da configuração comercial', async () => {
    const { calls } = await run([], []);
    expect(JSON.stringify(calls.map((c) => c.args))).toContain(`"code":"${SALES}"`);
  });
});

describe('cards por Etapa: Card cancelado fora da Etapa de GANHO (D-35, Req. 15.7)', () => {
  const cards = [
    { id: 'a', phaseId: 'ganho', assigneeId: 'u1', cancelledAt: null },
    { id: 'b', phaseId: 'ganho', assigneeId: 'u1', cancelledAt: d('2026-09-12T12:00:00Z') },
    { id: 'c', phaseId: 'rp', assigneeId: 'u1', cancelledAt: null },
  ];
  const rec = (c: (typeof cards)[number]) => ({
    ...c,
    phase: { stageType: PHASES[c.phaseId].stageType, pipe: { unit: { code: PHASES[c.phaseId].unit } } },
  });
  const db: any = {
    card: {
      groupBy: async ({ by, where }: any) => {
        const counts = new Map<string, number>();
        for (const c of cards.map(rec).filter((r) => evalWhere(where, r))) counts.set((c as any)[by[0]], (counts.get((c as any)[by[0]]) ?? 0) + 1);
        return [...counts].map(([k, n]) => ({ [by[0]]: k, _count: { _all: n } }));
      },
    },
    phase: {
      findMany: async ({ where }: any) =>
        where.id.in.map((id: string) => ({
          id, name: id, order: 1, isFinal: false,
          pipe: { id: 'p', name: 'p', createdAt: d('2026-01-01T00:00:00Z'), unit: { code: SALES, name: SALES } },
        })),
    },
  };
  it('contagem por Etapa da unidade', async () => {
    const { prismaDashboardRepository } = await import('@/lib/dashboards/repository');
    const rows = await prismaDashboardRepository(db).cardRowsByPhase(['ganho', 'rp']);
    expect(Object.fromEntries(rows.map((r) => [r.key, r.count]))).toEqual({ ganho: 1, rp: 1 });
  });
  it('contagem por Etapa do membro', async () => {
    const { prismaDashboardRepository } = await import('@/lib/dashboards/repository');
    const groups = await prismaDashboardRepository(db).memberCardPhases('u1', 'ALL');
    const counts = Object.fromEntries(groups.flatMap((g) => g.phases.map((p) => [p.id, p.cards])));
    expect(counts).toEqual({ ganho: 1, rp: 1 });
  });
});
