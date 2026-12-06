/**
 * Rotas de plano, sugestões de prazo e pendências do cliente (tarefa 7.3): 401, 403, 404, 409, 422, 400 e 503,
 * com corpo só { error, code }. Offline: o serviço real roda sobre `tests/execucao/support/fake-service-deps.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  session: null as null | { id: string },
  pessoas: {} as Record<string, any>,
  deps: null as any,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: world.session } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return { ...real, findUserDTO: async (id: string) => world.pessoas[id] ?? null };
});
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/execucao/service', async (orig) => {
  const real = await orig<typeof import('@/lib/execucao/service')>();
  return { ...real, createDefaultDeps: () => world.deps };
});

import { PATCH as plan } from '@/app/api/projects/[id]/plan/route';
import { POST as generalSuggest } from '@/app/api/projects/[id]/deadline-suggestions/route';
import { PATCH as generalDecide } from '@/app/api/projects/[id]/deadline-suggestions/[sid]/route';
import { POST as stageSuggest } from '@/app/api/projects/[id]/stages/[stageId]/deadline-suggestions/route';
import { PATCH as stageDecide } from '@/app/api/projects/[id]/stages/[stageId]/deadline-suggestions/[sid]/route';
import { POST as openPendency } from '@/app/api/projects/[id]/stages/[stageId]/pendencies/route';
import { PATCH as endPendency } from '@/app/api/projects/[id]/stages/[stageId]/pendencies/[pid]/end/route';
import { ExecucaoError } from '@/lib/execucao/repository';
import { emptyOrg, makeActor, makeFakeServiceDeps } from '../execucao/support/fake-service-deps';

type Fake = ReturnType<typeof makeFakeServiceDeps>;
let fake: Fake;

const gerente = emptyOrg({ managedUnits: ['MIDIAS'] });
const diretoria = emptyOrg({ projectAuthority: true });

function montar(partial: Parameters<typeof makeFakeServiceDeps>[0] = {}) {
  fake = makeFakeServiceDeps(partial);
  world.deps = fake.deps;
}
const entrar = (id: string | null) => {
  world.session = id ? { id } : null;
};

type Rota = (req: Request, ctx: { params: any }) => Promise<Response>;
const chamar = (rota: Rota, corpo: unknown, params: Record<string, string>, method = 'POST') =>
  rota(
    new Request('http://x', {
      method,
      body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    }),
    { params },
  );

const P = { id: 'p1' };
const PS = { id: 'p1', stageId: 's1' };
const SG = { id: 'p1', sid: 'sg2' };
const SGS = { id: 'p1', stageId: 's1', sid: 'sg1' };
const PE = { id: 'p1', stageId: 's1', pid: 'pe1' };

beforeEach(() => {
  world.session = null;
  world.pessoas = {
    g1: makeActor('g1'),
    outro: makeActor('outro'),
    dir: makeActor('dir'),
    pend: makeActor('pend', { status: 'PENDENTE' }),
    inat: makeActor('inat', { status: 'INATIVO' }),
  };
  montar({
    orgs: { g1: gerente, dir: diretoria },
    authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } as any },
  });
});

const planoValido = { stages: [{ unitId: 'u1', plannedSize: 2, dueDate: '2026-07-01' }] };

describe('PATCH /plan', () => {
  it('sem sessão → 401; pendente e inativo → 403; só a Diretoria altera (gerente → 403 sem detalhes)', async () => {
    expect((await chamar(plan, planoValido, P, 'PATCH')).status).toBe(401);
    for (const id of ['pend', 'inat']) {
      entrar(id);
      expect((await chamar(plan, planoValido, P, 'PATCH')).status).toBe(403);
    }
    entrar('g1');
    const res = await chamar(plan, planoValido, P, 'PATCH');
    expect(res.status).toBe(403);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(fake.calls).toHaveLength(0);
  });

  it('Diretoria altera com datas em UTC e o autor da sessão', async () => {
    entrar('dir');
    const res = await chamar(
      plan,
      { stages: [{ stageId: 's2', unitId: 'u2', plannedSize: 3, dueDate: '2026-08-15', deliverable: '  Site  ' }, { unitId: 'u1', plannedSize: 1, dueDate: '2026-09-01' }] },
      P,
      'PATCH',
    );
    expect(res.status).toBe(200);
    expect(fake.calls[0].who).toMatchObject({ id: 'dir' });
    expect(fake.calls[0].args[1]).toEqual([
      { stageId: 's2', unitId: 'u2', plannedSize: 3, dueDate: new Date('2026-08-15T00:00:00.000Z'), deliverable: 'Site' },
      { unitId: 'u1', plannedSize: 1, dueDate: new Date('2026-09-01T00:00:00.000Z') },
    ]);
  });

  it('entrega ausente mantém (campo não enviado); enviada vazia limpa (null)', async () => {
    entrar('dir');
    await chamar(plan, { stages: [{ stageId: 's2', unitId: 'u2', plannedSize: 1 }] }, P, 'PATCH');
    await chamar(plan, { stages: [{ stageId: 's2', unitId: 'u2', plannedSize: 1, deliverable: '  ' }] }, P, 'PATCH');
    const [a, b] = fake.calls.map((c) => (c.args[1] as any[])[0]);
    expect('deliverable' in a).toBe(false);
    expect(b.deliverable).toBeNull();
  });

  it.each([
    ['sem stages', {}],
    ['stages não é lista', { stages: 'x' }],
    ['tamanho zero', { stages: [{ unitId: 'u', plannedSize: 0 }] }],
    ['tamanho fracionário', { stages: [{ unitId: 'u', plannedSize: 1.5 }] }],
    ['data inexistente', { stages: [{ unitId: 'u', plannedSize: 1, dueDate: '2026-02-30' }] }],
    ['data em outro formato', { stages: [{ unitId: 'u', plannedSize: 1, dueDate: '01/07/2026' }] }],
    ['campo extra na etapa (ator)', { stages: [{ unitId: 'u', plannedSize: 1, actorId: 'x' }] }],
    ['campo extra no corpo', { stages: [], role: 'GERENTE' }],
  ])('entrada inválida (%s) → 400 INVALID_INPUT só com { error, code }', async (_n, corpo) => {
    entrar('dir');
    const res = await chamar(plan, corpo, P, 'PATCH');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['code', 'error']);
    expect(body.code).toBe('INVALID_INPUT');
    expect(fake.calls).toHaveLength(0);
  });

  it('JSON quebrado → 400; projeto inexistente → 404', async () => {
    entrar('dir');
    expect((await chamar(plan, '{quebrado', P, 'PATCH')).status).toBe(400);
    expect((await chamar(plan, planoValido, { id: 'nao-existe' }, 'PATCH')).status).toBe(404);
  });

  it.each([
    ['STAGE_HAS_HISTORY', 409],
    ['PLAN_LOCKED', 422],
    ['DUPLICATE_UNIT', 422],
    ['EMPTY_PLAN', 422],
    ['PLAN_UNIT_SWAP_UNSUPPORTED', 422],
    ['PROJECT_CLOSED', 422],
  ] as const)('%s → %i com mensagem em português e code', async (code, status) => {
    entrar('dir');
    fake.failWith(new ExecucaoError(code, 'Mensagem em português.'));
    const res = await chamar(plan, planoValido, P, 'PATCH');
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: 'Mensagem em português.', code });
  });

  it('erro inesperado → 500 genérico; hierarquia indisponível → 503 só com { error }', async () => {
    entrar('dir');
    fake.failWith(new Error('select * from "ProjectStage"'));
    const r500 = await chamar(plan, planoValido, P, 'PATCH');
    expect(r500.status).toBe(500);
    expect(await r500.json()).toEqual({ error: 'Erro interno do servidor.' });
    montar({ orgFails: true });
    const r503 = await chamar(plan, planoValido, P, 'PATCH');
    expect(r503.status).toBe(503);
    expect(Object.keys(await r503.json())).toEqual(['error']);
  });
});

describe('POST sugestão de prazo da etapa', () => {
  it('sem sessão → 401; pendente → 403; quem não gerencia → 403; unidade sem gerente → 409', async () => {
    const corpo = { proposedDueDate: '2026-09-01', reason: 'Mais tempo.' };
    expect((await chamar(stageSuggest, corpo, PS)).status).toBe(401);
    entrar('pend');
    expect((await chamar(stageSuggest, corpo, PS)).status).toBe(403);
    entrar('outro');
    expect((await chamar(stageSuggest, corpo, PS)).status).toBe(403);
    montar({ authorities: { MIDIAS: { status: 'UNMANAGED' } as any } });
    const res = await chamar(stageSuggest, corpo, PS);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('NO_MANAGER_AVAILABLE');
    expect(fake.calls).toHaveLength(0);
  });

  it('gerente registra prazo e entrega; texto aparado; vazio vira null', async () => {
    entrar('g1');
    const res = await chamar(stageSuggest, { proposedDueDate: '2026-09-01', proposedDeliverable: '  ', reason: '  Cliente atrasou.  ' }, PS);
    expect(res.status).toBe(200);
    expect(fake.calls[0].args[1]).toEqual({
      stageId: 's1',
      proposedDueDate: new Date('2026-09-01T00:00:00.000Z'),
      proposedDeliverable: null,
      reason: 'Cliente atrasou.',
    });
    expect(fake.calls[0].who).toMatchObject({ id: 'g1' });
  });

  it.each([[''], ['   ']])('motivo em branco %j → 400 BLANK_REQUIRED_TEXT', async (reason) => {
    entrar('g1');
    const res = await chamar(stageSuggest, { proposedDueDate: '2026-09-01', reason }, PS);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BLANK_REQUIRED_TEXT');
  });

  it('sem prazo nem entrega → 422 SUGGESTION_INVALID (regra do repositório); etapa concluída → 422 PLAN_LOCKED; outra etapa → 404', async () => {
    entrar('g1');
    fake.failWith(new ExecucaoError('SUGGESTION_INVALID', 'A sugestão precisa trazer um novo prazo ou uma nova entrega.'));
    expect((await chamar(stageSuggest, { reason: 'x' }, PS)).status).toBe(422);
    fake.failWith(new ExecucaoError('PLAN_LOCKED', 'A etapa já foi concluída.'));
    expect((await chamar(stageSuggest, { reason: 'x', proposedDueDate: '2026-09-01' }, PS)).status).toBe(422);
    fake.clearFailure();
    expect((await chamar(stageSuggest, { reason: 'x', proposedDueDate: '2026-09-01' }, { id: 'p2', stageId: 's1' })).status).toBe(404);
  });

  it('data inválida, motivo ausente ou campo extra → 400', async () => {
    entrar('g1');
    for (const corpo of [
      { reason: 'x', proposedDueDate: 'amanhã' },
      { proposedDueDate: '2026-09-01' },
      { reason: 'x', proposedDueDate: '2026-09-01', suggestedById: 'z' },
    ]) {
      expect((await chamar(stageSuggest, corpo, PS)).status).toBe(400);
    }
    expect(fake.calls).toHaveLength(0);
  });
});

describe('POST sugestão do prazo geral', () => {
  it('gerente de unidade participante registra; quem não gerencia nenhuma → 403', async () => {
    entrar('outro');
    expect((await chamar(generalSuggest, { proposedDueDate: '2026-12-01', reason: 'x' }, P)).status).toBe(403);
    entrar('g1');
    const res = await chamar(generalSuggest, { proposedDueDate: '2026-12-01', reason: 'Escopo cresceu.' }, P);
    expect(res.status).toBe(200);
    expect(fake.calls[0].args[1]).toEqual({
      stageId: null,
      proposedDueDate: new Date('2026-12-01T00:00:00.000Z'),
      reason: 'Escopo cresceu.',
    });
  });

  it('novo prazo é obrigatório e não aceita entrega → 400; motivo em branco → 400 BLANK', async () => {
    entrar('g1');
    expect((await chamar(generalSuggest, { reason: 'x' }, P)).status).toBe(400);
    expect((await chamar(generalSuggest, { reason: 'x', proposedDueDate: '2026-12-01', proposedDeliverable: 'a' }, P)).status).toBe(400);
    const res = await chamar(generalSuggest, { reason: ' ', proposedDueDate: '2026-12-01' }, P);
    expect((await res.json()).code).toBe('BLANK_REQUIRED_TEXT');
    expect(fake.calls).toHaveLength(0);
  });

  it('projeto fechado → 422; sem sessão → 401', async () => {
    expect((await chamar(generalSuggest, { reason: 'x', proposedDueDate: '2026-12-01' }, P)).status).toBe(401);
    entrar('g1');
    fake.failWith(new ExecucaoError('PROJECT_CLOSED', 'O projeto já foi concluído ou cancelado e não aceita esta ação.'));
    expect((await chamar(generalSuggest, { reason: 'x', proposedDueDate: '2026-12-01' }, P)).status).toBe(422);
  });
});

describe.each([
  ['da etapa', stageDecide, SGS],
  ['geral', generalDecide, SG],
] as const)('PATCH decisão da sugestão (%s)', (_n, rota, params) => {
  it('só a Diretoria: gerente → 403 sem detalhes; sem sessão → 401', async () => {
    expect((await chamar(rota, { decision: 'APPROVE' }, params, 'PATCH')).status).toBe(401);
    entrar('g1');
    const res = await chamar(rota, { decision: 'APPROVE' }, params, 'PATCH');
    expect(res.status).toBe(403);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(fake.calls).toHaveLength(0);
  });

  it('aprova (motivo opcional) e recusa com motivo, com o autor da sessão', async () => {
    entrar('dir');
    expect((await chamar(rota, { decision: 'APPROVE' }, params, 'PATCH')).status).toBe(200);
    expect((await chamar(rota, { decision: 'REJECT', reason: '  Sem folga.  ' }, params, 'PATCH')).status).toBe(200);
    expect(fake.calls[0].args[1]).toEqual({ approve: true, reason: null });
    expect(fake.calls[1].args[1]).toEqual({ approve: false, reason: 'Sem folga.' });
    expect(fake.calls[1].who).toMatchObject({ id: 'dir' });
  });

  it.each([[{ decision: 'REJECT' }], [{ decision: 'REJECT', reason: '   ' }]])(
    'recusa sem motivo %j → 400 BLANK_REQUIRED_TEXT',
    async (corpo) => {
      entrar('dir');
      const res = await chamar(rota, corpo, params, 'PATCH');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Preencha o motivo da recusa.', code: 'BLANK_REQUIRED_TEXT' });
      expect(fake.calls).toHaveLength(0);
    },
  );

  it('stageId da URL que não é o da sugestão → 404 só com { error } (igual ao 404 existente) e nada gravado', async () => {
    entrar('dir');
    const errada = rota === stageDecide ? { ...params, stageId: 's2' } : null;
    if (errada) {
      const res = await chamar(rota, { decision: 'APPROVE' }, errada, 'PATCH');
      expect(res.status).toBe(404);
      expect(Object.keys(await res.json())).toEqual(['error']);
      // sugestão geral (stageId null) via rota com etapa também é inconsistência
      const geral = await chamar(rota, { decision: 'APPROVE' }, { ...params, sid: 'sg2' }, 'PATCH');
      expect(geral.status).toBe(404);
      // não-Diretoria também recebe 404 (conferência antes das permissões)
      entrar('g1');
      expect((await chamar(rota, { decision: 'APPROVE' }, errada, 'PATCH')).status).toBe(404);
      expect(fake.calls).toHaveLength(0);
    } else {
      // rota sem etapa: sugestão por etapa e geral continuam funcionando
      expect((await chamar(rota, { decision: 'APPROVE' }, { ...params, sid: 'sg1' }, 'PATCH')).status).toBe(200);
      expect((await chamar(rota, { decision: 'APPROVE' }, params, 'PATCH')).status).toBe(200);
    }
  });

  it('decisão inválida ou campo extra → 400; sugestão de outro projeto → 404; já decidida → 409', async () => {
    entrar('dir');
    expect((await chamar(rota, { decision: 'talvez' }, params, 'PATCH')).status).toBe(400);
    expect((await chamar(rota, {}, params, 'PATCH')).status).toBe(400);
    expect((await chamar(rota, { decision: 'APPROVE', decidedById: 'x' }, params, 'PATCH')).status).toBe(400);
    expect((await chamar(rota, { decision: 'APPROVE' }, { ...params, id: 'p2' }, 'PATCH')).status).toBe(404);
    fake.failWith(new ExecucaoError('SUGGESTION_ALREADY_DECIDED', 'Esta sugestão já foi decidida.'));
    const res = await chamar(rota, { decision: 'APPROVE' }, params, 'PATCH');
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SUGGESTION_ALREADY_DECIDED');
  });
});

describe('POST/PATCH pendência do cliente', () => {
  it('sem sessão → 401; pendente/inativo → 403; quem não gerencia → 403; unidade sem gerente → 409', async () => {
    expect((await chamar(openPendency, { reason: 'x' }, PS)).status).toBe(401);
    for (const id of ['pend', 'inat']) {
      entrar(id);
      expect((await chamar(openPendency, { reason: 'x' }, PS)).status).toBe(403);
      expect((await chamar(endPendency, undefined, PE, 'PATCH')).status).toBe(403);
    }
    entrar('outro');
    const res = await chamar(openPendency, { reason: 'x' }, PS);
    expect(res.status).toBe(403);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect((await chamar(endPendency, undefined, PE, 'PATCH')).status).toBe(403);
    montar({ authorities: { MIDIAS: { status: 'UNMANAGED' } as any } });
    expect((await chamar(openPendency, { reason: 'x' }, PS)).status).toBe(409);
    expect((await chamar(endPendency, undefined, PE, 'PATCH')).status).toBe(409);
    expect(fake.calls).toHaveLength(0);
  });

  it('gerente e Diretoria abrem e encerram, com o autor da sessão e motivo aparado', async () => {
    entrar('g1');
    expect((await chamar(openPendency, { reason: '  Aguardando logo.  ' }, PS)).status).toBe(200);
    expect(fake.calls[0].args).toEqual(['s1', 'Aguardando logo.']);
    expect(fake.calls[0].who).toMatchObject({ id: 'g1', capacity: 'OFFICIAL' });
    expect((await chamar(endPendency, undefined, PE, 'PATCH')).status).toBe(200);
    expect(fake.calls[1]).toMatchObject({ fn: 'endClientPendency', args: ['pe1'] });
    entrar('dir');
    expect((await chamar(openPendency, { reason: 'ok' }, PS)).status).toBe(200);
    expect((await chamar(endPendency, '{}', PE, 'PATCH')).status).toBe(200);
    expect(fake.calls[3].who).toMatchObject({ id: 'dir' });
  });

  it.each([[''], ['   ']])('motivo em branco %j → 400 BLANK_REQUIRED_TEXT', async (reason) => {
    entrar('g1');
    const res = await chamar(openPendency, { reason }, PS);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Preencha o motivo da pendência.', code: 'BLANK_REQUIRED_TEXT' });
  });

  it('encerrar com stageId que não é o da pendência → 404 só com { error } (igual ao 404 existente) e nada gravado', async () => {
    for (const id of ['g1', 'outro', 'dir']) {
      entrar(id);
      const res = await chamar(endPendency, undefined, { ...PE, stageId: 's2' }, 'PATCH');
      expect(res.status).toBe(404);
      expect(Object.keys(await res.json())).toEqual(['error']);
    }
    expect(fake.calls).toHaveLength(0);
    entrar('g1');
    expect((await chamar(endPendency, undefined, PE, 'PATCH')).status).toBe(200);
  });

  it('motivo longo, ausente ou campo extra → 400; encerrar com corpo → 400', async () => {
    entrar('g1');
    expect((await chamar(openPendency, { reason: 'a'.repeat(1001) }, PS)).status).toBe(400);
    expect((await chamar(openPendency, {}, PS)).status).toBe(400);
    expect((await chamar(openPendency, { reason: 'x', startedById: 'z' }, PS)).status).toBe(400);
    expect((await chamar(endPendency, { endedById: 'z' }, PE, 'PATCH')).status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  it('etapa ou pendência de outro projeto → 404; etapa concluída → 422; já encerrada → 409', async () => {
    entrar('g1');
    expect((await chamar(openPendency, { reason: 'x' }, { id: 'p2', stageId: 's1' })).status).toBe(404);
    expect((await chamar(endPendency, undefined, { ...PE, id: 'p2' }, 'PATCH')).status).toBe(404);
    fake.failWith(new ExecucaoError('PLAN_LOCKED', 'A etapa já foi concluída.'));
    expect((await chamar(openPendency, { reason: 'x' }, PS)).status).toBe(422);
    fake.failWith(new ExecucaoError('PENDENCY_NOT_OPEN', 'A pendência já foi encerrada.'));
    const res = await chamar(endPendency, undefined, PE, 'PATCH');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'A pendência já foi encerrada.', code: 'PENDENCY_NOT_OPEN' });
  });

  it('hierarquia indisponível → 503 só com { error }', async () => {
    montar({ orgFails: true });
    entrar('g1');
    for (const res of [await chamar(openPendency, { reason: 'x' }, PS), await chamar(endPendency, undefined, PE, 'PATCH')]) {
      expect(res.status).toBe(503);
      expect(Object.keys(await res.json())).toEqual(['error']);
    }
  });
});
