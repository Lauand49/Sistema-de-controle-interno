/**
 * Erros da Movimentação e das rotas de Card (tarefa 7.20), com a rota `move` e o repositório comerciais reais e o
 * Prisma simulado. Já cobertos em arquivos próprios, sem duplicar aqui:
 * - destino sem classificação (`UNCLASSIFIED_TARGET_STAGE`): `move-unclassified-target.test.ts`, `reopen-unclassified-target.test.ts`;
 * - PATCH de valor/data de Card fechado (`USE_VALUE_ADJUSTMENT_ROUTE`), data e valor inválidos em campos (400): `card-patch-closed.test.ts`;
 * - criação direta em GANHO recusada (422) e Etapas NAO_CLASSIFICADA/PERDIDO aceitas: `card-create-no-won.test.ts`.
 *
 * Divergência registrada: o design cita `CARD_PHASE_CONFLICT` para duas Movimentações simultâneas; o repositório
 * devolve `CONCURRENT_MODIFICATION` (409), o mesmo código de ajuste e reversão. O teste fixa o código implementado.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], at: 'rd', updateCount: 1, card: {} as Record<string, unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));

const T0 = '2027-03-01T13:00:00.000Z';
const FASES = [
  { id: 'reu', name: 'Reunião marcada', order: 0, stageType: 'REUNIAO_MARCADA', isFinal: false },
  { id: 'rd', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false },
  { id: 'rp', name: 'Proposta', order: 2, stageType: 'RP', isFinal: false },
  { id: 'ganho', name: 'Fechado/Ganho', order: 3, stageType: 'GANHO', isFinal: true },
  { id: 'perdido', name: 'Perdido', order: 4, stageType: 'PERDIDO', isFinal: true },
].map((phase) => ({ ...phase, pipeId: 'pipe1', fields: [] as unknown[] }));
const faseDe = (id: string) => FASES.find((phase) => phase.id === id)!;
const reuniao = (type: 'RD' | 'RP', over: Record<string, unknown> = {}) => ({ id: `m-${type}`, type, scheduledAt: new Date(T0), heldAt: null, hiddenAt: null, document: null, ...over });

const mover = async (target: string, extra: Record<string, unknown> = {}) => {
  const { PATCH } = await import('@/app/api/cards/[id]/move/route');
  const r = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: target, ...extra }) }), { params: { id: 'c1' } });
  return { status: r.status, body: (await r.json()) as any };
};
const nomes = (body: any) => (body.missingFields as { name: string }[]).map((f) => f.name);

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.at = 'rd';
  world.updateCount = 1;
  world.card = {};
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world.own = {
    'card.findUnique': () => cardFixture({ phaseId: world.at, updatedAt: new Date(T0), ...world.card }, faseDe(world.at)),
    'phase.findUnique': ({ where }: any) => FASES.find((phase) => phase.id === where.id) ?? null,
    'phase.findMany': () => FASES,
    'commercialEvent.findMany': () => [],
    'cardAttachment.findUnique': () => null,
    'card.updateMany': () => { world.writes.push('card.updateMany'); return { count: world.updateCount }; },
    'card.update': () => { world.writes.push('card.update'); return {}; },
    'commercialEvent.create': () => { world.writes.push('commercialEvent.create'); return {}; },
    'cardActivity.create': () => { world.writes.push('activity'); return {}; },
    'cardFieldValue.upsert': () => { world.writes.push('value'); return {}; },
  };
});

describe('move: exigências da passagem (422 PHASE_GATE_VALIDATION_FAILED)', () => {
  it('pular a RD (Reunião marcada → Proposta) é recusado com a pendência, sem gravar', async () => {
    world.at = 'reu';
    world.card = { meetings: [reuniao('RD')] };
    const r = await mover('rp');
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(nomes(r.body)).toContain('skipped-RD');
    expect(world.writes).toEqual([]);
  });

  it('pular a RP (Diagnóstico → Fechado) é recusado, sem gravar', async () => {
    world.card = { meetings: [reuniao('RD', { heldAt: new Date(T0) })], values: [] };
    const r = await mover('ganho');
    expect(r.status).toBe(422);
    expect(nomes(r.body)).toContain('skipped-RP');
    expect(world.writes).toEqual([]);
  });

  it('sair do diagnóstico sem reunião realizada nem diagnóstico → 422 listando o que falta', async () => {
    world.card = { meetings: [reuniao('RD')] };
    const r = await mover('rp');
    expect(r.status).toBe(422);
    expect(nomes(r.body)).toContain('rd-held');
    expect(r.body.diagnosticProgress).toBeTruthy();
    expect(world.writes).toEqual([]);
  });

  it('fechar sem PDF, plano e valores → 422 com todas as pendências, mensagem em português e sem detalhe técnico', async () => {
    world.at = 'rp';
    world.card = { meetings: [reuniao('RP')] };
    const r = await mover('ganho');
    expect(r.status).toBe(422);
    expect(nomes(r.body)).toEqual(expect.arrayContaining(['rp-held', 'proposal-pdf', 'original-value', 'confirmed-plan', 'final-value']));
    expect(r.body.message).toMatch(/Fechado\/Ganho/);
    expect(JSON.stringify(r.body)).not.toMatch(/prisma|stack|undefined|TypeError/i);
    expect(world.writes).toEqual([]);
  });

  it('a simulação (dryRun) devolve as mesmas pendências com 200 e não grava', async () => {
    world.at = 'rp';
    world.card = { meetings: [reuniao('RP')] };
    const r = await mover('ganho', { dryRun: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ dryRun: true, ready: false });
    expect(nomes(r.body)).toContain('proposal-pdf');
    expect(world.writes).toEqual([]);
  });
});

describe('move: valores e corpo inválidos (400)', () => {
  it.each([
    ['valor original com vírgula', { originalProposalValue: '1.000,50' }],
    ['valor original zero', { originalProposalValue: '0.00' }],
    ['valor final em texto', { finalNegotiatedValue: 'abc' }],
    ['valor final sem duas casas', { finalNegotiatedValue: '10.123' }],
    ['campo extra no corpo', { actorId: 'pres' }],
    ['justificativa acima de 1.000 caracteres', { justification: 'x'.repeat(1_001) }],
  ])('%s → 400 e nada é gravado', async (_nome, extra) => {
    world.at = 'rp';
    const r = await mover('ganho', extra);
    expect(r.status).toBe(400);
    expect(typeof r.body.error).toBe('string');
    expect(world.writes).toEqual([]);
  });

  it('Etapa destino inexistente → 404; de outro funil → 400', async () => {
    expect((await mover('nao-existe')).status).toBe(404);
    world.own['phase.findUnique'] = () => ({ ...faseDe('rp'), pipeId: 'outro-funil' });
    expect((await mover('rp')).status).toBe(400);
    expect(world.writes).toEqual([]);
  });
});

describe('move: concorrência (409)', () => {
  it('outra Movimentação já alterou o Card: 409 sem criar Evento_Comercial (código implementado: CONCURRENT_MODIFICATION)', async () => {
    // diagnóstico por documento da reunião realizada: satisfaz a passagem RD → RP
    world.card = { meetings: [reuniao('RD', { heldAt: new Date(T0), document: { id: 'd1' } })] };
    world.updateCount = 0;
    const r = await mover('rp');
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CONCURRENT_MODIFICATION');
    expect(r.body.error).toMatch(/outra pessoa/);
    expect(world.writes).not.toContain('commercialEvent.create');
  });
});

describe('DELETE de Card com fechamento: 409 CARD_HAS_CLOSING', () => {
  it('recusa a exclusão orientando reabrir ou cancelar, e não apaga', async () => {
    world.own['commercialEvent.findFirst'] = () => ({ id: 'e1' });
    world.own['card.delete'] = () => { world.writes.push('card.delete'); return {}; };
    const { DELETE } = await import('@/app/api/cards/[id]/route');
    const r = await DELETE(new Request('http://x', { method: 'DELETE' }), { params: { id: 'c1' } });
    expect(r.status).toBe(409);
    const body = await r.json();
    expect(body.code).toBe('CARD_HAS_CLOSING');
    expect(body.error).toMatch(/reabra ou cancele/i);
    expect(world.writes).toEqual([]);
  });
});
