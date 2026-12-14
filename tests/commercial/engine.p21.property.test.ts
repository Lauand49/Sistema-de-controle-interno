// Feature: fluxo-comercial-funil-dashboard, Property 21: Card legado em Ganho nunca é revertido nem contado
/**
 * **Validates: Requirements 12.16, 15.14**
 *
 * Card em GANHO sem `CLOSED_WON` (com qualquer combinação de outros eventos): Reabertura, Cancelamento, Ajuste de valor e
 * saída de GANHO são recusados sem gravar evento nem alterar o Card. E o Card não aparece em nenhum indicador: as linhas
 * agregadas saem do repositório real dos painéis (`loadCommercialAggregates`) sobre dados em memória, e a calculadora real
 * (`commercial-metrics.ts`) dá o mesmo resultado com e sem os Cards legados.
 */
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
vi.mock('server-only', () => ({}));
import { loadCommercialAggregates } from '@/lib/dashboards/commercial-repository';
import { calculateCommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { periodWindow } from '@/lib/dashboards/period';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { evalWhere } from '../dashboards/support/where-eval';
import { arbMoney, arbReason, newSim, step, type Action } from './support/arb-commercial';
import type { CommercialEventType } from '@/lib/commercial/types';

const NOW = new Date('2027-06-30T15:00:00.000Z');
const SALES = COMMERCIAL_CONFIG.salesUnitCode;
const PHASES: Record<string, { stageType: string }> = { rd: { stageType: 'RD' }, rp: { stageType: 'RP' }, ganho: { stageType: 'GANHO' }, perdido: { stageType: 'PERDIDO' } };
interface MemCard { id: string; phaseId: string; cancelledAt: Date | null }
interface MemEvent { cardId: string; type: CommercialEventType; at: Date; to: string | null }

/** Cliente Prisma em memória que avalia os `where` do repositório real (mesmo avaliador de `commercial-repository.test.ts`). */
function memoryDb(cards: MemCard[], events: MemEvent[]) {
  const cardRec = (card: MemCard) => ({ cancelledAt: card.cancelledAt, phase: { stageType: PHASES[card.phaseId].stageType, pipe: { unit: { code: SALES } } } });
  const eventRec = (event: MemEvent) => ({ cardId: event.cardId, type: event.type, occurredAt: event.at, toPhaseId: event.to, card: cardRec(cards.find((card) => card.id === event.cardId)!) });
  return {
    phase: { findMany: async (args: any) => Object.entries(PHASES).map(([id, phase]) => ({ id, stageType: phase.stageType, pipe: { unit: { code: SALES } } })).filter((phase) => evalWhere(args.where, phase)).map((phase) => ({ id: phase.id })) },
    card: { count: async (args: any) => cards.filter((card) => evalWhere(args.where, cardRec(card))).length },
    commercialEvent: {
      groupBy: async (args: any) => {
        const groups = new Map<string, any[]>();
        for (const row of events.map(eventRec).filter((record) => evalWhere(args.where, record))) {
          const key = JSON.stringify(args.by.map((field: string) => (row as any)[field]));
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.values()].map((rows) => {
          const out: any = Object.fromEntries(args.by.map((field: string) => [field, (rows[0] as any)[field]]));
          const times = rows.map((row) => row.occurredAt.getTime());
          if (args._min) out._min = { occurredAt: new Date(Math.min(...times)) };
          if (args._max) out._max = { occurredAt: new Date(Math.max(...times)) };
          if (args._count) out._count = { _all: rows.length };
          return out;
        });
      },
    },
  } as any;
}

/**
 * O Card legado nasce sem nenhum evento (D-45). Para o motor, qualquer evento que não seja `CLOSED_WON` mantém o Card
 * legado; nos indicadores, só entram eventos que o sistema pode gravar num Card em GANHO sem fechamento (plano e ocultação).
 * `RP_CONCLUDED` sem `CLOSED_WON` num Card em GANHO não é produzível pelo fluxo e, por contar "propostas concluídas", não
 * entra neste gerador.
 */
const arbLegacyEvents = fc.array(fc.constantFrom<CommercialEventType>('RP_CONCLUDED', 'PLAN_CONFIRMED', 'MEETING_HIDDEN'), { maxLength: 4 });
const arbLegacyMetricEvents = fc.array(fc.constantFrom<CommercialEventType>('PLAN_CONFIRMED', 'MEETING_HIDDEN'), { maxLength: 4 });
const arbDay = fc.integer({ min: Date.UTC(2027, 3, 1), max: Date.UTC(2027, 5, 29) }).map((ms) => new Date(ms));

const arbLegacyAction: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constant('move' as const), to: fc.constantFrom('reu', 'rd', 'rp', 'perdido'), original: arbMoney, final: arbMoney, justification: arbReason, lossReason: arbReason }),
  fc.record({ kind: fc.constant('adjust' as const), value: arbMoney, justification: arbReason }),
  fc.record({ kind: fc.constant('reopen' as const), to: fc.constantFrom('reu', 'rd', 'rp'), justification: arbReason }),
  fc.record({ kind: fc.constant('cancel' as const), justification: arbReason }),
);

describe('Property 21: Card legado em Ganho nunca é revertido nem contado', () => {
  it('toda ação sobre um Card legado em GANHO é recusada, sem evento e sem mudar o Card', () => {
    fc.assert(
      fc.property(arbLegacyEvents, fc.array(arbLegacyAction, { minLength: 1, maxLength: 12 }), (types, actions) => {
        const initial = newSim('ganho', { events: types.map((type, index) => ({ type, occurredAt: new Date(Date.UTC(2027, 0, 1 + index)) })) });
        let sim = initial;
        for (const action of actions) {
          const result = step(sim, action);
          if (action.kind === 'move' && action.to === 'ganho') continue;
          // Qualquer ação é recusada como legado, não importa a justificativa, o valor ou o destino.
          expect(result.ok).toBe(false);
          expect(result.code).toBe('LEGACY_WON_CARD');
          expect(result.events).toEqual([]);
          expect(result.sim.snapshot).toEqual(initial.snapshot);
          expect(result.sim.log).toEqual([]);
          sim = result.sim;
        }
      }),
      { numRuns: 100 },
    );
  });

  it('o Card legado não aparece em nenhum indicador comercial: o resultado é o mesmo com e sem ele', async () => {
    const arbCard = fc.record({
      events: fc.array(fc.record({ type: fc.constantFrom<CommercialEventType>('RP_CONCLUDED', 'CLOSED_WON', 'LOST', 'REOPENED', 'CANCELLED'), at: arbDay }), { maxLength: 4 }),
      phaseId: fc.constantFrom('rd', 'rp', 'ganho', 'perdido'),
      cancelled: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(arbCard, { maxLength: 8 }), fc.constantFrom('7d' as const, '30d' as const, '90d' as const, 'tudo' as const), arbLegacyMetricEvents, async (generated, periodo, legacyEventTypes) => {
        const cards: MemCard[] = [];
        const events: MemEvent[] = [];
        for (const [index, item] of generated.entries()) {
          const id = `n${index}`;
          cards.push({ id, phaseId: item.phaseId, cancelledAt: item.cancelled ? NOW : null });
          for (const event of item.events) events.push({ cardId: id, type: event.type, at: event.at, to: null });
        }
        const metrics = async (withLegacy: boolean) => {
          const allCards = [...cards];
          const allEvents = [...events];
          if (withLegacy) {
            // Cards legados em GANHO: nunca têm CLOSED_WON; só eventos que não são de fechamento.
            for (const [index, type] of legacyEventTypes.entries()) {
              allCards.push({ id: `legado${index}`, phaseId: 'ganho', cancelledAt: null });
              allEvents.push({ cardId: `legado${index}`, type, at: new Date(Date.UTC(2027, 5, 20)), to: null });
            }
            allCards.push({ id: 'legado-sem-evento', phaseId: 'ganho', cancelledAt: null });
          }
          const rows = await loadCommercialAggregates(memoryDb(allCards, allEvents));
          return { rows, metrics: calculateCommercialMetrics({ rows, period: periodWindow(periodo, NOW) }) };
        };
        const without = await metrics(false);
        const withLegacy = await metrics(true);
        // Nenhuma linha agregada (fechamento, perda, proposta, reversão) pertence a um Card legado.
        const ids = [...withLegacy.rows.closings, ...withLegacy.rows.losses, ...withLegacy.rows.proposals].map((row) => row.cardId);
        expect(ids.filter((id) => id.startsWith('legado'))).toEqual([]);
        // Com e sem os Cards legados, todos os indicadores são iguais.
        expect(withLegacy.metrics).toEqual(without.metrics);
      }),
      { numRuns: 100 },
    );
  });
});
