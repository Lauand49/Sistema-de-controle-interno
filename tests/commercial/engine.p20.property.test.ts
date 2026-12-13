// Feature: fluxo-comercial-funil-dashboard, Property 20: Limite de 20 versões do PDF da proposta
/**
 * **Validates: Requirements 6.7, 6.10, 6.12**
 *
 * Decisão pura (`nextAttachmentVersion`/`currentProposalVersion`) e rota real `POST attachment/[purpose]`: com ou sem anexo
 * legado no Card, nunca passam de 20 versões novas; a 21ª tentativa é recusada com `PROPOSAL_VERSION_LIMIT`; as 20
 * anteriores continuam legíveis, com o mesmo conteúdo e versões consecutivas a partir de 1. O legado não conta, não recebe
 * número e nunca é consultado pelo fluxo novo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
import { currentProposalVersion, nextAttachmentVersion, type ProposalAttachmentRow } from '@/lib/commercial/engine';
import { attachmentHandlers, formWith, newStore, pdfBytes, type AttachmentStore } from './support/attachment-routes';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const PROPOSTA = { id: 'c1', purpose: 'PROPOSTA' };
let store: AttachmentStore;

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  store = newStore();
  world.own = { ...attachmentHandlers(store), 'card.findUnique': () => cardFixture() };
});

describe('Property 20: Limite de 20 versões do PDF da proposta', () => {
  it('decisão pura: com qualquer número de tentativas e anexos legados, as versões novas nunca passam de 20 e são consecutivas', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 5 }), (attempts, legacyCount) => {
        const rows: ProposalAttachmentRow[] = [
          ...Array.from({ length: legacyCount }, (_, index) => (index % 2 ? { legacy: true } : { version: null })),
        ];
        let accepted = 0;
        for (let attempt = 0; attempt < attempts; attempt++) {
          const next = nextAttachmentVersion(rows);
          if (accepted < 20) {
            expect(next).toEqual({ ok: true, version: accepted + 1 }); // legado não conta nem recebe número
            rows.push({ version: next.ok ? next.version : 0 });
            accepted++;
          } else {
            expect(next).toMatchObject({ ok: false, code: 'PROPOSAL_VERSION_LIMIT' });
          }
        }
        const versions = rows.filter((row) => !row.legacy && row.version != null).map((row) => row.version);
        expect(versions.length).toBeLessThanOrEqual(20);
        expect(versions).toEqual(Array.from({ length: versions.length }, (_, index) => index + 1));
        expect(currentProposalVersion(rows)?.version ?? null).toBe(versions.length ? versions.length : null);
      }),
      { numRuns: 100 },
    );
  });

  it('rota real: a 21ª tentativa é recusada, nada é gravado nela e as 20 versões continuam legíveis', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 24 }), fc.array(fc.array(fc.integer({ min: 0, max: 255 }), { maxLength: 8 }), { minLength: 24, maxLength: 24 }), async (attempts, seeds) => {
        store.rows = [];
        store.forbidden = [];
        store.legacyReads = [];
        const route = await import('@/app/api/cards/[id]/attachment/[purpose]/route');
        const sent: Uint8Array[] = [];
        for (let index = 0; index < attempts; index++) {
          const bytes = pdfBytes([index, ...seeds[index]]);
          const response = await route.POST(formWith(bytes), { params: PROPOSTA });
          if (index < 20) {
            expect(response.status).toBe(201);
            sent.push(bytes);
          } else {
            expect(response.status).toBe(422);
            expect((await response.json()).code).toBe('PROPOSAL_VERSION_LIMIT');
          }
        }
        expect(store.rows).toHaveLength(Math.min(attempts, 20));
        expect(store.rows.map((row) => row.version)).toEqual(sent.map((_, index) => index + 1));
        for (const [index, bytes] of sent.entries()) {
          const read = await route.GET(new Request(`http://x/api/cards/c1/attachment/PROPOSTA?version=${index + 1}`), { params: PROPOSTA });
          expect(Array.from(new Uint8Array(await read.arrayBuffer()))).toEqual(Array.from(bytes));
        }
        expect(store.legacyReads).toEqual([]); // o anexo legado (CardAttachment) nunca é lido nem contado
        expect(store.forbidden).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
