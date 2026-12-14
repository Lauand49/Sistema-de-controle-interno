// Feature: fluxo-comercial-funil-dashboard, Property 16: Anexar versões do PDF nunca mexe em valores
/**
 * **Validates: Requirements 6.7, 10.15**
 *
 * Com as rotas reais (`attachment/[purpose]` e `meetings/[meetingId]/document`) e o Prisma simulado: qualquer sequência de
 * anexos de PROPOSTA e de DIAGNOSTICO, com o Card em RP criada direto ou em Ganho_Vigente, nunca grava no Card nem em
 * `CommercialEvent` (valores e eventos de `VALUE_ADJUSTED`/`CLOSED_WON` permanecem idênticos), e cada versão anterior continua
 * legível com o mesmo conteúdo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
import { attachmentHandlers, formWith, newStore, pdfBytes, type AttachmentStore } from './support/attachment-routes';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const T0 = new Date('2027-03-01T13:00:00Z');
const PROPOSTA = { id: 'c1', purpose: 'PROPOSTA' };
const DOC = { id: 'c1', meetingId: 'm1' };
let store: AttachmentStore;
const frozenCard: Record<string, unknown> = {};

type Scenario = 'RP_DIRETA' | 'GANHO_VIGENTE';
function setCard(scenario: Scenario) {
  const over = {
    createdDirectlyInRp: true, originalProposalValue: '1000.00', finalNegotiatedValue: '900.00',
    commercialEvents: scenario === 'GANHO_VIGENTE'
      ? [{ type: 'RP_CONCLUDED', occurredAt: T0 }, { type: 'CLOSED_WON', occurredAt: T0 }, { type: 'VALUE_ADJUSTED', occurredAt: T0 }]
      : [],
  };
  const phase = scenario === 'GANHO_VIGENTE' ? { stageType: 'GANHO', name: 'Ganho' } : { stageType: 'RP', name: 'Proposta' };
  const card = cardFixture(over, phase);
  Object.assign(frozenCard, JSON.parse(JSON.stringify(card)));
  world.own['card.findUnique'] = () => card;
}

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  store = newStore();
  world.own = {
    ...attachmentHandlers(store),
    'cardMeeting.findFirst': () => ({ id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: T0, heldAt: T0, hiddenAt: null }),
  };
});

const arbSeed = fc.array(fc.integer({ min: 0, max: 255 }), { maxLength: 16 });
const arbAttach = fc.record({ purpose: fc.constantFrom('PROPOSTA' as const, 'DIAGNOSTICO' as const), seed: arbSeed });

async function attach(purpose: 'PROPOSTA' | 'DIAGNOSTICO', seed: number[]) {
  const bytes = pdfBytes(seed);
  if (purpose === 'PROPOSTA') {
    const r = await (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).POST(formWith(bytes, 'proposta.pdf'), { params: PROPOSTA });
    return { status: r.status, bytes };
  }
  const r = await (await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route')).POST(formWith(bytes, 'diagnostico.pdf'), { params: DOC });
  return { status: r.status, bytes };
}
async function readVersion(version: number) {
  const r = await (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).GET(new Request(`http://x/api/cards/c1/attachment/PROPOSTA?version=${version}`), { params: PROPOSTA });
  return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
}

describe('Property 16: Anexar versões do PDF nunca mexe em valores', () => {
  it.each(['RP_DIRETA', 'GANHO_VIGENTE'] as const)('Card em %s: nenhuma escrita em Card ou CommercialEvent e versões anteriores legíveis com o mesmo conteúdo', async (scenario) => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbAttach, { minLength: 1, maxLength: 8 }), async (attachments) => {
        store.rows = [];
        store.forbidden = [];
        setCard(scenario);
        const accepted: { version: number; bytes: Uint8Array }[] = [];
        for (const { purpose, seed } of attachments) {
          const r = await attach(purpose, seed);
          if (purpose === 'PROPOSTA') {
            expect(r.status).toBe(201);
            accepted.push({ version: accepted.length + 1, bytes: r.bytes });
          } else if (scenario === 'GANHO_VIGENTE') {
            expect(r.status).toBe(409); // depois do Fechamento o documento fica bloqueado (MEETING_DOCUMENT_LOCKED)
          } else {
            expect(r.status).toBe(201);
          }
          // Depois de cada anexo, todas as versões anteriores continuam idênticas.
          for (const version of accepted) {
            const read = await readVersion(version.version);
            expect(read.status).toBe(200);
            expect(Array.from(read.bytes)).toEqual(Array.from(version.bytes));
          }
        }
        // Valores e eventos do Card intocados: nenhuma escrita neles.
        expect(store.forbidden).toEqual([]);
        expect(JSON.parse(JSON.stringify(world.own['card.findUnique']({}) as object))).toEqual(frozenCard);
        // Versões novas da proposta consecutivas a partir de 1; o documento do diagnóstico não entra nessa numeração.
        expect(store.rows.filter((row) => row.purpose === 'PROPOSTA').map((row) => row.version)).toEqual(accepted.map((item) => item.version));
        expect(store.legacyReads).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
