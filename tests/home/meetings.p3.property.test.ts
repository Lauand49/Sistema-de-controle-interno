// Feature: home-paineis-demo, Property 3: Próximas reuniões
/**
 * **Validates: Requirements 2.1**
 *
 * Para qualquer lista de reuniões, `selectUpcomingMeetings` devolve no máximo 5 itens, todos não ocultos, sem
 * `heldAt`, na janela [agora, agora + 14 dias] e em ordem crescente de `scheduledAt`; e não deixa de fora
 * nenhuma reunião elegível mais cedo que a última devolvida.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { selectUpcomingMeetings } from '@/lib/home/meetings';

const NOW = new Date('2026-10-10T15:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const arbInstant = fc
  .integer({ min: NOW.getTime() - 5 * DAY, max: NOW.getTime() + 20 * DAY })
  .map((ms) => new Date(ms));
const arbEdge = fc.constantFrom(new Date(NOW.getTime()), new Date(NOW.getTime() + 14 * DAY), new Date(NOW.getTime() + 14 * DAY + 1));
const arbMeeting = fc.record({
  id: fc.uuid(),
  scheduledAt: fc.option(fc.oneof(arbInstant, arbEdge), { nil: null }),
  heldAt: fc.option(arbInstant, { nil: null }),
  hiddenAt: fc.option(arbInstant, { nil: null }),
});

const eligible = (m: { scheduledAt: Date | null; heldAt: Date | null; hiddenAt: Date | null }) =>
  m.hiddenAt === null &&
  m.heldAt === null &&
  m.scheduledAt !== null &&
  m.scheduledAt.getTime() >= NOW.getTime() &&
  m.scheduledAt.getTime() <= NOW.getTime() + 14 * DAY;

describe('Property 3: Próximas reuniões', () => {
  it('até 5, elegíveis, em ordem crescente e sem pular uma mais cedo', () => {
    fc.assert(
      fc.property(fc.array(arbMeeting, { maxLength: 15 }), (meetings) => {
        const out = selectUpcomingMeetings(meetings, NOW);
        const all = meetings.filter(eligible);
        expect(out.length).toBe(Math.min(5, all.length));
        for (const m of out) expect(eligible(m)).toBe(true);
        for (let i = 1; i < out.length; i++) {
          expect(out[i - 1].scheduledAt.getTime()).toBeLessThanOrEqual(out[i].scheduledAt.getTime());
        }
        if (out.length > 0) {
          const last = out[out.length - 1].scheduledAt.getTime();
          const earlier = all.filter((m) => m.scheduledAt!.getTime() < last).length;
          expect(earlier).toBeLessThanOrEqual(out.length);
        }
      }),
      { numRuns: 100 },
    );
  });
});
