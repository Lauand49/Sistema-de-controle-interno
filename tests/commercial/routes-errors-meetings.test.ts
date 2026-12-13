/**
 * Erros e regras das rotas de reunião (tarefa 7.25): `meetings`, `meetings/[meetingId]`, `hide` e `document`.
 * Cada linha da tabela de falhas do design devolve mensagem em português, status e `code` estáveis. O acesso por
 * persona está em `tests/access/commercial-meetings-routes.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], data: [] as any[], meeting: null as any, closed: false, document: null as any }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const P = { id: 'c1', meetingId: 'm1' };
const req = (method: string, body?: unknown) => new Request('http://x', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const file = (bytes: Uint8Array, name = 'diag.pdf') => { const form = new FormData(); form.set('file', new File([bytes], name)); return new Request('http://x', { method: 'POST', body: form }); };
const PDF = new TextEncoder().encode('%PDF-1.7\n%conteudo');
const rotaMeetings = () => import('@/app/api/cards/[id]/meetings/route');
const rotaMeeting = () => import('@/app/api/cards/[id]/meetings/[meetingId]/route');
const rotaHide = () => import('@/app/api/cards/[id]/meetings/[meetingId]/hide/route');
const rotaDoc = () => import('@/app/api/cards/[id]/meetings/[meetingId]/document/route');
const lerCorpo = async (r: Response) => ({ status: r.status, body: (await r.json()) as any });
const T0 = new Date('2027-03-01T13:00:00Z');

function card(stageType: string, over: Record<string, unknown> = {}) {
  world.own['card.findUnique'] = () => cardFixture({ commercialEvents: world.closed ? [{ type: 'CLOSED_WON', occurredAt: T0 }] : [], ...over }, { stageType, name: stageType });
}

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.data = [];
  world.closed = false;
  world.document = { fileName: 'antigo.pdf' };
  world.meeting = { id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: T0, heldAt: T0, notes: null, hiddenAt: null, createdAt: T0 };
  world.own = {
    'cardMeeting.findFirst': ({ where }: any) => (where.hiddenAt === null && world.meeting.hiddenAt ? null : world.meeting),
    'cardMeeting.findMany': (args: any) => { world.data.push({ findMany: args }); return []; },
    'cardMeeting.create': ({ data }: any) => { world.writes.push('meeting.create'); return { id: 'm2', ...data }; },
    'cardMeeting.update': ({ data }: any) => { world.writes.push('meeting.update'); world.data.push({ update: data }); return { ...world.meeting, ...data }; },
    'cardMeeting.updateMany': ({ data }: any) => { world.writes.push('meeting.update'); world.data.push({ update: data }); return { count: world.meeting.hiddenAt ? 0 : 1 }; },
    'cardMeeting.delete': () => { world.writes.push('meeting.delete'); return world.meeting; },
    'cardDocumentAttachment.findUnique': () => world.document,
    'cardDocumentAttachment.deleteMany': () => { world.writes.push('document.deleteMany'); return { count: 1 }; },
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('document.create'); return { id: 'd1', ...data }; },
    'cardDocumentAttachment.delete': () => { world.writes.push('document.delete'); return {}; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.data.push({ activity: data }); return {}; },
    'commercialEvent.create': ({ data }: any) => { world.writes.push('event.create'); world.data.push({ event: data }); return {}; },
    'card.update': () => { world.writes.push('card.update'); return {}; },
    'card.updateMany': () => { world.writes.push('card.update'); return { count: 1 }; },
  };
  card('RD');
});

describe('POST meetings: data e horário (400 INVALID_MEETING_DATETIME)', () => {
  it.each([
    ['data inexistente', { date: '2027-02-30', time: '10:00' }],
    ['mês 13', { date: '2027-13-01', time: '10:00' }],
    ['formato errado de data', { date: '10/03/2027', time: '10:00' }],
    ['hora 25', { date: '2027-03-10', time: '25:00' }],
    ['minuto 60', { date: '2027-03-10', time: '10:60' }],
    ['horário sem zero à esquerda', { date: '2027-03-10', time: '9:5' }],
  ])('agendamento com %s → 400 com code e mensagem em português, sem gravar', async (_nome, scheduled) => {
    const r = await lerCorpo(await (await rotaMeetings()).POST(req('POST', { type: 'RD', scheduled }), { params: P }));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('INVALID_MEETING_DATETIME');
    expect(r.body.error).toMatch(/data|horário/i);
    expect(world.writes).toEqual([]);
  });

  it('a realização também é validada', async () => {
    const r = await lerCorpo(await (await rotaMeetings()).POST(req('POST', { type: 'RD', held: { date: '2027-02-30', time: '10:00' } }), { params: P }));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('INVALID_MEETING_DATETIME');
  });

  it('PATCH com data inexistente → 400 INVALID_MEETING_DATETIME e nada é alterado', async () => {
    const r = await lerCorpo(await (await rotaMeeting()).PATCH(req('PATCH', { type: 'RD', scheduled: { date: '2027-02-30', time: '10:00' } }), { params: P }));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('INVALID_MEETING_DATETIME');
    expect(world.writes).toEqual([]);
  });

  it('sem agendamento nem realização → 400 (sem código de data)', async () => {
    const r = await lerCorpo(await (await rotaMeetings()).POST(req('POST', { type: 'RD' }), { params: P }));
    expect(r.status).toBe(400);
    expect(r.body.code).toBeUndefined();
  });
});

describe('janela de meetingWindow (422 com a Etapa aceita no texto)', () => {
  it('RD marcada como realizada na Reunião marcada → 422 MEETING_OUT_OF_WINDOW citando a Etapa de diagnóstico', async () => {
    card('REUNIAO_MARCADA');
    const r = await lerCorpo(await (await rotaMeetings()).POST(req('POST', { type: 'RD', held: { date: '2027-03-10', time: '10:00' } }), { params: P }));
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_OUT_OF_WINDOW');
    expect(r.body.error).toContain('Reunião de diagnóstico');
    expect(world.writes).toEqual([]);
  });

  it('RD agendada com o Card já na RP (não criado direto na RP) → 422 citando as Etapas aceitas', async () => {
    card('RP');
    const r = await lerCorpo(await (await rotaMeetings()).POST(req('POST', { type: 'RD', scheduled: { date: '2027-03-10', time: '10:00' } }), { params: P }));
    expect(r.status).toBe(422);
    expect(r.body.error).toContain('Reunião marcada');
    expect(r.body.error).toContain('Reunião de diagnóstico');
    expect(world.writes).toEqual([]);
  });

  it('RP realizada em Etapa de diagnóstico → 422 citando a Etapa de proposta', async () => {
    const r = await lerCorpo(await (await rotaMeetings()).POST(req('POST', { type: 'RP', held: { date: '2027-03-10', time: '10:00' } }), { params: P }));
    expect(r.status).toBe(422);
    expect(r.body.error).toContain('Reunião de proposta');
  });

  it('PATCH que levaria a reunião para fora da janela → 422', async () => {
    card('REUNIAO_MARCADA');
    world.meeting = { ...world.meeting, heldAt: null };
    const r = await lerCorpo(await (await rotaMeeting()).PATCH(req('PATCH', { type: 'RD', held: { date: '2027-03-10', time: '10:00' } }), { params: P }));
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_OUT_OF_WINDOW');
  });

  it('agendar com o Card em Etapa anterior (Reunião marcada) grava a reunião sem mudar a Etapa', async () => {
    card('REUNIAO_MARCADA');
    const r = await (await rotaMeetings()).POST(req('POST', { type: 'RD', scheduled: { date: '2027-03-10', time: '10:00' } }), { params: P });
    expect(r.status).toBe(201);
    expect(world.writes).toContain('meeting.create');
    expect(world.writes).not.toContain('card.update');
    expect(world.writes).not.toContain('event.create');
  });

  it('Card criado direto na RP registra a RD realizada sem mudar de Etapa', async () => {
    card('RP', { createdDirectlyInRp: true });
    const r = await (await rotaMeetings()).POST(req('POST', { type: 'RD', held: { date: '2027-03-10', time: '10:00' } }), { params: P });
    expect(r.status).toBe(201);
    expect(world.writes).toEqual(['meeting.create', 'activity']);
  });
});

describe('exclusão física e Fechamento (409 MEETING_USE_HIDE)', () => {
  it('com fechamento: 409 com code e orientação de ocultar; a reunião fica', async () => {
    world.closed = true;
    card('GANHO');
    const r = await lerCorpo(await (await rotaMeeting()).DELETE(req('DELETE'), { params: P }));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('MEETING_USE_HIDE');
    expect(r.body.error).toMatch(/ocult/i);
    expect(world.writes).toEqual([]);
  });

  it('sem fechamento a reunião pode ser excluída (com registro em atividade)', async () => {
    const r = await (await rotaMeeting()).DELETE(req('DELETE'), { params: P });
    expect(r.status).toBe(200);
    expect(world.writes).toEqual(['activity', 'meeting.delete']);
  });
});

describe('POST hide', () => {
  const ocultar = async (body: unknown = { justification: 'Reunião cadastrada por engano.' }) => lerCorpo(await (await rotaHide()).POST(req('POST', body), { params: P }));

  it('com fechamento e justificativa válida: oculta, grava MEETING_HIDDEN e preserva reunião e documento', async () => {
    world.closed = true;
    card('GANHO');
    const r = await ocultar();
    expect(r.status).toBe(200);
    expect(world.writes).toEqual(['meeting.update', 'event.create', 'activity']);
    expect(world.data.find((d) => d.update).update).toMatchObject({ hiddenReason: 'Reunião cadastrada por engano.', hiddenById: 'ass', hiddenByName: 'Pessoa ass' });
    const evento = world.data.find((d) => d.event).event;
    expect(evento).toMatchObject({ type: 'MEETING_HIDDEN', actorId: 'ass', justification: 'Reunião cadastrada por engano.' });
    expect(evento.metadata).toMatchObject({ meetingId: 'm1', type: 'RD', hadDocument: true });
    // Req. 4.15: a atividade nasce junto, com a autora da sessão e sem justificativa nem conteúdo do documento.
    const atividade = world.data.find((d) => d.activity).activity;
    expect(atividade).toMatchObject({ cardId: 'c1', userId: 'ass', type: 'COMMENT' });
    expect(atividade.metadata).not.toMatch(/engano|antigo\.pdf/);
    expect(world.writes).not.toContain('meeting.delete');
    expect(world.writes).not.toContain('document.delete');
  });

  it('a lista de reuniões omite as ocultas (consulta com hiddenAt nulo)', async () => {
    await (await rotaMeetings()).GET(req('GET'), { params: P });
    expect(world.data.find((d) => d.findMany).findMany.where).toMatchObject({ cardId: 'c1', hiddenAt: null });
  });

  it('sem fechamento → 422 MEETING_HIDE_NOT_ALLOWED, orientando excluir', async () => {
    const r = await ocultar();
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_HIDE_NOT_ALLOWED');
    expect(r.body.error).toMatch(/exclua/i);
    expect(world.writes).toEqual([]);
  });

  it.each([['ausente', {}], ['vazia', { justification: '' }], ['só espaços', { justification: '   \n ' }]])('justificativa %s → 400 BLANK_REQUIRED_TEXT (ou campo obrigatório)', async (_nome, corpo) => {
    world.closed = true;
    card('GANHO');
    const r = await ocultar(corpo);
    expect(r.status).toBe(400);
    expect(world.writes).toEqual([]);
    if ('justification' in corpo) expect(r.body.code).toBe('BLANK_REQUIRED_TEXT');
  });

  it('justificativa acima de 1.000 caracteres → 400 de tamanho, sem gravar', async () => {
    world.closed = true;
    card('GANHO');
    const r = await ocultar({ justification: 'x'.repeat(1_001) });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/1\.000/);
    expect(world.writes).toEqual([]);
    expect((await ocultar({ justification: 'x'.repeat(1_000) })).status).toBe(200);
  });

  it('repetir em reunião já oculta responde sucesso sem novo evento', async () => {
    world.closed = true;
    card('GANHO');
    world.meeting = { ...world.meeting, hiddenAt: T0 };
    const r = await ocultar();
    expect(r.status).toBe(200);
    expect(world.writes).toEqual([]);
  });

  it('dois pedidos simultâneos: quem perde a marca (já oculta) não grava evento e responde sucesso', async () => {
    world.closed = true;
    card('GANHO');
    // a leitura ainda vê a reunião visível, mas a marca condicional (hiddenAt nulo) não casa mais
    world.own['cardMeeting.updateMany'] = () => { world.writes.push('meeting.update'); return { count: 0 }; };
    const r = await ocultar();
    expect(r.status).toBe(200);
    expect(world.writes).toEqual(['meeting.update']);
  });

  it('reunião de outro Card ou inexistente → 404', async () => {
    world.closed = true;
    card('GANHO');
    world.own['cardMeeting.findFirst'] = () => null;
    expect((await ocultar()).status).toBe(404);
  });
});

describe('document: formato, tamanho, condições e bloqueio após o Fechamento', () => {
  const enviar = async (req: Request) => lerCorpo(await (await rotaDoc()).POST(req, { params: P }));

  it('formato inválido (assinatura fora de PDF/JPEG/PNG/WebP) → 415 UNSUPPORTED_FILE_TYPE', async () => {
    const r = await enviar(file(new TextEncoder().encode('MZ não é imagem nem PDF'), 'virus.pdf'));
    expect(r.status).toBe(415);
    expect(r.body.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(r.body.error).toMatch(/PDF/);
    expect(world.writes).toEqual([]);
  });

  it('acima de 10 MB → 413 FILE_TOO_LARGE; arquivo vazio também', async () => {
    const grande = new Uint8Array(10 * 1024 * 1024 + 1);
    grande.set(PDF);
    const r = await enviar(file(grande));
    expect(r.status).toBe(413);
    expect(r.body.code).toBe('FILE_TOO_LARGE');
    expect((await enviar(file(new Uint8Array(0)))).status).toBe(413);
    expect(world.writes).toEqual([]);
  });

  it('reunião de tipo RP → 422 sem gravar', async () => {
    world.meeting = { ...world.meeting, type: 'RP' };
    const r = await enviar(file(PDF));
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    expect(world.writes).toEqual([]);
  });

  it('reunião oculta → 422 sem gravar', async () => {
    world.meeting = { ...world.meeting, hiddenAt: T0 };
    const r = await enviar(file(PDF));
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    expect(world.writes).toEqual([]);
  });

  it('reunião que ainda não foi realizada → 400 orientando registrar a realização', async () => {
    world.meeting = { ...world.meeting, heldAt: null };
    const r = await enviar(file(PDF));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/realiza/i);
  });

  it('antes do Fechamento o documento é substituído (apaga o antigo, grava o novo, registra atividade)', async () => {
    const r = await enviar(file(PDF));
    expect(r.status).toBe(201);
    expect(world.writes).toEqual(['document.deleteMany', 'document.create', 'activity']);
    expect(world.data.find((d) => d.activity).activity.description).toMatch(/substituído/);
  });

  it('depois do Fechamento, substituir e remover → 409 MEETING_DOCUMENT_LOCKED orientando ocultar; nada é gravado', async () => {
    world.closed = true;
    card('GANHO');
    const substituir = await enviar(file(PDF));
    const remover = await lerCorpo(await (await rotaDoc()).DELETE(req('DELETE'), { params: P }));
    for (const r of [substituir, remover]) {
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('MEETING_DOCUMENT_LOCKED');
      expect(r.body.error).toMatch(/ocult/i);
    }
    expect(world.writes).toEqual([]);
  });

  it('remover antes do Fechamento apaga o documento; sem documento → 404', async () => {
    expect((await (await rotaDoc()).DELETE(req('DELETE'), { params: P })).status).toBe(200);
    expect(world.writes).toEqual(['document.delete', 'activity']);
    world.writes = [];
    world.document = null;
    expect((await (await rotaDoc()).DELETE(req('DELETE'), { params: P })).status).toBe(404);
  });
});

describe('document: Etapa do Card (R6.5/R6.6)', () => {
  const enviar = async () => lerCorpo(await (await rotaDoc()).POST(file(PDF), { params: P }));
  const remover = async () => lerCorpo(await (await rotaDoc()).DELETE(req('DELETE'), { params: P }));
  it.each([
    ['REUNIAO_MARCADA', false],
    ['RD', false],
    ['RP', true],
  ])('aceita o anexo com o Card em %s (criado direto na RP: %s)', async (stage, direto) => {
    card(stage, { createdDirectlyInRp: direto });
    const r = await enviar();
    expect(r.status).toBe(201);
    expect(world.writes).toEqual(['document.deleteMany', 'document.create', 'activity']);
  });
  it.each([
    ['RP', false, 'RP não criada direto'],
    ['GANHO', false, 'Etapa final GANHO'],
    ['PERDIDO', false, 'Etapa final PERDIDO'],
    ['OUTRA', false, 'OUTRA'],
    ['NAO_CLASSIFICADA', false, 'NAO_CLASSIFICADA'],
    ['NAO_CLASSIFICADA', true, 'NAO_CLASSIFICADA mesmo criada direto'],
  ])('recusa com 422 e a Etapa aceita no texto: %s (direto: %s) — %s', async (stage, direto) => {
    card(stage, { createdDirectlyInRp: direto });
    const r = await enviar();
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    expect(r.body.error).toMatch(/Reunião marcada/);
    expect(r.body.error).toMatch(/Reunião de diagnóstico/);
    expect(world.writes).toEqual([]);
  });
  it('reunião RP e reunião oculta continuam recusadas mesmo em Etapa aceita', async () => {
    card('RD');
    world.meeting = { ...world.meeting, type: 'RP' };
    expect((await enviar()).body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    world.meeting = { ...world.meeting, type: 'RD', hiddenAt: T0 };
    expect((await enviar()).body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    expect(world.writes).toEqual([]);
  });
  it('a Etapa vem do stageType, não do nome', async () => {
    world.own['card.findUnique'] = () => cardFixture({}, { stageType: 'OUTRA', name: 'Reunião de diagnóstico' });
    expect((await enviar()).status).toBe(422);
  });
  it('DELETE antes do Fechamento não depende da Etapa (limpeza de documento já anexado)', async () => {
    card('RP', { createdDirectlyInRp: false });
    expect((await remover()).status).toBe(200);
    expect(world.writes).toEqual(['document.delete', 'activity']);
  });
});
