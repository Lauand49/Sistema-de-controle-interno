/**
 * Rodadas de negociação nas rotas de reunião (D-71, tarefa 7.24): depois de REABRIR um Card, criar e editar
 * reuniões da nova negociação é permitido; reuniões de fechamentos anteriores ficam preservadas (409, só ocultar);
 * Card fechado (ganho vigente ou cancelado) segue bloqueado. O documento da reunião não muda nesta decisão.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], data: [] as any[], meeting: null as any, list: [] as any[], document: null as any }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const P = { id: 'c1', meetingId: 'm1' };
const req = (method: string, body?: unknown) => new Request('http://x', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const rotaMeetings = () => import('@/app/api/cards/[id]/meetings/route');
const rotaMeeting = () => import('@/app/api/cards/[id]/meetings/[meetingId]/route');
const rotaHide = () => import('@/app/api/cards/[id]/meetings/[meetingId]/hide/route');
const rotaDoc = () => import('@/app/api/cards/[id]/meetings/[meetingId]/document/route');
const lerCorpo = async (r: Response) => ({ status: r.status, body: (await r.json()) as any });

const OLD = new Date('2027-02-20T13:00:00Z'); // reunião da 1ª negociação
const CLOSE = new Date('2027-03-01T13:00:00Z');
const REOPEN = new Date('2027-03-02T13:00:00Z');
const NEW = new Date('2027-03-03T13:00:00Z'); // reunião depois de reabrir
const CLOSE2 = new Date('2027-03-04T13:00:00Z');
const REOPEN2 = new Date('2027-03-05T13:00:00Z');
const NEW2 = new Date('2027-03-06T13:00:00Z');
const evt = (type: string, occurredAt: Date) => ({ type, occurredAt });
const REABERTO = [evt('CLOSED_WON', CLOSE), evt('REOPENED', REOPEN)];

function card(stageType: string, events: { type: string; occurredAt: Date }[], over: Record<string, unknown> = {}) {
  world.own['card.findUnique'] = () => cardFixture({ commercialEvents: events, ...over }, { stageType, name: stageType });
}
const meetingCreatedAt = (createdAt: Date, over: Record<string, unknown> = {}) => { world.meeting = { ...world.meeting, createdAt, ...over }; };
const PATCH_NOTES = { notes: 'nova anotação' };
const PATCH_HELD = { type: 'RD', held: { date: '2027-03-10', time: '10:00' } };
const AGENDAR = { type: 'RD', scheduled: { date: '2027-03-10', time: '10:00' } };
const patch = async (body: unknown = PATCH_NOTES) => lerCorpo(await (await rotaMeeting()).PATCH(req('PATCH', body), { params: P }));
const del = async () => lerCorpo(await (await rotaMeeting()).DELETE(req('DELETE'), { params: P }));
const post = async (body: unknown = AGENDAR) => lerCorpo(await (await rotaMeetings()).POST(req('POST', body), { params: P }));

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.data = [];
  world.list = [];
  world.document = { fileName: 'antigo.pdf' };
  world.meeting = { id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: OLD, heldAt: null, notes: null, hiddenAt: null, createdAt: OLD };
  world.own = {
    'cardMeeting.findFirst': ({ where }: any) => (where.hiddenAt === null && world.meeting.hiddenAt ? null : world.meeting),
    'cardMeeting.findMany': () => world.list,
    'cardMeeting.create': ({ data }: any) => { world.writes.push('meeting.create'); return { id: 'm2', createdAt: NEW, ...data }; },
    'cardMeeting.update': ({ data }: any) => { world.writes.push('meeting.update'); return { ...world.meeting, ...data }; },
    'cardMeeting.updateMany': () => { world.writes.push('meeting.update'); return { count: 1 }; },
    'cardMeeting.delete': () => { world.writes.push('meeting.delete'); return world.meeting; },
    'cardDocumentAttachment.findUnique': () => world.document,
    'cardDocumentAttachment.deleteMany': () => { world.writes.push('document.deleteMany'); return { count: 1 }; },
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('document.create'); return { id: 'd1', ...data }; },
    'cardDocumentAttachment.delete': () => { world.writes.push('document.delete'); return {}; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.data.push({ activity: data }); return {}; },
    'commercialEvent.create': ({ data }: any) => { world.writes.push('event.create'); world.data.push({ event: data }); return {}; },
  };
  card('RD', REABERTO);
});

describe('reunião de uma negociação encerrada (anterior ao fechamento), Card reaberto', () => {
  it('PATCH de anotações → 409 MEETING_CLOSED_ROUND orientando ocultar; nada é gravado', async () => {
    const r = await patch();
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('MEETING_CLOSED_ROUND');
    expect(r.body.error).toMatch(/ocult.*justificativa/i);
    expect(world.writes).toEqual([]);
  });

  it('PATCH completo (marcar realizada) → 409 MEETING_CLOSED_ROUND; nada é gravado', async () => {
    const r = await patch(PATCH_HELD);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('MEETING_CLOSED_ROUND');
    expect(world.writes).toEqual([]);
  });

  it('DELETE → 409 MEETING_USE_HIDE; a reunião e o histórico ficam', async () => {
    const r = await del();
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('MEETING_USE_HIDE');
    expect(r.body.error).toMatch(/ocult/i);
    expect(world.writes).toEqual([]);
  });

  it('ocultar com justificativa continua permitido (o Card já teve Fechamento) e preserva o registro', async () => {
    const r = await lerCorpo(await (await rotaHide()).POST(req('POST', { justification: 'Negociação anterior, duplicada.' }), { params: P }));
    expect(r.status).toBe(200);
    expect(world.writes).toEqual(['meeting.update', 'event.create', 'activity']);
    expect(world.writes).not.toContain('meeting.delete');
  });

  it('empate do horário de criação com o da reabertura conta como encerrada (na dúvida, preserva)', async () => {
    meetingCreatedAt(REOPEN);
    expect((await patch()).body.code).toBe('MEETING_CLOSED_ROUND');
    expect((await del()).body.code).toBe('MEETING_USE_HIDE');
    expect(world.writes).toEqual([]);
  });

  it('reunião gravada durante o próprio Fechamento (depois do horário do evento, antes da reabertura) continua preservada', async () => {
    meetingCreatedAt(new Date(CLOSE.getTime() + 500));
    expect((await patch()).status).toBe(409);
    expect((await del()).status).toBe(409);
    expect(world.writes).toEqual([]);
  });
});

describe('reunião criada depois de reabrir (negociação atual)', () => {
  beforeEach(() => meetingCreatedAt(NEW));

  it('POST agenda dentro da janela da Etapa', async () => {
    const r = await post();
    expect(r.status).toBe(201);
    expect(world.writes).toEqual(['meeting.create', 'activity']);
  });

  it('POST continua obedecendo a janela da Etapa (RD realizada na Reunião marcada → 422)', async () => {
    card('REUNIAO_MARCADA', REABERTO);
    const r = await post({ type: 'RD', held: { date: '2027-03-10', time: '10:00' } });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_OUT_OF_WINDOW');
    expect(world.writes).toEqual([]);
  });

  it('PATCH de anotações e de realização são aceitos', async () => {
    expect((await patch()).status).toBe(200);
    expect((await patch(PATCH_HELD)).status).toBe(200);
    expect(world.writes).toEqual(['meeting.update', 'activity', 'meeting.update', 'activity']);
  });

  it('PATCH continua obedecendo a janela da Etapa (realização fora da Etapa do tipo → 422)', async () => {
    card('REUNIAO_MARCADA', REABERTO);
    const r = await patch(PATCH_HELD);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_OUT_OF_WINDOW');
    expect(world.writes).toEqual([]);
  });

  it('DELETE é aceito (exclusão física com registro em atividade)', async () => {
    expect((await del()).status).toBe(200);
    expect(world.writes).toEqual(['activity', 'meeting.delete']);
  });

  it('Card cancelado e reaberto: a reunião criada depois da reabertura é editável', async () => {
    card('RD', [evt('CLOSED_WON', CLOSE), evt('CANCELLED', REOPEN), evt('REOPENED', NEW)]);
    meetingCreatedAt(new Date(NEW.getTime() + 60_000));
    expect((await patch()).status).toBe(200);
    expect((await del()).status).toBe(200);
  });
});

describe('Card reaberto sem novas reuniões', () => {
  it('permite criar a primeira reunião da nova negociação, e só ela fica editável', async () => {
    expect((await post()).status).toBe(201);
    world.writes = [];
    expect((await patch()).status).toBe(409);
    expect(world.writes).toEqual([]);
  });
});

describe('refechado e reaberto de novo', () => {
  const eventos = [...REABERTO, evt('CLOSED_WON', CLOSE2), evt('REOPENED', REOPEN2)];
  beforeEach(() => card('RD', eventos));

  it('a reunião da 2ª negociação (entre as duas reaberturas) agora está encerrada; a anterior também', async () => {
    for (const createdAt of [OLD, NEW]) {
      meetingCreatedAt(createdAt);
      expect((await patch()).body.code).toBe('MEETING_CLOSED_ROUND');
      expect((await del()).body.code).toBe('MEETING_USE_HIDE');
    }
    expect(world.writes).toEqual([]);
  });

  it('a reunião criada depois da 2ª reabertura é editável', async () => {
    meetingCreatedAt(NEW2);
    expect((await patch()).status).toBe(200);
    expect((await del()).status).toBe(200);
  });
});

describe('Card fechado: o bloqueio de antes continua', () => {
  it('ganho vigente: PATCH 409 sem code, DELETE 409 MEETING_USE_HIDE, POST 422 pela janela; nada é gravado', async () => {
    card('GANHO', [evt('CLOSED_WON', CLOSE)]);
    meetingCreatedAt(NEW);
    const alterar = await patch();
    expect(alterar.status).toBe(409);
    expect(alterar.body.code).toBeUndefined();
    expect(alterar.body.error).toMatch(/depois do Fechamento/);
    const excluir = await del();
    expect(excluir.status).toBe(409);
    expect(excluir.body.code).toBe('MEETING_USE_HIDE');
    const criar = await post();
    expect(criar.status).toBe(422);
    expect(criar.body.code).toBe('MEETING_OUT_OF_WINDOW');
    expect(world.writes).toEqual([]);
  });

  it('cancelado (Etapa GANHO, cancelledAt): tudo bloqueado, inclusive a reunião mais nova', async () => {
    card('GANHO', [evt('CLOSED_WON', CLOSE), evt('CANCELLED', REOPEN)], { cancelledAt: REOPEN });
    meetingCreatedAt(NEW);
    expect((await patch()).status).toBe(409);
    expect((await del()).body.code).toBe('MEETING_USE_HIDE');
    expect((await post()).status).toBe(422);
    expect(world.writes).toEqual([]);
  });

  it('refechado depois de reabrir: a reunião da negociação atual também fica bloqueada', async () => {
    card('GANHO', [...REABERTO, evt('CLOSED_WON', CLOSE2)]);
    meetingCreatedAt(NEW);
    expect((await patch()).status).toBe(409);
    expect((await del()).status).toBe(409);
    expect(world.writes).toEqual([]);
  });
});

describe('legado e dúvida: bloqueia', () => {
  it('Card legado em GANHO sem CLOSED_WON: alterar e excluir recusados', async () => {
    card('GANHO', []);
    expect((await patch()).status).toBe(409);
    expect((await del()).body.code).toBe('MEETING_USE_HIDE');
    expect(world.writes).toEqual([]);
  });

  it('CLOSED_WON sem REOPENED em Etapa aberta (dado incoerente): alterar, excluir e criar recusados', async () => {
    card('RD', [evt('CLOSED_WON', CLOSE)]);
    meetingCreatedAt(NEW);
    expect((await patch()).status).toBe(409);
    expect((await del()).status).toBe(409);
    const criar = await post();
    expect(criar.status).toBe(409);
    expect(criar.body.code).toBe('MEETING_CARD_CLOSED');
    expect(world.writes).toEqual([]);
  });

  it('empate de horário entre fechamento e reabertura: Card tratado como fechado', async () => {
    card('RD', [evt('CLOSED_WON', CLOSE), evt('REOPENED', CLOSE)]);
    meetingCreatedAt(NEW);
    expect((await patch()).status).toBe(409);
    expect((await post()).status).toBe(409);
    expect(world.writes).toEqual([]);
  });

  it('reunião inexistente em Card reaberto → 404 (a rodada só é checada com a reunião carregada)', async () => {
    world.own['cardMeeting.findFirst'] = () => null;
    expect((await patch()).status).toBe(404);
    expect((await del()).status).toBe(404);
  });
});

describe('GET meetings: sinais para a interface (sem nova consulta a /commercial)', () => {
  const lista = (...createdAt: Date[]) => { world.list = createdAt.map((value, index) => ({ id: `m${index}`, type: 'RD', scheduledAt: value, heldAt: null, notes: null, createdByName: 'Ana', createdAt: value, document: null })); };
  const ler = async () => lerCorpo(await (await rotaMeetings()).GET(req('GET'), { params: P }));

  it('Card reaberto: closed=false, hasClosing=true e roundEnded por reunião', async () => {
    lista(OLD, NEW);
    const r = await ler();
    expect(r.status).toBe(200);
    expect(r.body.closed).toBe(false);
    expect(r.body.hasClosing).toBe(true);
    expect(r.body.meetings.map((m: any) => m.roundEnded)).toEqual([true, false]);
  });

  it('Card fechado: closed=true; Card que nunca fechou: closed=false, hasClosing=false, nenhuma encerrada', async () => {
    lista(OLD);
    card('GANHO', [evt('CLOSED_WON', CLOSE)]);
    expect(await ler()).toMatchObject({ body: { closed: true, hasClosing: true } });
    card('RD', []);
    const aberto = await ler();
    expect(aberto.body).toMatchObject({ closed: false, hasClosing: false });
    expect(aberto.body.meetings[0].roundEnded).toBe(false);
  });
});

describe('documento da reunião com a D-73', () => {
  it('Card reaberto: reunião da negociação atual aceita substituir e remover (a regra completa está em document-rounds.test.ts)', async () => {
    meetingCreatedAt(NEW, { heldAt: NEW });
    const form = new FormData();
    form.set('file', new File([new TextEncoder().encode('%PDF-1.7\n%x')], 'd.pdf'));
    const enviar = await lerCorpo(await (await rotaDoc()).POST(new Request('http://x', { method: 'POST', body: form }), { params: P }));
    const remover = await lerCorpo(await (await rotaDoc()).DELETE(req('DELETE'), { params: P }));
    expect(enviar.status).toBe(201);
    expect(remover.status).toBe(200);
    expect(world.writes).toEqual(['document.deleteMany', 'document.create', 'activity', 'document.delete', 'activity']);
  });
});
