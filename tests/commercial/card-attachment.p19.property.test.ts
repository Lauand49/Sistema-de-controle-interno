// Feature: fluxo-comercial-funil-dashboard, Property 19: Formato do diagnóstico é decidido pela assinatura do conteúdo
/**
 * **Validates: Requirements 6.2**
 *
 * Bytes, nomes e `Content-Type` aleatórios, incluindo assinaturas válidas com extensão trocada e extensão `.pdf` com conteúdo
 * inválido: o Documento_do_Diagnostico de uma reunião RD é aceito se e somente se os primeiros bytes coincidem com a
 * assinatura de PDF, JPEG, PNG ou WebP e o tamanho é no máximo 10 MB; o `mimeType` gravado depende só da assinatura; a
 * finalidade PROPOSTA aceita somente PDF. Prova na decisão pura e na rota real `meetings/[meetingId]/document`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
import { MAX_ATTACHMENT_BYTES, attachmentSizeAllowed, attachmentTypeAllowed, detectAttachmentType } from '@/lib/card-attachment';
import { attachmentHandlers, formWith, newStore, type AttachmentStore } from './support/attachment-routes';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

type Mime = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
/** Oráculo independente do código: compara o prefixo em hexadecimal. */
function expectedMime(bytes: Uint8Array): Mime | null {
  const hex = Array.from(bytes.subarray(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (hex.startsWith('255044462d')) return 'application/pdf';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('89504e470d0a1a0a')) return 'image/png';
  if (hex.length >= 24 && hex.startsWith('52494646') && hex.slice(16, 24) === '57454250') return 'image/webp';
  return null;
}

const tail = fc.uint8Array({ maxLength: 24 });
const signed = (head: number[], size = 0) => tail.map((rest) => new Uint8Array([...head, ...new Array(size).fill(0), ...rest]));
const arbBytes: fc.Arbitrary<Uint8Array> = fc.oneof(
  fc.uint8Array({ maxLength: 40 }),
  signed([0x25, 0x50, 0x44, 0x46, 0x2d]),
  signed([0xff, 0xd8, 0xff]),
  signed([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  fc.tuple(fc.uint8Array({ minLength: 4, maxLength: 4 }), tail).map(([size, rest]) => new Uint8Array([0x52, 0x49, 0x46, 0x46, ...size, 0x57, 0x45, 0x42, 0x50, ...rest])),
  // Quase assinaturas: um byte trocado em cada formato (e prefixos truncados).
  fc.tuple(fc.constantFrom([0x25, 0x50, 0x44, 0x46, 0x2d], [0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), fc.nat(), fc.integer({ min: 1, max: 255 }), tail)
    .map(([head, index, delta, rest]) => { const mutated = [...head]; const at = index % mutated.length; mutated[at] = (mutated[at] + delta) % 256; return new Uint8Array([...mutated, ...rest]); }),
  fc.constantFrom('%PDF', 'GIF89a', 'MZ', '<html>', '{"a":1}', '').map((text) => new TextEncoder().encode(text)),
);
const arbName = fc.oneof(fc.constantFrom('x.pdf', 'x.PDF', 'foto.png', 'foto.jpg', 'a.webp', 'sem-extensao', 'virus.exe', '.pdf'), fc.string({ maxLength: 12 }).map((text) => `${text}.pdf`));
const arbType = fc.constantFrom('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain', 'application/octet-stream', '');

describe('Property 19: Formato do diagnóstico é decidido pela assinatura do conteúdo', () => {
  it('decisão pura: aceito se e somente se a assinatura é PDF, JPEG, PNG ou WebP; PROPOSTA só PDF; o mimeType vem da assinatura', () => {
    fc.assert(
      fc.property(arbBytes, (bytes) => {
        const mime = expectedMime(bytes);
        expect(detectAttachmentType(bytes)?.mimeType ?? null).toBe(mime);
        expect(attachmentTypeAllowed('DIAGNOSTICO', bytes)).toBe(mime !== null);
        expect(attachmentTypeAllowed('PROPOSTA', bytes)).toBe(mime === 'application/pdf');
      }),
      { numRuns: 100 },
    );
  });

  it('decisão pura de tamanho: de 1 byte a 10 MB, nem vazio nem acima', () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer({ min: 0, max: 3 * MAX_ATTACHMENT_BYTES }), fc.constantFrom(0, 1, MAX_ATTACHMENT_BYTES - 1, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_BYTES + 1)), (byteLength) => {
        expect(attachmentSizeAllowed({ byteLength } as Uint8Array)).toBe(byteLength >= 1 && byteLength <= MAX_ATTACHMENT_BYTES);
      }),
      { numRuns: 100 },
    );
  });

  describe('rota real do documento do diagnóstico', () => {
    let store: AttachmentStore;
    const T0 = new Date('2027-03-01T13:00:00Z');
    beforeEach(() => {
      world.fake = createCommercialOrg();
      world.session = 'ass';
      world.orgDown = false;
      store = newStore();
      world.own = {
        ...attachmentHandlers(store),
        'card.findUnique': () => cardFixture({}, { stageType: 'RD', name: 'Diagnóstico' }),
        'cardMeeting.findFirst': () => ({ id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: T0, heldAt: T0, hiddenAt: null }),
      };
    });

    it('aceita ou recusa só pela assinatura, ignorando nome e Content-Type, e grava o mimeType da assinatura', async () => {
      let aceitos = 0;
      await fc.assert(
        fc.asyncProperty(arbBytes, arbName, arbType, async (bytes, name, type) => {
          store.rows = [];
          const route = await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route');
          const response = await route.POST(formWith(bytes, name, type), { params: { id: 'c1', meetingId: 'm1' } });
          const mime = expectedMime(bytes);
          const emptyFile = bytes.length === 0;
          if (mime !== null) {
            expect(response.status).toBe(201);
            expect(store.rows).toHaveLength(1);
            expect(store.rows[0].mimeType).toBe(mime);
            expect(store.rows[0].purpose).toBe('DIAGNOSTICO');
            aceitos++;
          } else {
            expect(response.status).toBe(emptyFile ? 413 : 415);
            expect(store.rows).toEqual([]);
          }
        }),
        { numRuns: 100 },
      );
      expect(aceitos).toBeGreaterThan(20);
    });

    it('acima de 10 MB é recusado mesmo com assinatura válida (413) e 10 MB exatos são aceitos', async () => {
      const route = await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route');
      const big = (size: number) => { const out = new Uint8Array(size); out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return out; };
      expect((await route.POST(formWith(big(MAX_ATTACHMENT_BYTES + 1), 'a.png', 'image/png'), { params: { id: 'c1', meetingId: 'm1' } })).status).toBe(413);
      expect((await route.POST(formWith(big(MAX_ATTACHMENT_BYTES), 'a.png', 'image/png'), { params: { id: 'c1', meetingId: 'm1' } })).status).toBe(201);
    });
  });
});
