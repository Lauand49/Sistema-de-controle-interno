/**
 * Ocultar reunião, pelo lado do repositório/rota com o Prisma simulado e ESTADO (tarefa 2.16, parte offline; R4.15 a
 * R4.17, D-58): exatamente UM `CommercialEvent` `MEETING_HIDDEN`, a reunião mantém todos os campos originais (só ganha as
 * marcas de ocultação), nenhuma escrita em `CardDocumentAttachment`, repetição idempotente e pedidos simultâneos geram um
 * único evento. O que só o Postgres prova (contagem real de linhas e bytes do documento no banco) é a tarefa 10.8.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, meeting: null as any, original: null as any, events: [] as any[], activities: [] as any[], documentWrites: [] as string[], otherWrites: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));
const T0 = new Date('2027-03-01T13:00:00Z');
const P = { id: 'c1', meetingId: 'm1' };
const ocultar = async (justification = 'Reunião cadastrada por engano.') => {
  const { POST } = await import('@/app/api/cards/[id]/meetings/[meetingId]/hide/route');
  const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ justification }) }), { params: P });
  return { status: r.status, body: (await r.json()) as any };
};
beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.events = [];
  world.activities = [];
  world.documentWrites = [];
  world.otherWrites = [];
  world.meeting = { id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: T0, heldAt: T0, notes: 'Notas originais', createdById: 'u9', createdByName: 'Autora', createdAt: T0, hiddenAt: null, hiddenById: null, hiddenByName: null, hiddenReason: null };
  world.original = { ...world.meeting };
  const proibido = (name: string) => () => { world.documentWrites.push(name); return { count: 0 }; };
  world.own = {
    'card.findUnique': () => cardFixture({ commercialEvents: [{ id: 'e1', type: 'CLOSED_WON', occurredAt: T0 }] }, { stageType: 'GANHO', name: 'Ganho' }),
    'cardMeeting.findFirst': () => ({ ...world.meeting }),
    // `updateMany` condicional como no banco: a marca só entra se `hiddenAt` ainda é nulo.
    'cardMeeting.updateMany': ({ where, data }: any) => {
      if (where.hiddenAt === null && world.meeting.hiddenAt) return { count: 0 };
      world.meeting = { ...world.meeting, ...data };
      return { count: 1 };
    },
    'cardMeeting.update': () => { world.otherWrites.push('cardMeeting.update'); return {}; },
    'cardMeeting.delete': () => { world.otherWrites.push('cardMeeting.delete'); return {}; },
    'cardMeeting.deleteMany': () => { world.otherWrites.push('cardMeeting.deleteMany'); return { count: 0 }; },
    'cardDocumentAttachment.findUnique': () => ({ id: 'd1' }),
    'cardDocumentAttachment.create': proibido('create'),
    'cardDocumentAttachment.update': proibido('update'),
    'cardDocumentAttachment.updateMany': proibido('updateMany'),
    'cardDocumentAttachment.upsert': proibido('upsert'),
    'cardDocumentAttachment.delete': proibido('delete'),
    'cardDocumentAttachment.deleteMany': proibido('deleteMany'),
    'commercialEvent.create': ({ data }: any) => { world.events.push(data); return {}; },
    'commercialEvent.update': () => { world.otherWrites.push('commercialEvent.update'); return {}; },
    'commercialEvent.delete': () => { world.otherWrites.push('commercialEvent.delete'); return {}; },
    'cardActivity.create': ({ data }: any) => { world.activities.push(data); return {}; },
  };
});
describe('ocultar reunião: o que o repositório grava (2.16, offline)', () => {
  it('um único MEETING_HIDDEN com o retrato da reunião; os campos originais ficam e só as marcas de ocultação entram', async () => {
    const r = await ocultar();
    expect(r.status).toBe(200);
    expect(world.events).toHaveLength(1);
    expect(world.events[0]).toMatchObject({ cardId: 'c1', type: 'MEETING_HIDDEN', actorId: 'ass', justification: 'Reunião cadastrada por engano.' });
    expect(world.events[0].metadata).toEqual({ meetingId: 'm1', type: 'RD', scheduledAt: T0.toISOString(), heldAt: T0.toISOString(), hadDocument: true });
    const { hiddenAt, hiddenById, hiddenByName, hiddenReason, ...resto } = world.meeting;
    const { hiddenAt: _a, hiddenById: _b, hiddenByName: _c, hiddenReason: _d, ...restoOriginal } = world.original;
    expect(resto).toEqual(restoOriginal);
    expect(hiddenAt).toBeInstanceOf(Date);
    expect(hiddenById).toBe('ass');
    expect(hiddenByName).toBe('Pessoa ass');
    expect(hiddenReason).toBe('Reunião cadastrada por engano.');
  });
  it('grava um CardActivity na mesma transação, com a autora da sessão e sem justificativa nem conteúdo do documento', async () => {
    await ocultar();
    expect(world.activities).toHaveLength(1);
    expect(world.activities[0]).toMatchObject({ cardId: 'c1', userId: 'ass', type: 'COMMENT' });
    expect(JSON.parse(world.activities[0].metadata)).toEqual({ meetingId: 'm1', type: 'RD', hidden: true, hadDocument: true });
    expect(world.activities[0].description).not.toMatch(/engano/);
  });
  it('nunca apaga nem altera o documento (nenhuma escrita em cardDocumentAttachment), a reunião ou eventos existentes', async () => {
    await ocultar();
    expect(world.documentWrites).toEqual([]);
    expect(world.otherWrites).toEqual([]);
  });
  it('repetir a ocultação é idempotente: 200 e nenhum evento novo', async () => {
    expect((await ocultar()).status).toBe(200);
    const aposPrimeira = { ...world.meeting };
    expect((await ocultar('Outra justificativa.')).status).toBe(200);
    expect(world.events).toHaveLength(1);
    expect(world.meeting).toEqual(aposPrimeira);
    expect(world.meeting.hiddenReason).toBe('Reunião cadastrada por engano.');
    expect(world.activities).toHaveLength(1);
  });
  it('pedidos simultâneos (marca condicional com estado): exatamente um evento', async () => {
    const respostas = await Promise.all([ocultar('A'), ocultar('B'), ocultar('C')]);
    expect(respostas.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(world.events).toHaveLength(1);
    expect(world.activities).toHaveLength(1);
    expect(world.documentWrites).toEqual([]);
    expect(['A', 'B', 'C']).toContain(world.meeting.hiddenReason);
    expect(world.events[0].justification).toBe(world.meeting.hiddenReason);
  });
});
