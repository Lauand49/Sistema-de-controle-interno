/**
 * Decisão aprovada 4 (prova por teste): depois da Reabertura, uma reunião REALIZADA de uma rodada anterior ainda cumpre o
 * requisito da Etapa se atende aos critérios aplicáveis (não oculta, tipo e `heldAt` corretos). Os demais requisitos
 * (diagnóstico, PDF, plano, valor) continuam valendo. CONTRASTE: aproveitar a reunião como EVIDÊNCIA não permite ALTERAR
 * seus anexos (D-73): a rota de documento responde 409 `MEETING_DOCUMENT_LOCKED` para a reunião da rodada encerrada.
 * Rotas e repositório reais com o Prisma simulado (os filtros `where` do `include` são aplicados, como o Prisma faria).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], data: [] as any[], at: 'rd', card: {} as Record<string, unknown>, meetings: [] as any[], doc: null as any }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));
const hora = (dia: number) => new Date(`2027-03-0${dia}T13:00:00.000Z`);
const ANTIGA = hora(1);
const FECHAMENTO = hora(2);
const REABERTURA = hora(3);
const ATUAL = hora(4);
const fase = (id: string, name: string, order: number, stageType: string, isFinal = false) => ({ id, name, order, stageType, isFinal, pipeId: 'pipe1', fields: [] as unknown[] });
const FASES = [fase('reu', 'Reunião marcada', 0, 'REUNIAO_MARCADA'), fase('rd', 'Diagnóstico', 1, 'RD'), fase('rp', 'Proposta', 2, 'RP'), fase('ganho', 'Fechado/Ganho', 3, 'GANHO', true), fase('perdido', 'Perdido', 4, 'PERDIDO', true)];
const REABERTO = [{ id: 'e1', type: 'CLOSED_WON', occurredAt: FECHAMENTO, valueAfter: null }, { id: 'e2', type: 'REOPENED', occurredAt: REABERTURA, valueAfter: null }];
const reuniao = (type: 'RD' | 'RP', over: Record<string, unknown> = {}) => ({ id: `m-${type}`, type, scheduledAt: ANTIGA, heldAt: ANTIGA, hiddenAt: null, createdAt: ANTIGA, document: null, ...over });
const ORIGINAL = new TextEncoder().encode('%PDF-1.7\n%original');
function aplicar(rows: any[], arg: any) {
  if (!arg || arg === true) return rows;
  let out = rows.filter((row) => Object.entries(arg.where ?? {}).every(([key, value]) => value === undefined || row[key] === value));
  if (arg.orderBy?.version === 'desc') out = [...out].sort((a, b) => b.version - a.version);
  return arg.take ? out.slice(0, arg.take) : out;
}
const mover = async (target: string, extra: Record<string, unknown> = {}) => {
  const { PATCH } = await import('@/app/api/cards/[id]/move/route');
  const r = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: target, ...extra }) }), { params: { id: 'c1' } });
  return { status: r.status, body: (await r.json()) as any };
};
const nomes = (r: { body: any }) => (r.body.missingFields as { name: string }[]).map((f) => f.name);
beforeEach(() => {
  vi.clearAllMocks();
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.data = [];
  world.at = 'rd';
  world.card = { commercialEvents: REABERTO };
  world.meetings = [];
  world.doc = { fileName: 'original.pdf', mimeType: 'application/pdf', sizeBytes: ORIGINAL.byteLength, data: Buffer.from(ORIGINAL) };
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world.own = {
    'card.findUnique': (args: any) => {
      const phase = FASES.find((item) => item.id === world.at)!;
      const card: any = cardFixture({ phaseId: world.at, updatedAt: ATUAL, ...world.card, meetings: world.meetings }, phase);
      return { ...card, meetings: aplicar(card.meetings, args?.include?.meetings), documentAttachments: aplicar(card.documentAttachments, args?.include?.documentAttachments) };
    },
    'phase.findUnique': ({ where }: any) => FASES.find((item) => item.id === where.id) ?? null,
    'phase.findMany': () => FASES,
    'commercialEvent.findMany': () => (world.card.commercialEvents as any[]) ?? [],
    'card.updateMany': ({ data }: any) => { world.writes.push('card.updateMany'); world.data.push({ cardUpdate: data }); return { count: 1 }; },
    'commercialEvent.create': ({ data }: any) => { world.writes.push('commercialEvent.create'); world.data.push({ event: data }); return {}; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.data.push({ activity: data }); return {}; },
    'cardMeeting.findFirst': ({ where }: any) => world.meetings.find((m) => m.id === where.id && (where.hiddenAt === undefined || m.hiddenAt === where.hiddenAt)) ?? null,
    'cardDocumentAttachment.findUnique': () => world.doc,
    'cardDocumentAttachment.deleteMany': () => { world.writes.push('document.deleteMany'); world.doc = null; return { count: 1 }; },
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('document.create'); world.doc = { ...data }; return { id: 'd1', ...data }; },
    'cardDocumentAttachment.delete': () => { world.writes.push('document.delete'); world.doc = null; return {}; },
  };
});
describe('(a) RD realizada antes do fechamento + Card reaberto em RD: a saída de RD é satisfeita por essa reunião', () => {
  it('rota move (simulação e movimentação real) e repositório aceitam a reunião da rodada anterior com documento', async () => {
    world.meetings = [reuniao('RD', { document: { id: 'doc1' } })];
    const simulacao = await mover('rp', { dryRun: true });
    expect(simulacao.status).toBe(200);
    expect(simulacao.body.ready).toBe(true);
    expect(simulacao.body.missingFields).toEqual([]);
    const real = await mover('rp');
    expect(real.status).toBe(200);
    expect(world.data.find((item) => item.cardUpdate).cardUpdate.phaseId).toBe('rp');
    expect(world.data.find((item) => item.activity).activity).toMatchObject({ type: 'PHASE_CHANGE', userId: 'ass' });
    // pelo repositório, direto
    world.writes = [];
    world.data = [];
    const { moveCommercialCard } = await import('@/lib/commercial/repository');
    const resultado = await moveCommercialCard({ cardId: 'c1', targetPhaseId: 'rp', actor: { id: 'ass', name: 'Pessoa ass' }, now: new Date('2027-03-05T10:00:00Z') });
    expect(resultado.changed).toBe(true);
    expect(world.writes).toEqual(['card.updateMany', 'activity']);
  });
  it('a reunião da rodada anterior sem documento satisfaz só a realização: o diagnóstico (texto OU documento) continua exigido', async () => {
    world.meetings = [reuniao('RD')];
    const r = await mover('rp', { dryRun: true });
    expect(r.body.ready).toBe(false);
    expect(nomes(r)).not.toContain('rd-held');
    expect(r.body.diagnosticProgress).toMatchObject({ satisfied: false });
  });
  it('a reunião da rodada atual e a da anterior valem igual (a rota não filtra por rodada)', async () => {
    world.meetings = [reuniao('RD', { createdAt: ATUAL, heldAt: ATUAL, scheduledAt: ATUAL, document: { id: 'doc2' } })];
    expect((await mover('rp', { dryRun: true })).body.ready).toBe(true);
  });
});
describe('(b) a mesma reunião oculta não satisfaz', () => {
  it('rota (filtro hiddenAt nulo da consulta) e repositório (filtro em memória) tratam a oculta como inexistente', async () => {
    world.meetings = [reuniao('RD', { document: { id: 'doc1' }, hiddenAt: hora(5) })];
    const r = await mover('rp');
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(nomes(r)).toContain('rd-held');
    expect(world.writes).toEqual([]);
    const { moveCommercialCard } = await import('@/lib/commercial/repository');
    await expect(moveCommercialCard({ cardId: 'c1', targetPhaseId: 'rp', actor: { id: 'ass', name: 'Pessoa ass' } })).rejects.toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(world.writes).toEqual([]);
  });
});
describe('(c) reunião só marcada, ou de outro tipo, não satisfaz', () => {
  it('RD só agendada (sem heldAt) → pendência rd-held, sem escrita', async () => {
    world.meetings = [reuniao('RD', { heldAt: null, document: { id: 'doc1' } })];
    const r = await mover('rp');
    expect(r.status).toBe(422);
    expect(nomes(r)).toContain('rd-held');
    expect(world.writes).toEqual([]);
  });
  it('só uma RP realizada: não cumpre a saída da RD (tipo errado)', async () => {
    world.meetings = [reuniao('RP', { document: { id: 'doc1' } })];
    const r = await mover('rp', { dryRun: true });
    expect(nomes(r)).toContain('rd-held');
  });
});
describe('(d) com a reunião anterior aproveitada, os outros requisitos faltando continuam bloqueando', () => {
  it('RP realizada na rodada anterior + Card reaberto na RP: sem PDF, plano e valor final a saída da RP segue bloqueada', async () => {
    world.at = 'rp';
    world.meetings = [reuniao('RP')];
    const r = await mover('ganho', { dryRun: true, originalProposalValue: '1000.00' });
    expect(r.body.ready).toBe(false);
    expect(nomes(r)).not.toContain('rp-held');
    expect(nomes(r)).toEqual(expect.arrayContaining(['proposal-pdf', 'confirmed-plan', 'final-value']));
    const real = await mover('ganho', { originalProposalValue: '1000.00' });
    expect(real.status).toBe(422);
    expect(world.writes).toEqual([]);
  });
  it('com PDF, plano e valor presentes a mesma reunião da rodada anterior libera a saída da RP', async () => {
    world.at = 'rp';
    world.meetings = [reuniao('RP')];
    world.card = { commercialEvents: REABERTO, documentAttachments: [{ id: 'd1', version: 1, purpose: 'PROPOSTA' }], projectPlan: { confirmed: true, units: [] } };
    const r = await mover('ganho', { dryRun: true, originalProposalValue: '1000.00', finalNegotiatedValue: '1000.00' });
    expect(r.body.ready).toBe(true);
  });
});
describe('(e) contraste: evidência não é alteração (D-73)', () => {
  const rota = () => import('@/app/api/cards/[id]/meetings/[meetingId]/document/route');
  const ler = async (r: Response) => ({ status: r.status, body: (await r.json()) as any });
  const upload = () => { const form = new FormData(); form.set('file', new File([new TextEncoder().encode('%PDF-1.7\n%novo')], 'novo.pdf')); return new Request('http://x', { method: 'POST', body: form }); };
  it('reunião da rodada anterior: POST e DELETE → 409 MEETING_DOCUMENT_LOCKED e o documento fica intacto, embora ela satisfaça a saída da RD', async () => {
    world.meetings = [reuniao('RD', { document: { id: 'doc1' } })];
    expect((await mover('rp', { dryRun: true })).body.ready).toBe(true);
    const params = { id: 'c1', meetingId: 'm-RD' };
    const post = await ler(await (await rota()).POST(upload(), { params }));
    expect(post.status).toBe(409);
    expect(post.body.code).toBe('MEETING_DOCUMENT_LOCKED');
    const remove = await ler(await (await rota()).DELETE(new Request('http://x', { method: 'DELETE' }), { params }));
    expect(remove.status).toBe(409);
    expect(remove.body.code).toBe('MEETING_DOCUMENT_LOCKED');
    expect(world.writes).toEqual([]);
    expect(Array.from(world.doc.data)).toEqual(Array.from(ORIGINAL));
  });
  it('reunião da rodada atual do mesmo Card reaberto aceita o documento (substitui)', async () => {
    world.meetings = [reuniao('RD', { id: 'm-atual', createdAt: ATUAL, heldAt: ATUAL, scheduledAt: ATUAL })];
    const r = await ler(await (await rota()).POST(upload(), { params: { id: 'c1', meetingId: 'm-atual' } }));
    expect(r.status).toBe(201);
    expect(world.writes).toContain('document.create');
  });
});
