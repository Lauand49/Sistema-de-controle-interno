/** Ganho vigente: o helper único, a rota commercial (`wonActive`) e o POST de anexo concordam nos mesmos casos. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isGainCurrent, isLegacyWon } from '@/lib/commercial/gain';
import { canAttachProposal } from '@/lib/card-attachment';
import { emptyOrg } from '../execucao/support/fake-service-deps';
const world = vi.hoisted(() => ({ card: null as any, creates: 0 }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'u' } }) }));
vi.mock('@/lib/users', () => ({ findUserDTO: async () => ({ id: 'u', name: 'U', email: 'u@scitecjr.com', status: 'ATIVO', globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, sectors: [] }) }));
vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api')>()), withUnitOrg: async (actor: any) => ({ ...actor, org: emptyOrg() }) }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    phase: { findMany: async () => [] },
    pricingProposal: { findUnique: async () => null },
    $transaction: async () => { world.creates++; return { id: 'a', version: 1, fileName: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 1, createdAt: new Date() }; },
  },
}));
vi.mock('@/lib/commercial/repository', () => ({ loadCommercialCard: async () => world.card }));
const card = (stageType: string, events: string[], cancelledAt: Date | null = null, name = 'Etapa') => ({
  id: 'c1', cancelledAt, finalNegotiatedValue: null, projectPlan: null, documentAttachments: [],
  commercialEvents: events.map((type, i) => ({ id: `e${i}`, type, occurredAt: new Date(), actorNameSnapshot: 'U', fromPhaseId: null, toPhaseId: null, valueBefore: null, valueAfter: null, justification: null, metadata: null })),
  phase: { name, stageType, pipe: { unit: { code: 'NEGOCIOS' } } },
});
const CASES = [
  { nome: 'ganho vigente', c: () => card('GANHO', ['CLOSED_WON']), vigente: true, aceita: true },
  { nome: 'ganho legado (sem CLOSED_WON)', c: () => card('GANHO', []), vigente: false, aceita: false },
  { nome: 'ganho cancelado', c: () => card('GANHO', ['CLOSED_WON'], new Date()), vigente: false, aceita: false },
  { nome: 'reaberto (fora de GANHO, na RP)', c: () => card('RP', ['CLOSED_WON', 'REOPENED']), vigente: false, aceita: true },
  { nome: 'RD', c: () => card('RD', []), vigente: false, aceita: false },
];
describe('isGainCurrent / isLegacyWon', () => {
  it('só é vigente em GANHO, não cancelado e com CLOSED_WON', () => {
    expect(isGainCurrent({ stageType: 'GANHO', cancelledAt: null, eventTypes: ['CLOSED_WON'] })).toBe(true);
    expect(isGainCurrent({ stageType: 'GANHO', cancelledAt: null, eventTypes: [] })).toBe(false);
    expect(isGainCurrent({ stageType: 'GANHO', cancelledAt: new Date(), eventTypes: ['CLOSED_WON'] })).toBe(false);
    expect(isGainCurrent({ stageType: 'RP', cancelledAt: null, eventTypes: ['CLOSED_WON'] })).toBe(false);
    expect(isLegacyWon({ stageType: 'GANHO', eventTypes: [] })).toBe(true);
    expect(isLegacyWon({ stageType: 'GANHO', eventTypes: ['CLOSED_WON'] })).toBe(false);
  });
});
describe('rota commercial × rota de anexo', () => {
  beforeEach(() => { world.creates = 0; });
  for (const caso of CASES) {
    it(`${caso.nome}: wonActive=${caso.vigente}; POST de anexo ${caso.aceita ? 'aceita' : 'recusa'}`, async () => {
      world.card = caso.c();
      const { GET } = await import('@/app/api/cards/[id]/commercial/route');
      const body = await (await GET(new Request('http://x'), { params: { id: 'c1' } })).json();
      expect(body.wonActive).toBe(caso.vigente);
      const { POST } = await import('@/app/api/cards/[id]/attachment/[purpose]/route');
      const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a])], 'p.pdf', { type: 'application/pdf' });
      const form = new FormData(); form.set('file', pdf);
      const res = await POST(new Request('http://x', { method: 'POST', body: form }), { params: { id: 'c1', purpose: 'PROPOSTA' } });
      const c = world.card;
      const esperado = canAttachProposal(c.phase.stageType, c.phase.name, caso.vigente);
      expect(res.status === 201).toBe(esperado);
      if (caso.vigente) expect(res.status).toBe(201);
      if (!caso.vigente && c.phase.stageType === 'GANHO') expect(res.status).toBe(400);
    });
  }
});
