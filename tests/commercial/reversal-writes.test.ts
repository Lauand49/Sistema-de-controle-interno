/**
 * Gravações reais de Reabertura, Cancelamento e Ajuste de valor (tarefas 7.6 e 7.7), com as rotas e o repositório
 * comerciais reais e o Prisma simulado: evento com referência ao fechamento (R12.15), `PHASE_CHANGE` na Reabertura (R12.5),
 * plano devolvido a rascunho por comando próprio (D-44; `updateMany` não aceita escrita relacional), Etapa de destino
 * aberta e anterior a GANHO (R12.5), autor da execução com `COMMERCIAL_EDITOR` (R12.17) e `VALUE_ADJUSTED` (R10.7).
 */
import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], data: [] as any[], count: 1, card: {} as Record<string, unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));

const T0 = new Date('2027-03-01T13:00:00.000Z');
const money = (value: string) => ({ toFixed: () => value });
const FASES: Record<string, any> = {
  rd: { id: 'rd', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false, pipeId: 'pipe1' },
  depois: { id: 'depois', name: 'Pós-venda', order: 4, stageType: 'OUTRA', isFinal: false, pipeId: 'pipe1' },
  fim: { id: 'fim', name: 'Arquivado', order: 0, stageType: 'OUTRA', isFinal: true, pipeId: 'pipe1' },
  perdido: { id: 'perdido', name: 'Perdido', order: 2, stageType: 'PERDIDO', isFinal: true, pipeId: 'pipe1' },
  outroFunil: { id: 'outroFunil', name: 'Outro', order: 1, stageType: 'RD', isFinal: false, pipeId: 'pipe2' },
};
const FECHAMENTO = { id: 'e-fechamento', type: 'CLOSED_WON', occurredAt: T0, valueAfter: money('1000.00') };
const GANHO = { id: 'ganho', name: 'Fechado/Ganho', order: 3, stageType: 'GANHO', isFinal: true };

const post = async (rota: 'reopen' | 'cancel' | 'value-adjustment', body: unknown) => {
  const { POST } = rota === 'reopen' ? await import('@/app/api/cards/[id]/reopen/route') : rota === 'cancel' ? await import('@/app/api/cards/[id]/cancel/route') : await import('@/app/api/cards/[id]/value-adjustment/route');
  const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), { params: { id: 'c1' } });
  return { status: r.status, body: (await r.json()) as any };
};

beforeEach(() => {
  vi.clearAllMocks();
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.data = [];
  world.count = 1;
  world.card = { commercialEvents: [FECHAMENTO], projectPlan: { confirmed: true, units: [] }, finalNegotiatedValue: money('1000.00') };
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world.own = {
    'card.findUnique': () => cardFixture({ phaseId: 'ganho', updatedAt: T0, ...world.card }, GANHO),
    'phase.findUnique': ({ where }: any) => FASES[where.id] ?? null,
    'card.updateMany': ({ data }: any) => { world.writes.push('card.updateMany'); world.data.push({ cardUpdate: data }); return { count: world.count }; },
    'commercialEvent.create': ({ data }: any) => { world.writes.push('commercialEvent.create'); world.data.push({ event: data }); return {}; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.data.push({ activity: data }); return {}; },
    'cardProjectPlan.updateMany': ({ data }: any) => { world.writes.push('plan.updateMany'); world.data.push({ plan: data }); return { count: 1 }; },
  };
});
const dado = (chave: string) => world.data.find((item) => item[chave])?.[chave];

describe('POST reopen: gravações', () => {
  it('move para a Etapa escolhida, referencia o fechamento vigente, grava PHASE_CHANGE e devolve o plano a rascunho na mesma transação', async () => {
    const r = await post('reopen', { targetPhaseId: 'rd', justification: 'Cliente pediu revisão.' });
    expect(r.status).toBe(200);
    expect(dado('event')).toMatchObject({ type: 'REOPENED', actorId: 'ass', actorNameSnapshot: 'Pessoa ass', fromPhaseId: 'ganho', toPhaseId: 'rd', justification: 'Cliente pediu revisão.', metadata: { closingEventId: 'e-fechamento' } });
    expect(dado('activity')).toMatchObject({ type: 'PHASE_CHANGE', userId: 'ass', metadata: JSON.stringify({ fromPhaseId: 'ganho', toPhaseId: 'rd' }) });
    expect(dado('activity').description).toBe('Card movido de "Fechado/Ganho" para "Diagnóstico".');
    expect(dado('plan')).toEqual({ confirmed: false, confirmedAt: null, confirmedById: null });
    // `updateMany` não aceita escrita relacional: só colunas do próprio Card.
    expect(Object.keys(dado('cardUpdate')).sort()).toEqual(['cancelledAt', 'phaseId']);
    expect(dado('cardUpdate')).toMatchObject({ phaseId: 'rd', cancelledAt: null });
    expect(world.writes).toEqual(['card.updateMany', 'plan.updateMany', 'commercialEvent.create', 'activity']);
  });

  it('Card cancelado reaberto: limpa cancelledAt e usa o fechamento anterior como referência', async () => {
    world.card = { ...world.card, cancelledAt: new Date('2027-03-02T10:00:00Z'), commercialEvents: [FECHAMENTO, { id: 'e-cancel', type: 'CANCELLED', occurredAt: new Date('2027-03-02T10:00:00Z') }] };
    const r = await post('reopen', { targetPhaseId: 'rd', justification: 'Voltou a negociar.' });
    expect(r.status).toBe(200);
    expect(dado('cardUpdate')).toMatchObject({ phaseId: 'rd', cancelledAt: null });
    expect(dado('event').metadata).toEqual({ closingEventId: 'e-fechamento' });
  });

  it.each([
    ['Etapa posterior a GANHO', 'depois'],
    ['Etapa final', 'fim'],
    ['Etapa PERDIDO', 'perdido'],
    ['Etapa de outro funil', 'outroFunil'],
    ['Etapa inexistente', 'nao-existe'],
  ])('destino inválido (%s) → 400 TARGET_PHASE_INVALID e nada é gravado', async (_nome, id) => {
    const r = await post('reopen', { targetPhaseId: id, justification: 'Voltar.' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('TARGET_PHASE_INVALID');
    expect(world.writes).toEqual([]);
  });

  it('com Projeto aguardando alocação, cancela o Projeto na mesma transação com o autor COMMERCIAL_EDITOR da sessão (R12.17)', async () => {
    world.card = { ...world.card, projects: [{ id: 'p1', status: 'AGUARDANDO_ALOCACAO' }] };
    world.own['project.findFirst'] = () => ({ id: 'p1' });
    const r = await post('reopen', { targetPhaseId: 'rd', justification: 'Voltar.' });
    expect(r.status).toBe(200);
    const { cancelProjectByCommercialReversal } = await import('@/lib/execucao/repository');
    expect(cancelProjectByCommercialReversal).toHaveBeenCalledTimes(1);
    const [, projectId, autor] = vi.mocked(cancelProjectByCommercialReversal).mock.calls[0];
    expect(projectId).toBe('p1');
    expect(autor).toEqual({ id: 'ass', name: 'Pessoa ass', capacity: 'COMMERCIAL_EDITOR', delegatedById: null });
  });

  it('Card legado em GANHO → 409 LEGACY_WON_CARD, sem gravar', async () => {
    world.card = { commercialEvents: [] };
    const r = await post('reopen', { targetPhaseId: 'rd', justification: 'Voltar.' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('LEGACY_WON_CARD');
    expect(world.writes).toEqual([]);
  });
});

describe('POST cancel: gravações', () => {
  it('mantém a Etapa GANHO, marca cancelledAt, referencia o fechamento, devolve o plano a rascunho e não grava PHASE_CHANGE', async () => {
    const r = await post('cancel', { justification: 'Cliente desistiu.' });
    expect(r.status).toBe(200);
    expect(dado('cardUpdate')).toMatchObject({ phaseId: 'ganho' });
    expect(dado('cardUpdate').cancelledAt).toBeInstanceOf(Date);
    expect(Object.keys(dado('cardUpdate')).sort()).toEqual(['cancelledAt', 'phaseId']);
    expect(dado('event')).toMatchObject({ type: 'CANCELLED', actorId: 'ass', fromPhaseId: 'ganho', toPhaseId: 'ganho', justification: 'Cliente desistiu.', metadata: { closingEventId: 'e-fechamento' } });
    expect(dado('plan')).toEqual({ confirmed: false, confirmedAt: null, confirmedById: null });
    expect(world.writes).not.toContain('activity');
    expect(world.writes).not.toContain('card.delete');
  });

  it('cancelar de novo um Card já cancelado responde sucesso sem novo evento', async () => {
    world.card = { ...world.card, cancelledAt: T0, commercialEvents: [FECHAMENTO, { id: 'e-cancel', type: 'CANCELLED', occurredAt: new Date('2027-03-02T10:00:00Z') }] };
    const r = await post('cancel', { justification: 'Repetido.' });
    expect(r.status).toBe(200);
    expect(world.writes).toEqual([]);
  });
});

describe('POST value-adjustment: gravações', () => {
  it('atualiza o valor negociado e grava VALUE_ADJUSTED com valor anterior, novo, justificativa e autor da sessão', async () => {
    const r = await post('value-adjustment', { value: '1200.00', justification: 'Escopo ampliado.' });
    expect(r.status).toBe(200);
    expect((dado('cardUpdate').finalNegotiatedValue as Prisma.Decimal).toFixed(2)).toBe('1200.00');
    expect(Object.keys(dado('cardUpdate'))).toEqual(['finalNegotiatedValue']); // o valor original nunca é tocado (R10.10)
    const evento = dado('event');
    expect(evento).toMatchObject({ type: 'VALUE_ADJUSTED', actorId: 'ass', justification: 'Escopo ampliado.', fromPhaseId: 'ganho', toPhaseId: 'ganho' });
    expect((evento.valueBefore as Prisma.Decimal).toFixed(2)).toBe('1000.00');
    expect((evento.valueAfter as Prisma.Decimal).toFixed(2)).toBe('1200.00');
  });

  it('valor igual ao atual → 422 VALUE_UNCHANGED; Card cancelado → 422 CARD_CANCELLED; sem gravar', async () => {
    expect((await post('value-adjustment', { value: '1000.00', justification: 'Igual.' })).body.code).toBe('VALUE_UNCHANGED');
    world.card = { ...world.card, cancelledAt: T0 };
    const r = await post('value-adjustment', { value: '1100.00', justification: 'Cancelado.' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('CARD_CANCELLED');
    expect(world.writes).toEqual([]);
  });

  it('Card alterado por outra pessoa no meio (updateMany sem linha) → 409 CONCURRENT_MODIFICATION e nenhum evento', async () => {
    world.count = 0;
    const r = await post('value-adjustment', { value: '1200.00', justification: 'Escopo ampliado.' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CONCURRENT_MODIFICATION');
    expect(world.writes).toEqual(['card.updateMany']);
  });
});
