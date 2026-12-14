/**
 * Erros das rotas de plano, valor e reversão (tarefa 7.22): `project-plan`, `value-adjustment`, `reopen` e `cancel`.
 * As rotas e o repositório comercial são os reais (decisões do motor incluídas); o Prisma é simulado e o módulo de
 * execução é substituído por funções vazias, porque o Projeto aqui é só um fato do Card.
 *
 * Divergência registrada: o design cita `PROJECT_COMPLETED` para "ajuste com Projeto CONCLUIDO"; o motor devolve
 * `PROJECT_ALREADY_COMPLETED` (lib/commercial/engine.ts). O teste fixa o código implementado até a decisão do dono.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], planError: null as null | { code: string; message: string; status?: number } }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));
vi.mock('@/lib/commercial/repository', async (orig) => {
  const real = await orig<typeof import('@/lib/commercial/repository')>();
  return {
    ...real,
    saveProjectPlan: async () => {
      if (world.planError) throw new real.CommercialRepositoryError(world.planError.code, world.planError.message, world.planError.status);
      world.writes.push('plan');
      return { projectPlan: { confirmed: true, units: [1] } };
    },
  };
});

const T0 = new Date('2027-03-01T13:00:00Z');
const P = { id: 'c1' };
const post = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) });
const lerCorpo = async (r: Response) => ({ status: r.status, body: (await r.json()) as any });
const planPatch = async (body: unknown) => lerCorpo(await (await import('@/app/api/cards/[id]/project-plan/route')).PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), { params: P }));
const rotas = {
  'value-adjustment': async (body: unknown) => lerCorpo(await (await import('@/app/api/cards/[id]/value-adjustment/route')).POST(post(body), { params: P })),
  reopen: async (body: unknown) => lerCorpo(await (await import('@/app/api/cards/[id]/reopen/route')).POST(post(body), { params: P })),
  cancel: async (body: unknown) => lerCorpo(await (await import('@/app/api/cards/[id]/cancel/route')).POST(post(body), { params: P })),
};
const corpoValido = { 'value-adjustment': { value: '12000.00' }, reopen: { targetPhaseId: 'dst' }, cancel: {} } as const;

const UNIDADE = { unitCode: 'DESIGN', order: 1, plannedSize: 2, dueDate: '2027-04-10' };
const PLANO = { generalDueDate: '2027-05-01', units: [UNIDADE], confirm: true };

function wonCard(projects: { id: string; status: string }[] = [], withClosing = true) {
  world.own['card.findUnique'] = () => cardFixture({
    finalNegotiatedValue: { toFixed: () => '10000.00', toString: () => '10000.00' },
    projects,
    commercialEvents: withClosing ? [{ id: 'e1', type: 'CLOSED_WON', occurredAt: T0, fromPhaseId: 'ph-rp', toPhaseId: 'won', valueBefore: null, valueAfter: null }] : [],
    updatedAt: T0,
  }, { id: 'won', stageType: 'GANHO', name: 'Ganho', isFinal: true, order: 5 });
}

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.planError = null;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world.own = {
    'phase.findUnique': () => ({ id: 'dst', name: 'Diagnóstico', order: 1, stageType: 'RD', pipeId: 'pipe1' }),
    'card.updateMany': () => { world.writes.push('card.updateMany'); return { count: 1 }; },
    'commercialEvent.create': () => { world.writes.push('commercialEvent.create'); return {}; },
    'project.findFirst': () => null,
  };
  wonCard();
});

describe('PATCH project-plan: 400 INVALID_PROJECT_PLAN', () => {
  beforeEach(() => { world.session = 'dir'; });

  it.each([
    ['plano confirmado sem unidades', { ...PLANO, units: [] }],
    ['unidade repetida', { ...PLANO, units: [UNIDADE, { ...UNIDADE, order: 2 }] }],
    ['posição repetida', { ...PLANO, units: [UNIDADE, { ...UNIDADE, unitCode: 'DADOS' }] }],
    ['tamanho da equipe ausente', { ...PLANO, units: [{ ...UNIDADE, plannedSize: undefined }] }],
    ['prazo da unidade ausente', { ...PLANO, units: [{ ...UNIDADE, dueDate: undefined }] }],
  ])('%s → 400 com code, mensagem em português e nada gravado', async (_nome, corpo) => {
    const r = await planPatch(corpo);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('INVALID_PROJECT_PLAN');
    expect(typeof r.body.error).toBe('string');
    expect(world.writes).toEqual([]);
  });

  it('prazo geral ausente na confirmação (checado pelo repositório) → o mesmo contrato: 400 INVALID_PROJECT_PLAN', async () => {
    world.planError = { code: 'PLAN_INCOMPLETE', message: 'Para confirmar, preencha o prazo geral, as unidades, o tamanho da equipe e o prazo de cada etapa.' };
    const r = await planPatch({ ...PLANO, generalDueDate: null });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: 'INVALID_PROJECT_PLAN' });
  });

  it('rascunho sem unidades (confirm: false) é aceito; unidade inexistente repassa o status do repositório', async () => {
    expect((await planPatch({ units: [], confirm: false })).status).toBe(200);
    world.planError = { code: 'UNIT_NOT_FOUND', message: 'Uma ou mais unidades do plano não existem.', status: 400 };
    const r = await planPatch(PLANO);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('UNIT_NOT_FOUND');
  });

  it('plano de Card já fechado → 409 PLAN_LOCKED (código do repositório repassado)', async () => {
    world.planError = { code: 'PLAN_LOCKED', message: 'O plano só pode ser editado antes do fechamento.', status: 409 };
    const r = await planPatch(PLANO);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PLAN_LOCKED');
  });
});

describe.each(Object.keys(rotas) as (keyof typeof rotas)[])('justificativa em %s', (nome) => {
  const chamar = rotas[nome];
  const corpo = (justification: unknown) => ({ ...corpoValido[nome], justification });

  it.each([['vazia', ''], ['só espaços', '  \t\n '], ['ausente', undefined]])('%s → 400 e a ação não roda', async (_n, justification) => {
    const r = await chamar(corpo(justification));
    expect(r.status).toBe(400);
    if (justification !== undefined) expect(r.body.code).toBe('BLANK_REQUIRED_TEXT');
    expect(r.body.error).toMatch(/justificativa/i);
    expect(world.writes).toEqual([]);
  });

  it('acima de 1.000 caracteres → 400 de tamanho (sem BLANK_REQUIRED_TEXT); com 1.000 passa pela validação', async () => {
    const longa = await chamar(corpo('x'.repeat(1_001)));
    expect(longa.status).toBe(400);
    expect(longa.body.code).toBeUndefined();
    expect(longa.body.error).toMatch(/1\.000/);
    expect(world.writes).toEqual([]);
    expect((await chamar(corpo('x'.repeat(1_000)))).status).toBe(200);
  });
});

describe('Projeto bloqueando a reversão ou o ajuste', () => {
  it.each(['EM_ANDAMENTO', 'CONCLUIDO'])('reopen e cancel com Projeto %s → 422 PROJECT_NOT_REVERSIBLE com o projectId, sem gravar', async (status) => {
    wonCard([{ id: 'p9', status }]);
    for (const nome of ['reopen', 'cancel'] as const) {
      const r = await rotas[nome]({ ...corpoValido[nome], justification: 'Motivo.' });
      expect(r.status).toBe(422);
      expect(r.body).toMatchObject({ code: 'PROJECT_NOT_REVERSIBLE', projectId: 'p9' });
    }
    expect(world.writes).toEqual([]);
  });

  it('ajuste com Projeto CONCLUIDO → 422 (código implementado: PROJECT_ALREADY_COMPLETED), sem gravar', async () => {
    wonCard([{ id: 'p9', status: 'CONCLUIDO' }]);
    const r = await rotas['value-adjustment']({ value: '12000.00', justification: 'Renegociação.' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PROJECT_ALREADY_COMPLETED');
    expect(r.body.error).toMatch(/Projeto/);
    expect(world.writes).toEqual([]);
  });

  it('ajuste com Projeto EM_ANDAMENTO ou aguardando alocação é permitido', async () => {
    wonCard([{ id: 'p9', status: 'EM_ANDAMENTO' }]);
    expect((await rotas['value-adjustment']({ value: '12000.00', justification: 'Renegociação.' })).status).toBe(200);
  });

  it('Card em GANHO sem fechamento (legado): reabertura e cancelamento → 409 LEGACY_WON_CARD; ajuste, mesmo sem nenhum evento → 422 LEGACY_WON_CARD (R12.16)', async () => {
    wonCard([], false);
    for (const nome of ['reopen', 'cancel'] as const) {
      const r = await rotas[nome]({ ...corpoValido[nome], justification: 'Motivo.' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('LEGACY_WON_CARD');
    }
    const ajuste = await rotas['value-adjustment']({ value: '12000.00', justification: 'Motivo.' });
    expect(ajuste.status).toBe(422);
    expect(ajuste.body.code).toBe('LEGACY_WON_CARD');
    expect(world.writes).toEqual([]);
  });

  it('Card em GANHO só com RP_CONCLUDED (sem CLOSED_WON): ajuste → 422 LEGACY_WON_CARD', async () => {
    world.own['card.findUnique'] = () => cardFixture({ updatedAt: T0, commercialEvents: [{ id: 'e0', type: 'RP_CONCLUDED', occurredAt: T0, fromPhaseId: null, toPhaseId: null, valueBefore: null, valueAfter: null }] }, { id: 'won', stageType: 'GANHO', name: 'Ganho', isFinal: true, order: 5 });
    const r = await rotas['value-adjustment']({ value: '12000.00', justification: 'Motivo.' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('LEGACY_WON_CARD');
    expect(world.writes).toEqual([]);
  });

  it('Card sem fechamento fora de GANHO: ajuste → 409 CARD_NOT_WON', async () => {
    world.own['card.findUnique'] = () => cardFixture({ updatedAt: T0 });
    const r = await rotas['value-adjustment']({ value: '12000.00', justification: 'Renegociação.' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CARD_NOT_WON');
  });
});
