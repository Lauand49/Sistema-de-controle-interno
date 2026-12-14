/**
 * Documento do diagnóstico por rodada (D-73, tarefa 6.2, parte reuniões). Depois de REABRIR um Card, anexar, substituir
 * e remover só vale para reunião RD da rodada ATUAL de Card aberto; documentos de rodadas encerradas ficam intactos
 * (409 MEETING_DOCUMENT_LOCKED); Card fechado segue bloqueado. Rotas reais + Prisma simulado, offline.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
import { canChangeMeetingDocument, meetingDocumentCardLock } from '@/lib/commercial/meetings';

type Doc = { fileName: string; mimeType: string; sizeBytes: number; data: Buffer };
const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], activities: [] as any[], meeting: null as any, doc: null as any }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const P = { id: 'c1', meetingId: 'm1' };
const rota = () => import('@/app/api/cards/[id]/meetings/[meetingId]/document/route');
const bytesOf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n%${text}`);
const upload = (bytes: Uint8Array, name = 'diag.pdf') => { const form = new FormData(); form.set('file', new File([bytes], name)); return new Request('http://x', { method: 'POST', body: form }); };
const del = () => new Request('http://x', { method: 'DELETE' });
const ler = async (r: Response) => ({ status: r.status, body: (await r.json()) as any });
const post = async (bytes = bytesOf('novo')) => ler(await (await rota()).POST(upload(bytes), { params: P }));
const remove = async () => ler(await (await rota()).DELETE(del(), { params: P }));

const OLD = new Date('2027-02-20T13:00:00Z');
const CLOSE = new Date('2027-03-01T13:00:00Z');
const REOPEN = new Date('2027-03-02T13:00:00Z');
const NEW = new Date('2027-03-03T13:00:00Z');
const evt = (type: string, occurredAt: Date) => ({ type, occurredAt });
const REABERTO = [evt('CLOSED_WON', CLOSE), evt('REOPENED', REOPEN)];

function card(stageType: string, events: { type: string; occurredAt: Date }[], over: Record<string, unknown> = {}) {
  world.own['card.findUnique'] = () => cardFixture({ commercialEvents: events, ...over }, { stageType, name: stageType });
}
const meeting = (createdAt: Date, over: Record<string, unknown> = {}) => { world.meeting = { ...world.meeting, createdAt, ...over }; };
const ORIGINAL = bytesOf('original');
const intact = () => { expect(world.doc && Array.from(world.doc.data)).toEqual(Array.from(ORIGINAL)); expect(world.writes).toEqual([]); expect(world.activities).toEqual([]); };

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.activities = [];
  world.doc = { fileName: 'original.pdf', mimeType: 'application/pdf', sizeBytes: ORIGINAL.byteLength, data: Buffer.from(ORIGINAL) } satisfies Doc;
  world.meeting = { id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: NEW, heldAt: NEW, notes: null, hiddenAt: null, createdAt: NEW };
  world.own = {
    'cardMeeting.findFirst': ({ where }: any) => (where.hiddenAt === null && world.meeting.hiddenAt ? null : world.meeting),
    'cardDocumentAttachment.findUnique': () => world.doc,
    'cardDocumentAttachment.deleteMany': () => { world.writes.push('document.deleteMany'); world.doc = null; return { count: 1 }; },
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('document.create'); world.doc = { ...data }; return { id: 'd1', ...data }; },
    'cardDocumentAttachment.delete': () => { world.writes.push('document.delete'); world.doc = null; return {}; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.activities.push(data); return {}; },
  };
  card('RD', REABERTO);
});

describe('funções puras (D-73)', () => {
  const open = { stageType: 'RD', events: REABERTO };
  it('rodada atual de Card aberto permite; rodada encerrada, Card fechado e reunião oculta (remover) bloqueiam', () => {
    expect(canChangeMeetingDocument('REPLACE', open, { createdAt: NEW }).ok).toBe(true);
    expect(canChangeMeetingDocument('REMOVE', open, { createdAt: NEW }).ok).toBe(true);
    for (const action of ['REPLACE', 'REMOVE'] as const) {
      expect(canChangeMeetingDocument(action, open, { createdAt: OLD })).toMatchObject({ ok: false, status: 409, code: 'MEETING_DOCUMENT_LOCKED', reason: 'ROUND_ENDED' });
      expect(canChangeMeetingDocument(action, { stageType: 'GANHO', events: [evt('CLOSED_WON', CLOSE)] }, { createdAt: NEW })).toMatchObject({ ok: false, reason: 'CARD_CLOSED' });
      expect(meetingDocumentCardLock(action, { stageType: 'RD', cancelledAt: CLOSE, events: [] }).ok).toBe(false);
    }
    expect(canChangeMeetingDocument('REMOVE', open, { createdAt: NEW, hiddenAt: NEW })).toMatchObject({ ok: false, reason: 'MEETING_HIDDEN' });
  });
  it('Card que nunca fechou: toda reunião é da rodada atual; empate de horário com a reabertura bloqueia', () => {
    expect(canChangeMeetingDocument('REPLACE', { stageType: 'RD', events: [] }, { createdAt: OLD }).ok).toBe(true);
    expect(canChangeMeetingDocument('REPLACE', open, { createdAt: REOPEN }).ok).toBe(false);
  });
});

describe('Card reaberto: reunião RD da rodada atual', () => {
  it('anexa, substitui e remove, com CardActivity em cada ação', async () => {
    world.doc = null;
    expect((await post(bytesOf('um'))).status).toBe(201);
    expect(world.activities[0].description).toMatch(/anexado/);
    expect((await post(bytesOf('dois'))).status).toBe(201);
    expect(world.activities[1].description).toMatch(/substituído/);
    expect((await remove()).status).toBe(200);
    expect(world.activities[2].description).toMatch(/removido/);
    expect(world.doc).toBeNull();
  });
  it('Card que nunca fechou continua funcionando como antes', async () => {
    card('RD', []);
    expect((await post()).status).toBe(201);
  });
});

describe('Card reaberto: reunião de rodada encerrada', () => {
  it('substituir e remover → 409 MEETING_DOCUMENT_LOCKED orientando ocultar; documento intacto, sem CardActivity', async () => {
    meeting(OLD);
    for (const r of [await post(), await remove()]) {
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('MEETING_DOCUMENT_LOCKED');
      expect(r.body.error).toMatch(/ocult/i);
    }
    intact();
  });
  it('mesmo uma reunião criada exatamente no instante da reabertura (empate) fica preservada', async () => {
    meeting(REOPEN);
    expect((await post()).status).toBe(409);
    expect((await remove()).status).toBe(409);
    intact();
  });
  it('GET baixa o documento da rodada encerrada', async () => {
    meeting(OLD);
    const r = await (await rota()).GET(new Request('http://x?download=1'), { params: P });
    expect(r.status).toBe(200);
    expect(Array.from(new Uint8Array(await r.arrayBuffer()))).toEqual(Array.from(ORIGINAL));
  });
});

describe('Card fechado', () => {
  it.each([
    ['ganho vigente', 'GANHO', [evt('CLOSED_WON', CLOSE)], null],
    ['ganho vigente com Etapa aberta (dado incoerente)', 'RD', [evt('CLOSED_WON', CLOSE)], null],
    ['cancelado', 'RD', [evt('CANCELLED', CLOSE)], CLOSE],
  ])('%s recusa substituir e remover (409), documento intacto', async (_n, stage, events, cancelledAt) => {
    card(stage, events, { cancelledAt });
    for (const r of [await post(), await remove()]) {
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('MEETING_DOCUMENT_LOCKED');
    }
    intact();
  });
  it('Card legado em GANHO sem evento: POST segue recusado (422 pela janela) e DELETE é bloqueado (409)', async () => {
    card('GANHO', []);
    expect((await post()).status).toBe(422);
    expect((await remove()).status).toBe(409);
    intact();
  });
});

describe('restrições existentes continuam valendo na rodada atual', () => {
  it('reunião oculta e reunião RP → 422; remover em reunião oculta → 409', async () => {
    meeting(NEW, { hiddenAt: NEW });
    expect((await post()).body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    expect((await remove()).status).toBe(409);
    meeting(NEW, { hiddenAt: null, type: 'RP' });
    expect((await post()).body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    intact();
  });
  it('Etapa fora da janela (RP não criada direto, NAO_CLASSIFICADA) → 422; RP criada direto aceita', async () => {
    card('RP', REABERTO);
    expect((await post()).status).toBe(422);
    card('NAO_CLASSIFICADA', REABERTO);
    expect((await post()).status).toBe(422);
    intact();
    card('RP', REABERTO, { createdDirectlyInRp: true });
    expect((await post()).status).toBe(201);
  });
  it('formato inválido → 415 e acima de 10 MB → 413, documento intacto', async () => {
    expect((await post(new TextEncoder().encode('MZ nao e pdf'))).status).toBe(415);
    const grande = new Uint8Array(10 * 1024 * 1024 + 1); grande.set(bytesOf('x'));
    expect((await post(grande)).status).toBe(413);
    intact();
  });
});

describe('permissões', () => {
  it('membro de outra unidade → 403 e sem sessão → 401, em qualquer rodada', async () => {
    world.session = 'outro';
    expect((await post()).status).toBe(403);
    expect((await remove()).status).toBe(403);
    world.session = null;
    expect((await post()).status).toBe(401);
    expect((await remove()).status).toBe(401);
    intact();
  });
  it('reunião inexistente → 404 (Card aberto)', async () => {
    world.own['cardMeeting.findFirst'] = () => null;
    expect((await post()).status).toBe(404);
    expect((await remove()).status).toBe(404);
  });
});
