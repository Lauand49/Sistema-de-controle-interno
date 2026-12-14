/**
 * Tarefa 8.2 (fluxo-comercial-funil-dashboard): indicadores comerciais puros (Req. 15.2 a 15.6, 15.8, 15.14).
 */
import { describe, expect, it } from 'vitest';
import { calculateCommercialMetrics, type CommercialAggregateRows } from '@/lib/dashboards/commercial-metrics';
import { periodWindow, type PeriodWindow } from '@/lib/dashboards/period';

const d = (iso: string) => new Date(iso);
// 29/09/2026 12:00 em São Paulo (UTC-3).
const NOW = d('2026-09-29T15:00:00.000Z');
const EMPTY: CommercialAggregateRows = { closings: [], losses: [], proposals: [], reversals: [], proposalsOpenNow: 0 };
const calc = (rows: Partial<CommercialAggregateRows>, period: PeriodWindow = periodWindow('30d', NOW)) =>
  calculateCommercialMetrics({ rows: { ...EMPTY, ...rows }, period });

describe('commercial-metrics: sem dados', () => {
  it('tudo zero (Card sem Evento_Comercial nunca gera linha, Req. 15.14)', () => {
    expect(calc({})).toEqual({ wins: 0, reopened: 0, cancelled: 0, lost: 0, proposalsCompleted: 0, proposalsOpenNow: 0 });
  });
});

describe('commercial-metrics: limites do período em America/Sao_Paulo (Req. 15.2)', () => {
  const w7 = periodWindow('7d', NOW);
  it('7d começa à 00:00 de São Paulo, 6 dias antes de hoje', () => {
    expect(w7.from!.toISOString()).toBe('2026-09-23T03:00:00.000Z');
    expect(calc({ closings: [{ cardId: 'a', occurredAt: d('2026-09-23T03:00:00.000Z') }] }, w7).wins).toBe(1);
    expect(calc({ closings: [{ cardId: 'a', occurredAt: d('2026-09-23T02:59:59.999Z') }] }, w7).wins).toBe(0);
  });
  it('evento depois de agora fica fora', () => {
    expect(calc({ closings: [{ cardId: 'a', occurredAt: d('2026-09-29T15:00:00.001Z') }] }, w7).wins).toBe(0);
    expect(calc({ closings: [{ cardId: 'a', occurredAt: NOW }] }, w7).wins).toBe(1);
  });
});

describe('commercial-metrics: período "tudo" (Req. 15.8)', () => {
  it('inclui todos os eventos, mesmo muito antigos', () => {
    const r = calc(
      {
        closings: [{ cardId: 'a', occurredAt: d('2020-01-01T00:00:00Z') }],
        losses: [{ cardId: 'b', occurredAt: d('2021-01-01T00:00:00Z') }],
        proposals: [{ cardId: 'c', occurredAt: d('2019-01-01T00:00:00Z') }],
        reversals: [
          { type: 'REOPENED', occurredAt: d('2018-01-01T00:00:00Z') },
          { type: 'CANCELLED', occurredAt: d('2018-02-01T00:00:00Z') },
        ],
      },
      periodWindow('tudo', NOW),
    );
    expect(r).toMatchObject({ wins: 1, lost: 1, proposalsCompleted: 1, reopened: 1, cancelled: 1 });
  });
});

describe('commercial-metrics: ganhos (Req. 15.2)', () => {
  it('Card fechado, reaberto e fechado de novo conta uma vez, pela data do primeiro fechamento', () => {
    const rows = [
      { cardId: 'a', occurredAt: d('2026-09-01T12:00:00Z') },
      { cardId: 'a', occurredAt: d('2026-09-20T12:00:00Z') },
    ];
    expect(calc({ closings: rows }, periodWindow('30d', NOW)).wins).toBe(1);
    // O segundo fechamento cai nos últimos 7 dias, mas o ganho é o primeiro: fora do período.
    expect(calc({ closings: rows }, periodWindow('7d', NOW)).wins).toBe(0);
  });
  it('dois Cards distintos contam dois', () => {
    const at = d('2026-09-25T12:00:00Z');
    expect(calc({ closings: [{ cardId: 'a', occurredAt: at }, { cardId: 'b', occurredAt: at }] }).wins).toBe(2);
  });
});

describe('commercial-metrics: revertidos (Req. 15.3)', () => {
  it('Reabertura e Cancelamento ficam em tipos separados, cada um na sua data', () => {
    const r = calc({
      reversals: [
        { type: 'REOPENED', occurredAt: d('2026-09-10T12:00:00Z') },
        { type: 'REOPENED', occurredAt: d('2026-09-11T12:00:00Z'), count: 2 },
        { type: 'CANCELLED', occurredAt: d('2026-09-12T12:00:00Z') },
        { type: 'CANCELLED', occurredAt: d('2026-01-01T12:00:00Z') },
      ],
    });
    expect(r.reopened).toBe(3);
    expect(r.cancelled).toBe(1);
  });
  it('Card cancelado não aparece em ganhos (o repositório não o entrega) e aparece em revertidos', () => {
    const r = calc({ closings: [], reversals: [{ type: 'CANCELLED', occurredAt: d('2026-09-12T12:00:00Z') }] });
    expect(r.wins).toBe(0);
    expect(r.cancelled).toBe(1);
  });
});

describe('commercial-metrics: perdidos (Req. 15.4)', () => {
  it('usa o evento de perda mais recente do Card, uma vez por Card', () => {
    const rows = [
      { cardId: 'a', occurredAt: d('2026-05-01T12:00:00Z') },
      { cardId: 'a', occurredAt: d('2026-09-20T12:00:00Z') },
    ];
    expect(calc({ losses: rows }).lost).toBe(1);
    // Só a perda antiga estaria no período "mais antigo"; vale a mais recente.
    expect(calc({ losses: [rows[0]] }).lost).toBe(0);
  });
});

describe('commercial-metrics: propostas (Req. 15.5, 15.6)', () => {
  it('saída da RP para PERDIDO não conta como proposta concluída', () => {
    const at = d('2026-09-20T12:00:00Z');
    const r = calc({
      proposals: [
        { cardId: 'a', occurredAt: at, toStageType: 'PERDIDO' },
        { cardId: 'b', occurredAt: at, toStageType: 'GANHO' },
        { cardId: 'c', occurredAt: at },
      ],
    });
    expect(r.proposalsCompleted).toBe(2);
  });
  it('conta o Card uma vez, pela primeira conclusão', () => {
    const rows = [
      { cardId: 'a', occurredAt: d('2026-09-02T12:00:00Z') },
      { cardId: 'a', occurredAt: d('2026-09-25T12:00:00Z') },
    ];
    expect(calc({ proposals: rows }, periodWindow('30d', NOW)).proposalsCompleted).toBe(1);
    expect(calc({ proposals: rows }, periodWindow('7d', NOW)).proposalsCompleted).toBe(0);
  });
  it('propostas em aberto agora é foto atual: ignora o período', () => {
    expect(calc({ proposalsOpenNow: 4 }, periodWindow('7d', NOW)).proposalsOpenNow).toBe(4);
    expect(calc({ proposalsOpenNow: 4 }, periodWindow('tudo', NOW)).proposalsOpenNow).toBe(4);
  });
});
