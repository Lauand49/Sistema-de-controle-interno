/** GET /api/cards/[id]/commercial expõe o resumo da reunião ocultada (tipo, marcada, realizada, hadDocument) nos eventos MEETING_HIDDEN. */
import { describe, expect, it, vi } from 'vitest';
import { parseHiddenMeetingSnapshot } from '@/lib/commercial/meetings';

const world = vi.hoisted(() => ({ events: [] as any[] }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'neg' } }) }));
vi.mock('@/lib/users', () => ({
  findUserDTO: async () => ({ id: 'neg', name: 'Ana', email: 'a@x', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [] }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    phase: { findMany: async () => [] },
    pricingProposal: { findUnique: async () => null },
  },
}));
vi.mock('@/lib/commercial/repository', () => ({
  loadCommercialCard: async () => ({
    id: 'c1', cancelledAt: null, finalNegotiatedValue: null, projectPlan: null, documentAttachments: [], commercialEvents: world.events,
    phase: { stageType: 'GANHO', pipe: { unit: { code: 'NEGOCIOS' } } },
  }),
}));

const event = (over: Record<string, unknown>) => ({
  id: 'e', type: 'MEETING_HIDDEN', occurredAt: new Date('2026-03-02T10:00:00Z'), actorNameSnapshot: 'Ana', fromPhaseId: null, toPhaseId: null,
  valueBefore: null, valueAfter: null, justification: 'Registrada por engano', metadata: null, ...over,
});
const get = async () => {
  const { GET } = await import('@/app/api/cards/[id]/commercial/route');
  const res = await GET(new Request('http://x'), { params: { id: 'c1' } });
  return (await res.json()) as any;
};

describe('GET /api/cards/[id]/commercial: reunião ocultada', () => {
  it('MEETING_HIDDEN traz o resumo da reunião a partir do metadata, sem outros campos', async () => {
    world.events = [
      event({ metadata: { meetingId: 'm1', type: 'RD', scheduledAt: '2026-03-01T13:00:00.000Z', heldAt: null, hadDocument: true, notes: 'não deve sair', extra: 1 } }),
      { ...event({ id: 'e2', type: 'CLOSED_WON' }), metadata: { type: 'RD' } },
    ];
    const body = await get();
    expect(body.events[0].meeting).toEqual({ meetingId: 'm1', type: 'RD', scheduledAt: '2026-03-01T13:00:00.000Z', heldAt: null, hadDocument: true });
    expect(body.events[0].justification).toBe('Registrada por engano');
    expect('meeting' in body.events[1]).toBe(false);
  });

  it('metadata ausente ou malformado devolve meeting null, sem quebrar a resposta', async () => {
    world.events = [event({ id: 'a', metadata: null }), event({ id: 'b', metadata: { type: 'XX' } })];
    const body = await get();
    expect(body.events.map((item: any) => item.meeting)).toEqual([null, null]);
  });
});

describe('parseHiddenMeetingSnapshot', () => {
  it('aceita texto JSON e normaliza hadDocument não booleano para false', () => {
    expect(parseHiddenMeetingSnapshot(JSON.stringify({ meetingId: 'm', type: 'RP', scheduledAt: null, heldAt: '2026-03-01T13:00:00.000Z', hadDocument: 'sim' })))
      .toEqual({ meetingId: 'm', type: 'RP', scheduledAt: null, heldAt: '2026-03-01T13:00:00.000Z', hadDocument: false });
  });
  it.each([[null], ['não é json'], [[1]], [{ type: 'RD', scheduledAt: 5 }]])('rejeita %j', (input) => {
    expect(parseHiddenMeetingSnapshot(input)).toBeNull();
  });
});
