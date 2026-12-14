/**
 * Acesso às rotas de reunião (tarefa 7.25): `meetings` (GET/POST), `meetings/[meetingId]` (PATCH/DELETE), `hide` e
 * `document` (GET/POST/DELETE). Leitura: `canViewUnit`; escrita: `canEditUnit` (D-20). Os erros e regras de cada
 * rota estão em `tests/commercial/routes-errors-meetings.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, NEGOCIOS_EDITORS, type PersonaId } from './support/commercial-personas';
import { cardFixture, denialBody } from './support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], created: [] as any[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('./support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('./support/commercial-mocks')).makePrismaMock(world));

const P = { id: 'c1', meetingId: 'm1' };
const req = (method: string, body?: unknown) => new Request('http://x', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const pdf = () => { const form = new FormData(); form.set('file', new File([new TextEncoder().encode('%PDF-1.7\n%x')], 'diag.pdf', { type: 'application/pdf' })); return new Request('http://x', { method: 'POST', body: form }); };
const entrar = (id: string | null) => { world.session = id; };

const MEETING = { id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: new Date('2027-03-01T13:00:00Z'), heldAt: new Date('2027-03-02T13:00:00Z'), notes: null, createdByName: 'Ana', hiddenAt: null, createdAt: new Date(), document: null };
const AGENDAR = { type: 'RD', scheduled: { date: '2027-03-10', time: '10:00' } };

const rotas = {
  'GET meetings': { ok: 200, leitura: true, chamar: async () => (await import('@/app/api/cards/[id]/meetings/route')).GET(req('GET'), { params: P }) },
  'POST meetings': { ok: 201, leitura: false, chamar: async (body: unknown = AGENDAR) => (await import('@/app/api/cards/[id]/meetings/route')).POST(req('POST', body), { params: P }) },
  'PATCH meeting': { ok: 200, leitura: false, chamar: async (body: unknown = { notes: 'anotação' }) => (await import('@/app/api/cards/[id]/meetings/[meetingId]/route')).PATCH(req('PATCH', body), { params: P }) },
  'DELETE meeting': { ok: 200, leitura: false, chamar: async () => (await import('@/app/api/cards/[id]/meetings/[meetingId]/route')).DELETE(req('DELETE'), { params: P }) },
  // sem fechamento, ocultar responde 422: a autorização passou e a regra de negócio recusou
  'POST hide': { ok: 422, leitura: false, chamar: async (body: unknown = { justification: 'Erro de cadastro.' }) => (await import('@/app/api/cards/[id]/meetings/[meetingId]/hide/route')).POST(req('POST', body), { params: P }) },
  'GET document': { ok: 200, leitura: true, chamar: async () => (await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route')).GET(req('GET'), { params: P }) },
  'POST document': { ok: 201, leitura: false, chamar: async () => (await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route')).POST(pdf(), { params: P }) },
  'DELETE document': { ok: 200, leitura: false, chamar: async () => (await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route')).DELETE(req('DELETE'), { params: P }) },
};

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.writes = [];
  world.created = [];
  const document = { fileName: 'diag.pdf', mimeType: 'application/pdf', sizeBytes: 12, data: Buffer.from('%PDF-1.7 SEGREDO'), createdAt: new Date() };
  world.own = {
    'card.findUnique': () => cardFixture({}, { stageType: 'RD', name: 'Diagnóstico' }),
    'cardMeeting.findMany': () => [{ ...MEETING, document: { fileName: 'diag.pdf', mimeType: 'application/pdf', sizeBytes: 12, createdAt: new Date() } }],
    'cardMeeting.findFirst': () => MEETING,
    'cardMeeting.create': ({ data }: any) => { world.writes.push('meeting.create'); world.created.push(data); return { id: 'm2', ...data, createdAt: new Date() }; },
    'cardMeeting.update': ({ data }: any) => { world.writes.push('meeting.update'); return { ...MEETING, ...data }; },
    'cardMeeting.delete': () => { world.writes.push('meeting.delete'); return MEETING; },
    'cardDocumentAttachment.findUnique': () => document,
    'cardDocumentAttachment.deleteMany': () => { world.writes.push('document.deleteMany'); return { count: 1 }; },
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('document.create'); return { id: 'd1', ...data }; },
    'cardDocumentAttachment.delete': () => { world.writes.push('document.delete'); return document; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.created.push(data); return {}; },
    'commercialEvent.create': () => { world.writes.push('event.create'); return {}; },
  };
});

describe.each(Object.entries(rotas))('%s', (_nome, rota) => {
  it('sem sessão → 401; pendente e inativo → 403', async () => {
    expect((await rota.chamar()).status).toBe(401);
    for (const id of ['pend', 'inat'] as PersonaId[]) { entrar(id); expect((await rota.chamar()).status).toBe(403); }
    expect(world.writes).toEqual([]);
  });

  it.each(NEGOCIOS_EDITORS)('%s (Presidente, Vice, gerente e assessor de Negócios) é autorizado', async (id) => {
    entrar(id);
    expect((await rota.chamar()).status).toBe(rota.ok);
  });

  it.each(['outro', 'sem', 'dir'] as PersonaId[])('%s (outra unidade, sem vínculo, Diretoria sem vínculo) → 403 sem conteúdo nem escrita', async (id) => {
    entrar(id);
    const r = await rota.chamar();
    expect(r.status).toBe(403);
    const { text, json } = await denialBody(r);
    expect(Object.keys(json)).toEqual(['error']);
    expect(text).not.toContain('SEGREDO');
    expect(world.writes).toEqual([]);
  });

  it('hierarquia indisponível → 503 para todos, inclusive Presidência e Vice', async () => {
    world.orgDown = true;
    for (const id of ['pres', 'vice', 'ass', 'outro'] as PersonaId[]) { entrar(id); expect((await rota.chamar()).status).toBe(503); }
    expect(world.writes).toEqual([]);
  });
});

describe('autor sempre da sessão', () => {
  it('POST meetings grava createdById/createdByName da sessão e recusa id forjado no corpo', async () => {
    entrar('ass');
    for (const campo of ['createdById', 'createdByName', 'actorId', 'userId']) {
      expect((await rotas['POST meetings'].chamar({ ...AGENDAR, [campo]: 'pres' })).status).toBe(400);
    }
    expect(world.writes).toEqual([]);
    expect((await rotas['POST meetings'].chamar()).status).toBe(201);
    const criada = world.created.find((d) => d.createdById);
    expect(criada).toMatchObject({ createdById: 'ass', createdByName: 'Pessoa ass', cardId: 'c1' });
  });

  it('o vínculo do Card vem só da URL: reunião de outro Card não é encontrada (404)', async () => {
    world.own['cardMeeting.findFirst'] = ({ where }: any) => (where.cardId === 'c1' ? null : MEETING);
    entrar('ass');
    expect((await rotas['PATCH meeting'].chamar()).status).toBe(404);
    expect((await rotas['DELETE meeting'].chamar()).status).toBe(404);
  });

  it('atividades registradas pela escrita pertencem ao autor da sessão', async () => {
    entrar('ger');
    await rotas['PATCH meeting'].chamar({ notes: 'nova anotação' });
    const atividade = world.created.find((d) => d.userId);
    expect(atividade.userId).toBe('ger');
  });
});
