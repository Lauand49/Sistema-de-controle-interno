// Feature: fluxo-comercial-funil-dashboard, Property 8: Nenhuma exclusão de PDF com ganho vigente
/**
 * **Validates: Requirements 6.9**
 *
 * Para todo Card em Ganho_Vigente (obtido por sequências aleatórias de Fechamento, Cancelamento, Reabertura e Ajuste), a
 * decisão pura e a rota `DELETE attachment/[purpose]` recusam a exclusão do PDF da proposta (409 `PROPOSAL_LOCKED`,
 * orientando anexar a correção como nova versão) e não removem nenhuma linha. A rota recusa também fora do ganho (design:
 * "não existe mais exclusão de PDF de proposta"); a decisão pura acompanha a rota.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
import { canDeleteProposalVersion } from '@/lib/commercial/engine';
import { isGainCurrent } from '@/lib/commercial/gain';
import { arbActions, closedSim, newSim, run, type Sim } from './support/arb-commercial';
import { attachmentHandlers, newStore, pdfBytes, type AttachmentStore } from './support/attachment-routes';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

let store: AttachmentStore;
const cardOf = (sim: Sim) => cardFixture(
  { cancelledAt: sim.snapshot.cancelledAt, commercialEvents: sim.snapshot.events.map((item) => ({ ...item, id: 'e', valueAfter: null })) },
  { stageType: sim.snapshot.stageType, name: sim.snapshot.stageType },
);
const gain = (sim: Sim) => ({ stageType: sim.snapshot.stageType, cancelledAt: sim.snapshot.cancelledAt, eventTypes: sim.snapshot.events.map((item) => item.type) });
const excluir = async () => {
  const route = await import('@/app/api/cards/[id]/attachment/[purpose]/route');
  const response = await route.DELETE(new Request('http://x', { method: 'DELETE' }), { params: { id: 'c1', purpose: 'PROPOSTA' } });
  return { status: response.status, body: (await response.json()) as any };
};

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  store = newStore();
  world.own = attachmentHandlers(store);
  store.rows.push(
    { id: 'v1', cardId: 'c1', purpose: 'PROPOSTA', meetingId: null, version: 1, fileName: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 9, data: Buffer.from(pdfBytes([1])), createdAt: new Date() },
    { id: 'v2', cardId: 'c1', purpose: 'PROPOSTA', meetingId: null, version: 2, fileName: 'p2.pdf', mimeType: 'application/pdf', sizeBytes: 9, data: Buffer.from(pdfBytes([2])), createdAt: new Date() },
  );
});

describe('Property 8: Nenhuma exclusão de PDF com ganho vigente', () => {
  it('a decisão pura nunca autoriza a exclusão e, com ganho vigente, orienta anexar nova versão', () => {
    fc.assert(
      fc.property(arbActions, (actions) => {
        const { final } = run(closedSim(), actions);
        const decision = canDeleteProposalVersion(gain(final));
        expect(decision).toMatchObject({ allowed: false, code: 'PROPOSAL_LOCKED' });
        if (isGainCurrent(gain(final))) expect(decision.message).toMatch(/nova versão/);
      }),
      { numRuns: 100 },
    );
  });

  it('a rota DELETE responde 409 PROPOSAL_LOCKED e não remove linha alguma, com ganho vigente ou não', async () => {
    let vigentes = 0;
    await fc.assert(
      fc.asyncProperty(arbActions, async (actions) => {
        const { final } = run(closedSim(), actions);
        if (isGainCurrent(gain(final))) vigentes++;
        world.own['card.findUnique'] = () => cardOf(final);
        const r = await excluir();
        expect(r.status).toBe(409);
        expect(r.body.code).toBe('PROPOSAL_LOCKED');
        expect(store.forbidden).toEqual([]);
        expect(store.rows.map((row) => row.version)).toEqual([1, 2]);
      }),
      { numRuns: 100 },
    );
    expect(vigentes).toBeGreaterThan(10); // o gerador realmente produz Cards em Ganho_Vigente
  });

  it('Card sem fechamento (RP aberta) também não exclui', async () => {
    world.own['card.findUnique'] = () => cardOf(newSim('rp'));
    expect((await excluir()).status).toBe(409);
    expect(store.rows).toHaveLength(2);
  });
});
