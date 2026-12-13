/**
 * Rotas de conclusão e cancelamento do projeto (tarefa 7.4). Offline: o serviço real roda sobre
 * `tests/execucao/support/fake-service-deps.ts`, com o repositório REAL (e o motor) sobre `FakeProjectDb` e a porta
 * REAL de valor (`commercialCardValueReader`) sobre um `prisma.card.findUnique` simulado que devolve `Decimal`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';

const world = vi.hoisted(() => ({
  session: null as null | { id: string },
  pessoas: {} as Record<string, any>,
  deps: null as any,
  cardValue: undefined as unknown, // o que `card.finalNegotiatedValue` devolve; `undefined` = Card inexistente
}));

vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: world.session } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return { ...real, findUserDTO: async (id: string) => world.pessoas[id] ?? null };
});
vi.mock('@/lib/prisma', () => ({
  prisma: {
    card: {
      findUnique: async () => (world.cardValue === undefined ? null : { finalNegotiatedValue: world.cardValue }),
    },
  },
}));
vi.mock('@/lib/execucao/service', async (orig) => {
  const real = await orig<typeof import('@/lib/execucao/service')>();
  return { ...real, createDefaultDeps: () => world.deps };
});

import { POST as complete } from '@/app/api/projects/[id]/complete/route';
import { POST as cancel } from '@/app/api/projects/[id]/cancel/route';
import { commercialCardValueReader } from '@/lib/commercial/execucao-ports';
import * as realRepo from '@/lib/execucao/repository';
import { emptyOrg, makeActor, makeFakeServiceDeps } from '../execucao/support/fake-service-deps';
import { FakeProjectDb } from '../execucao/support/fake-project-tx';
import { makeProject, makeStage } from '../execucao/support/arb-project';

let fake: ReturnType<typeof makeFakeServiceDeps>;
let db: FakeProjectDb;

const diretoria = emptyOrg({ projectAuthority: true });
const P = { id: 'p1' };

const doneStage = (id: string, order: number) =>
  makeStage({ id, order, unitId: `u${order}`, status: 'CONCLUIDA', actualSize: 1 });

function seed(status: 'EM_ANDAMENTO' | 'CONCLUIDO' | 'CANCELADO' = 'EM_ANDAMENTO', pendingStage = false) {
  db.seedProject(
    makeProject([doneStage('s1', 1), pendingStage ? makeStage({ id: 's2', order: 2, unitId: 'u2' }) : doneStage('s2', 2)], {
      status,
      ...(status === 'CONCLUIDO' ? { completedValue: '10.00' as string } : {}),
    }),
  );
}

function montar(partial: Parameters<typeof makeFakeServiceDeps>[0] = {}) {
  fake = makeFakeServiceDeps(partial);
  // Repositório real de conclusão/cancelamento sobre o "banco" em memória; as chamadas continuam registradas.
  const repo = fake.deps.repo as any;
  const track = (fn: 'completeProject' | 'cancelProjectExecution') => {
    const dublê = repo[fn];
    repo[fn] = (tx: any, d: any, ...rest: any[]) => {
      // o dublê registra a chamada (e lança a falha injetada, se houver)
      return dublê(tx, d, ...rest).then(() =>
        fn === 'completeProject'
          ? (realRepo.completeProject as any)(db.tx(), d, ...rest)
          : (realRepo.cancelProjectExecution as any)(db.tx(), d, ...rest),
      );
    };
  };
  track('completeProject');
  track('cancelProjectExecution');
  world.deps = { ...fake.deps, ports: { ...fake.deps.ports, values: commercialCardValueReader } };
}

const entrar = (id: string | null) => {
  world.session = id ? { id } : null;
};

type Rota = (req: Request, ctx: { params: any }) => Promise<Response>;
const chamar = (rota: Rota, corpo: unknown, params: Record<string, string> = P) =>
  rota(
    new Request('http://x', {
      method: 'POST',
      body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    }),
    { params },
  );

const ENTREGA = { note: 'Entrega final.' };

beforeEach(() => {
  db = new FakeProjectDb();
  world.session = null;
  world.cardValue = new Prisma.Decimal('1500');
  world.pessoas = {
    dir: makeActor('dir'),
    pres: makeActor('pres', { globalRole: 'PRESIDENTE' }),
    vice: makeActor('vice', { globalRole: 'VICE_PRESIDENTE' }),
    g1: makeActor('g1'),
    pend: makeActor('pend', { status: 'PENDENTE' }),
    inat: makeActor('inat', { status: 'INATIVO' }),
  };
  montar({
    orgs: { dir: diretoria, g1: emptyOrg({ managedUnits: ['MIDIAS'] }) },
    authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } as any },
  });
  seed();
});

describe.each([
  ['complete', complete, ENTREGA],
  ['cancel', cancel, { reason: 'Cliente desistiu.' }],
] as const)('POST /%s: permissões', (_n, rota, corpo) => {
  it('sem sessão → 401; pendente e inativo → 403', async () => {
    expect((await chamar(rota, corpo)).status).toBe(401);
    for (const id of ['pend', 'inat']) {
      entrar(id);
      expect((await chamar(rota, corpo)).status).toBe(403);
    }
    expect(db.projects[0].status).toBe('EM_ANDAMENTO');
  });

  it('só a Diretoria: gerente, Presidência e Vice (só leitura) → 403 sem detalhes, sem gravar nada', async () => {
    for (const id of ['g1', 'pres', 'vice']) {
      entrar(id);
      const res = await chamar(rota, corpo);
      expect(res.status).toBe(403);
      expect(Object.keys(await res.json())).toEqual(['error']);
    }
    expect(fake.calls).toHaveLength(0);
    expect(db.projects[0].status).toBe('EM_ANDAMENTO');
    expect(db.events).toEqual([]);
  });

  it('projeto inexistente → 404; hierarquia indisponível → 503 só com { error } para qualquer pessoa', async () => {
    entrar('dir');
    expect((await chamar(rota, corpo, { id: 'nao-existe' })).status).toBe(404);
    montar({ orgFails: true });
    for (const id of ['dir', 'pres']) {
      entrar(id);
      const res = await chamar(rota, corpo);
      expect(res.status).toBe(503);
      expect(Object.keys(await res.json())).toEqual(['error']);
    }
    expect(db.projects[0].status).toBe('EM_ANDAMENTO');
  });
});

describe('POST /complete', () => {
  it('Diretoria conclui, congela o valor lido do Card, grava o autor da sessão e remove a equipe', async () => {
    entrar('dir');
    const res = await chamar(complete, { note: '  Tudo entregue.  ', link: 'https://exemplo.com/entrega' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(db.projects[0]).toMatchObject({
      status: 'CONCLUIDO',
      completedValue: '1500.00',
      completedById: 'dir',
      completionNote: 'Tudo entregue.',
      completionLink: 'https://exemplo.com/entrega',
    });
    expect(db.events.map((e) => e.type)).toEqual(['PROJECT_COMPLETED']);
  });

  it('alterar o valor do Card depois da conclusão não muda o valor congelado (repetição é idempotente)', async () => {
    entrar('dir');
    await chamar(complete, ENTREGA);
    // o dublê grava o texto; o banco real devolve Decimal ao reler
    const congelado = db.projects[0].completedValue as string;
    db.projects[0].completedValue = { toFixed: () => congelado };
    world.cardValue = new Prisma.Decimal('9999');
    const again = await chamar(complete, ENTREGA);
    expect(again.status).toBe(200);
    expect(congelado).toBe('1500.00');
    expect(db.projects[0].completedValue.toFixed()).toBe('1500.00');
    expect(db.events).toHaveLength(1);
  });

  it.each([
    ['0', new Prisma.Decimal(0)],
    ['0.0', new Prisma.Decimal('0.0')],
    ['0.00', new Prisma.Decimal('0.00')],
  ])('valor final zero (%s) é válido e fica congelado como 0.00', async (_n, valor) => {
    world.cardValue = valor;
    entrar('dir');
    const res = await chamar(complete, ENTREGA);
    expect(res.status).toBe(200);
    expect(db.projects[0]).toMatchObject({ status: 'CONCLUIDO', completedValue: '0.00' });
  });

  it.each([
    ['valor nulo no Card', null],
    ['Card inexistente', undefined],
  ])('valor ausente (%s) → 422 FINAL_VALUE_REQUIRED e nada gravado', async (_n, valor) => {
    world.cardValue = valor;
    entrar('dir');
    const res = await chamar(complete, ENTREGA);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.code).toBe('FINAL_VALUE_REQUIRED');
    expect(Object.keys(body).sort()).toEqual(['code', 'error']);
    expect(db.projects[0]).toMatchObject({ status: 'EM_ANDAMENTO', completedValue: null });
    expect(db.events).toEqual([]);
  });

  it('etapa pendente → 422 STAGES_PENDING e nada gravado', async () => {
    db = new FakeProjectDb();
    seed('EM_ANDAMENTO', true);
    entrar('dir');
    const res = await chamar(complete, ENTREGA);
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe('STAGES_PENDING');
    expect(db.projects[0].status).toBe('EM_ANDAMENTO');
    expect(db.events).toEqual([]);
  });

  it('projeto cancelado → 422 e nada gravado', async () => {
    db = new FakeProjectDb();
    seed('CANCELADO');
    entrar('dir');
    const res = await chamar(complete, ENTREGA);
    expect(res.status).toBe(422);
    expect(db.projects[0].status).toBe('CANCELADO');
  });

  it.each([
    ['sem corpo', undefined],
    ['sem nota nem link', {}],
    ['nota e link em branco', { note: '   ', link: '  ' }],
  ])('entrega em branco (%s) → 400 BLANK_REQUIRED_TEXT', async (_n, corpo) => {
    entrar('dir');
    const res = await chamar(complete, corpo);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BLANK_REQUIRED_TEXT');
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    ['valor no corpo', { note: 'x', completedValue: '1.00' }],
    ['autor no corpo', { note: 'x', completedById: 'z' }],
    ['link inválido', { link: 'ftp://x' }],
    ['nota longa', { note: 'a'.repeat(1001) }],
    ['JSON quebrado', '{quebrado'],
  ])('entrada inválida (%s) → 400 e nada gravado', async (_n, corpo) => {
    entrar('dir');
    expect((await chamar(complete, corpo)).status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  it('só o link já basta', async () => {
    entrar('dir');
    expect((await chamar(complete, { link: 'https://exemplo.com' })).status).toBe(200);
    expect(db.projects[0]).toMatchObject({ status: 'CONCLUIDO', completionNote: null });
  });
});

describe('POST /cancel', () => {
  it('Diretoria cancela com justificativa aparada e o autor da sessão', async () => {
    entrar('dir');
    const res = await chamar(cancel, { reason: '  Cliente desistiu.  ' });
    expect(res.status).toBe(200);
    expect(db.projects[0]).toMatchObject({
      status: 'CANCELADO',
      cancelReason: 'Cliente desistiu.',
      cancelledById: 'dir',
      cancelledByReversal: false,
    });
    expect(db.events.map((e) => e.type)).toEqual(['PROJECT_CANCELLED']);
  });

  it('cancelar de novo é idempotente (200, sem novo evento)', async () => {
    entrar('dir');
    await chamar(cancel, { reason: 'x' });
    expect((await chamar(cancel, { reason: 'y' })).status).toBe(200);
    expect(db.events).toHaveLength(1);
    expect(db.projects[0].cancelReason).toBe('x');
  });

  it('projeto concluído → 422 PROJECT_ALREADY_COMPLETED e nada muda', async () => {
    db = new FakeProjectDb();
    seed('CONCLUIDO');
    entrar('dir');
    const res = await chamar(cancel, { reason: 'x' });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe('PROJECT_ALREADY_COMPLETED');
    expect(db.projects[0].status).toBe('CONCLUIDO');
    expect(db.events).toEqual([]);
  });

  it.each([
    ['sem justificativa', {}],
    ['em branco', { reason: '   ' }],
  ])('justificativa %s → 400 BLANK_REQUIRED_TEXT ou INVALID_INPUT', async (_n, corpo) => {
    entrar('dir');
    const res = await chamar(cancel, corpo);
    expect(res.status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  it('justificativa em branco usa BLANK_REQUIRED_TEXT; campo extra e texto longo → 400', async () => {
    entrar('dir');
    expect((await (await chamar(cancel, { reason: '  ' })).json()).code).toBe('BLANK_REQUIRED_TEXT');
    expect((await chamar(cancel, { reason: 'x', cancelledById: 'z' })).status).toBe(400);
    expect((await chamar(cancel, { reason: 'a'.repeat(1001) })).status).toBe(400);
    expect(db.projects[0].status).toBe('EM_ANDAMENTO');
  });
});
