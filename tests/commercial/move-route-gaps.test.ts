/**
 * Lacunas da rota de Movimentação (tarefa 7.1), com a rota `move` e o repositório comerciais reais e o Prisma simulado:
 * Fechamento com o valor final só no corpo (R10.2), idempotência da repetição (R3.6), saída de GANHO como Reabertura
 * (R12.14), Card legado em GANHO (R12.16, 409 `LEGACY_WON_CARD`) e conflito de transação Serializable (R3.5).
 * As pendências e os demais erros ficam em `routes-errors-move-cards.test.ts`.
 */
import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], data: [] as any[], at: 'rp', card: {} as Record<string, unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));

const T0 = '2027-03-01T13:00:00.000Z';
const money = (value: string) => ({ toFixed: () => value });
const FASES = [
  { id: 'reu', name: 'Reunião marcada', order: 0, stageType: 'REUNIAO_MARCADA', isFinal: false },
  { id: 'rd', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false },
  { id: 'rp', name: 'Proposta', order: 2, stageType: 'RP', isFinal: false },
  { id: 'ganho', name: 'Fechado/Ganho', order: 3, stageType: 'GANHO', isFinal: true },
].map((phase) => ({ ...phase, pipeId: 'pipe1', fields: [] as unknown[] }));
const faseDe = (id: string) => FASES.find((phase) => phase.id === id)!;
const FECHAMENTO = { id: 'e-fechamento', type: 'CLOSED_WON', occurredAt: new Date(T0), valueAfter: money('1000.00') };

const mover = async (target: string, extra: Record<string, unknown> = {}) => {
  const { PATCH } = await import('@/app/api/cards/[id]/move/route');
  const r = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: target, ...extra }) }), { params: { id: 'c1' } });
  return { status: r.status, body: (await r.json()) as any };
};

beforeEach(() => {
  vi.clearAllMocks();
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.data = [];
  world.at = 'rp';
  world.card = {};
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world.own = {
    'card.findUnique': () => cardFixture({ phaseId: world.at, updatedAt: new Date(T0), ...world.card }, faseDe(world.at)),
    'phase.findUnique': ({ where }: any) => FASES.find((phase) => phase.id === where.id) ?? null,
    'phase.findMany': () => FASES,
    'commercialEvent.findMany': () => [],
    'cardMeeting.findMany': () => (world.card as any).meetings ?? [],
    'card.updateMany': ({ data }: any) => { world.writes.push('card.updateMany'); world.data.push({ cardUpdate: data }); return { count: 1 }; },
    'commercialEvent.create': ({ data }: any) => { world.writes.push('commercialEvent.create'); world.data.push({ event: data }); return {}; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.data.push({ activity: data }); return {}; },
    'cardProjectPlan.updateMany': ({ data }: any) => { world.writes.push('plan.updateMany'); world.data.push({ plan: data }); return { count: 1 }; },
  };
});

describe('Fechamento: o valor final enviado no corpo conta como informado (R10.2)', () => {
  const pronto = () => ({
    meetings: [{ id: 'm1', type: 'RP', scheduledAt: new Date(T0), heldAt: new Date(T0), hiddenAt: null, document: null }],
    documentAttachments: [{ id: 'd1', version: 1 }],
    projectPlan: { confirmed: true, units: [] },
  });

  it('só `finalNegotiatedValue` no corpo (sem campo final_value no funil): a simulação fica pronta e o Fechamento grava os eventos e cria o Projeto', async () => {
    world.card = pronto();
    const corpo = { originalProposalValue: '1000.00', finalNegotiatedValue: '1000.00' };
    const simulacao = await mover('ganho', { ...corpo, dryRun: true });
    expect(simulacao.status).toBe(200);
    expect(simulacao.body.ready).toBe(true);
    expect(world.writes).toEqual([]);

    const real = await mover('ganho', corpo);
    expect(real.status).toBe(200);
    const tipos = world.data.filter((item) => item.event).map((item) => item.event.type);
    expect(tipos).toEqual(['RP_CONCLUDED', 'CLOSED_WON']);
    expect(world.data.find((item) => item.activity).activity).toMatchObject({ type: 'PHASE_CHANGE', userId: 'ass' });
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    expect(createProjectFromCardPlan).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createProjectFromCardPlan).mock.calls[0][3]).toMatchObject({ id: 'ass', capacity: 'COMMERCIAL_EDITOR', delegatedById: null });
  });

  it('sem o valor final em lugar nenhum a pendência continua (422 final-value)', async () => {
    world.card = pronto();
    const r = await mover('ganho', { originalProposalValue: '1000.00' });
    expect(r.status).toBe(422);
    expect((r.body.missingFields as { name: string }[]).map((f) => f.name)).toEqual(['final-value']);
    expect(world.writes).toEqual([]);
  });
});

describe('repetir o mesmo destino é sucesso sem efeito (R3.6)', () => {
  it('Card já na Etapa de destino: 200, sem PHASE_CHANGE, evento nem atualização', async () => {
    world.at = 'rd';
    const r = await mover('rd');
    expect(r.status).toBe(200);
    expect(world.writes).toEqual([]);
  });

  it('Card já em GANHO com fechamento repetido para GANHO: 200 sem novo evento nem novo Projeto', async () => {
    world.at = 'ganho';
    world.card = { commercialEvents: [FECHAMENTO] };
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(200);
    expect(world.writes).toEqual([]);
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    expect(createProjectFromCardPlan).not.toHaveBeenCalled();
  });
});

describe('saída de GANHO para Etapa anterior = Reabertura (R12.14)', () => {
  beforeEach(() => { world.at = 'ganho'; world.card = { commercialEvents: [FECHAMENTO], projectPlan: { confirmed: true, units: [] } }; });

  it('sem justificativa → 400 BLANK_REQUIRED_TEXT e nada é gravado', async () => {
    const r = await mover('rd', { justification: '   ' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('BLANK_REQUIRED_TEXT');
    expect(world.writes).toEqual([]);
  });

  it('com justificativa: reabre pelo mesmo caminho da rota de Reabertura (evento, PHASE_CHANGE, plano em rascunho, autor da sessão)', async () => {
    const r = await mover('rd', { justification: 'Cliente pediu ajuste do diagnóstico.' });
    expect(r.status).toBe(200);
    const evento = world.data.find((item) => item.event).event;
    expect(evento).toMatchObject({ type: 'REOPENED', actorId: 'ass', fromPhaseId: 'ganho', toPhaseId: 'rd', justification: 'Cliente pediu ajuste do diagnóstico.' });
    expect(evento.metadata).toEqual({ closingEventId: 'e-fechamento' });
    expect(world.data.find((item) => item.activity).activity).toMatchObject({ type: 'PHASE_CHANGE', userId: 'ass' });
    expect(world.data.find((item) => item.plan).plan).toMatchObject({ confirmed: false, confirmedAt: null, confirmedById: null });
  });

  it('a simulação não grava e o Projeto em andamento bloqueia com 422 PROJECT_NOT_REVERSIBLE', async () => {
    const simulacao = await mover('rd', { dryRun: true });
    expect(simulacao.status).toBe(200);
    expect(world.writes).toEqual([]);
    world.card = { commercialEvents: [FECHAMENTO], projects: [{ id: 'p1', status: 'EM_ANDAMENTO' }] };
    const r = await mover('rd', { justification: 'Voltar.' });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: 'PROJECT_NOT_REVERSIBLE', projectId: 'p1' });
    expect(world.writes).toEqual([]);
  });

  it('Card legado em GANHO (sem fechamento) → 409 LEGACY_WON_CARD, sem evento retroativo', async () => {
    world.card = { commercialEvents: [] };
    const r = await mover('rd', { justification: 'Voltar.' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('LEGACY_WON_CARD');
    expect(world.writes).toEqual([]);
  });

  it('quem não edita a unidade não reabre (403) e nada é gravado', async () => {
    world.session = 'outro';
    const r = await mover('rd', { justification: 'Voltar.' });
    expect(r.status).toBe(403);
    expect(world.writes).toEqual([]);
  });
});

describe('conflito de transação Serializable (R3.5)', () => {
  it('P2034 do banco vira 409 CONCURRENT_MODIFICATION em português, não 500', async () => {
    world.at = 'rd';
    world.card = { meetings: [{ id: 'm1', type: 'RD', scheduledAt: new Date(T0), heldAt: new Date(T0), hiddenAt: null, document: { id: 'd1' } }] };
    world.own.$transaction = () => { throw new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'teste' }); };
    const r = await mover('rp');
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CONCURRENT_MODIFICATION');
    expect(r.body.error).toMatch(/Atualize e tente novamente/);
  });
});
