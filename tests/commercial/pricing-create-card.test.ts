/**
 * Fluxo comercial / 7.11 — precificação cria Card: Etapa RP por tipo, createdDirectlyInRp, GANHO recusado.
 * Offline: sessão, usuário e Prisma simulados (padrão de tests/access/matrix.test.ts).
 *
 * Requisitos: 1.8 (tipo em vez de nome nas Etapas classificadas), 3.11 (recusa GANHO, mantém RP).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Phase = { id: string; name: string; order: number; stageType: string; isFinal: boolean; fields: { id: string; name: string }[] };

const world = vi.hoisted(() => ({
  session: 'u1' as string | null,
  user: null as any,
  phases: [] as any[],
  writes: [] as string[],
  cardData: null as any,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return { ...real, findUserDTO: async () => world.user };
});
vi.mock('@/lib/prisma', () => {
  const WRITE = /^(create|createMany|update|updateMany|upsert|delete|deleteMany)$/;
  const F: Record<string, (args: any) => unknown> = {
    'pipe.findFirst': () => ({ id: 'pipe1', name: 'Funil de Vendas', phases: world.phases }),
    'user.findUnique': () => ({ status: 'ATIVO' }),
  };
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method: string) => async (args: any) => {
          const key = `${name}.${method}`;
          if (WRITE.test(method)) {
            world.writes.push(key);
            if (key === 'card.create') world.cardData = args.data;
            return { id: `novo-${name}`, ...(args?.data ?? {}) };
          }
          return F[key] ? F[key](args) : null;
        },
      },
    );
  const root: Record<string, unknown> = { $transaction: async (fn: any) => fn(prisma) };
  const prisma: any = new Proxy(root, { get: (t, p: string) => (p in t ? t[p] : model(p)) });
  return { prisma };
});

const person = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: id, email: `${id}@scitecjr.com`, avatar: null, cargo: null,
  status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], ...over,
});

const phase = (order: number, name: string, stageType: string, isFinal = false): Phase => ({
  id: `ph${order}`, name, order, stageType, isFinal,
  fields: [{ id: `f-comp-${order}`, name: 'company_name' }, { id: `f-val-${order}`, name: 'proposal_value' }],
});

const BODY = {
  createCard: true,
  projeto: { cliente: 'Acme', nome_projeto: 'Site' },
  servicos: [{ cargo: 'Designer UX/UI', horas: 10 }],
};

async function post(body: unknown = BODY) {
  const { POST } = await import('@/app/api/tools/pricing/route');
  const res = await (POST as any)(
    new Request('http://x/api/tools/pricing', { method: 'POST', body: JSON.stringify(body) }),
    { params: {} },
  );
  return { status: res.status as number, json: await res.json() };
}

beforeEach(() => {
  world.session = 'u1';
  world.user = person('u1', { globalRole: 'PRESIDENTE' });
  world.writes = [];
  world.cardData = null;
  world.phases = [];
});

describe('POST /api/tools/pricing com createCard', () => {
  it('cria o Card na Etapa RP (por tipo, mesmo com nome diferente) e marca createdDirectlyInRp', async () => {
    world.phases = [
      phase(0, 'Reunião marcada', 'REUNIAO_MARCADA'),
      phase(1, 'Orçamento enviado', 'RP'),
      phase(2, 'Proposta aceita', 'GANHO', true),
    ];
    const { status } = await post();
    expect(status).toBe(200);
    expect(world.cardData.phaseId).toBe('ph1');
    expect(world.cardData.createdDirectlyInRp).toBe(true);
    expect(world.writes).toEqual(expect.arrayContaining(['card.create', 'pricingProposal.create']));
  });

  it('funil NAO_CLASSIFICADA mantém o comportamento atual (nome "proposta"; createdDirectlyInRp=false)', async () => {
    world.phases = [
      phase(0, 'Reunião marcada', 'NAO_CLASSIFICADA'),
      phase(1, 'Proposta', 'NAO_CLASSIFICADA'),
      phase(2, 'Ganho', 'NAO_CLASSIFICADA', true),
    ];
    const { status } = await post();
    expect(status).toBe(200);
    expect(world.cardData.phaseId).toBe('ph1');
    expect(world.cardData.createdDirectlyInRp).toBe(false);
  });

  it('funil NAO_CLASSIFICADA sem "proposta" no nome cai na primeira Etapa', async () => {
    world.phases = [phase(0, 'Contato', 'NAO_CLASSIFICADA'), phase(1, 'Fechado', 'NAO_CLASSIFICADA', true)];
    await post();
    expect(world.cardData.phaseId).toBe('ph0');
  });

  it('funil classificado SEM RP: 422 NO_RP_STAGE antes de qualquer gravação (nem a proposta)', async () => {
    world.phases = [
      phase(0, 'Reunião marcada', 'REUNIAO_MARCADA'),
      phase(1, 'Proposta aceita', 'GANHO', true),
    ];
    const { status, json } = await post();
    expect(status).toBe(422);
    expect(json.code).toBe('NO_RP_STAGE');
    expect(json.error).toMatch(/Etapa RP/);
    expect(world.writes).toEqual([]);
  });

  it('funil classificado sem RP e só GANHO/PERDIDO: também 422 sem gravação', async () => {
    world.phases = [phase(0, 'Fechado', 'GANHO', true), phase(1, 'Perdido', 'PERDIDO', true)];
    const { status, json } = await post();
    expect(status).toBe(422);
    expect(json.code).toBe('NO_RP_STAGE');
    expect(world.writes).toEqual([]);
  });

  it('saveOnly grava só a precificação, sem Card, mesmo em funil classificado sem RP', async () => {
    world.phases = [phase(0, 'Reunião marcada', 'REUNIAO_MARCADA'), phase(1, 'Ganho', 'GANHO', true)];
    const { status, json } = await post({ ...BODY, createCard: false, saveOnly: true });
    expect(status).toBe(200);
    expect(json.card).toBeNull();
    expect(world.writes).toEqual(['pricingProposal.create']);
  });

  it('legado NAO_CLASSIFICADA: Etapa "Ganho"/final na primeira posição continua aceitando criação direta', async () => {
    world.phases = [phase(0, 'Ganho', 'NAO_CLASSIFICADA', true), phase(1, 'Contato', 'NAO_CLASSIFICADA')];
    const { status } = await post();
    expect(status).toBe(200);
    expect(world.cardData.phaseId).toBe('ph0');
    expect(world.cardData.createdDirectlyInRp).toBe(false);
  });

  it('funil misto COM RP: cria na RP por tipo', async () => {
    world.phases = [phase(0, 'Contato', 'NAO_CLASSIFICADA'), phase(1, 'Orçamento', 'RP'), phase(2, 'Ganho', 'NAO_CLASSIFICADA', true)];
    const { status } = await post();
    expect(status).toBe(200);
    expect(world.cardData.phaseId).toBe('ph1');
    expect(world.cardData.createdDirectlyInRp).toBe(true);
  });

  it('funil misto SEM RP, com coluna legada "Proposta": 422 NO_RP_STAGE sem gravação (D-64)', async () => {
    world.phases = [phase(0, 'Contato', 'REUNIAO_MARCADA'), phase(1, 'Proposta', 'NAO_CLASSIFICADA'), phase(2, 'Ganho', 'GANHO', true)];
    const { status, json } = await post();
    expect(status).toBe(422);
    expect(json.code).toBe('NO_RP_STAGE');
    expect(world.writes).toEqual([]);
  });
  it('funil misto SEM RP e sem coluna "Proposta": 422 NO_RP_STAGE sem gravação', async () => {
    world.phases = [phase(0, 'Contato', 'NAO_CLASSIFICADA'), phase(1, 'Reunião', 'REUNIAO_MARCADA')];
    const { status, json } = await post();
    expect(status).toBe(422);
    expect(json.code).toBe('NO_RP_STAGE');
    expect(world.writes).toEqual([]);
  });
  it('GANHO classificado na primeira posição de funil misto sem RP: NO_RP_STAGE (RP ausente vem antes), sem gravação', async () => {
    world.phases = [phase(0, 'Fechado', 'GANHO', true), phase(1, 'Contato', 'NAO_CLASSIFICADA')];
    const { status, json } = await post();
    expect(status).toBe(422);
    expect(json.code).toBe('NO_RP_STAGE');
    expect(world.writes).toEqual([]);
  });
  it('funil misto COM RP e coluna legada "Proposta": cria na RP oficial', async () => {
    world.phases = [phase(0, 'Proposta', 'NAO_CLASSIFICADA'), phase(1, 'Orçamento', 'RP')];
    const { status } = await post();
    expect(status).toBe(200);
    expect(world.cardData.phaseId).toBe('ph1');
    expect(world.cardData.createdDirectlyInRp).toBe(true);
  });
  it('saveOnly em funil misto sem RP grava só a proposta', async () => {
    world.phases = [phase(0, 'Proposta', 'NAO_CLASSIFICADA'), phase(1, 'Reunião', 'REUNIAO_MARCADA')];
    const { status } = await post({ ...BODY, createCard: false, saveOnly: true });
    expect(status).toBe(200);
    expect(world.writes).toEqual(['pricingProposal.create']);
  });
  it('PERDIDO não é bloqueado como Etapa alvo (funil legado não classifica; com RP o alvo é a RP)', async () => {
    world.phases = [phase(0, 'Perdido', 'NAO_CLASSIFICADA', true), phase(1, 'Contato', 'NAO_CLASSIFICADA')];
    const { status } = await post();
    expect(status).toBe(200);
    expect(world.cardData.phaseId).toBe('ph0');
  });
  it('parâmetros de Etapa enviados pelo cliente são ignorados (não dá para forçar GANHO)', async () => {
    world.phases = [phase(0, 'Reunião', 'REUNIAO_MARCADA'), phase(1, 'RP', 'RP'), phase(2, 'Ganho', 'GANHO', true)];
    await post({ ...BODY, phaseId: 'ph2', stageType: 'GANHO', targetPhaseId: 'ph2' });
    expect(world.cardData.phaseId).toBe('ph1');
  });

  it('sem funil configurado, ainda salva a proposta sem Card', async () => {
    world.phases = [];
    const { status, json } = await post();
    expect(status).toBe(200);
    expect(json.card).toBeNull();
    expect(world.writes).toEqual(['pricingProposal.create']);
  });
});

describe('acesso (não regride)', () => {
  it('sem sessão: 401, sem gravação', async () => {
    world.session = null;
    world.user = null;
    const { status } = await post();
    expect(status).toBe(401);
    expect(world.writes).toEqual([]);
  });

  it('fora de Negócios: 403, sem gravação', async () => {
    world.user = person('u1', { departmentCode: 'GENTE', departmentRole: 'ASSESSOR' });
    world.phases = [phase(0, 'RP', 'RP')];
    const { status } = await post();
    expect(status).toBe(403);
    expect(world.writes).toEqual([]);
  });
});
