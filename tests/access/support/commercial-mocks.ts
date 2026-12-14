/**
 * Prisma simulado e fixtures dos testes de ACESSO comerciais. NÃO importe `commercial-personas.ts` daqui: ele carrega
 * `lib/org/load`, que importa `@/lib/prisma`, e este arquivo é usado DENTRO do `vi.mock('@/lib/prisma')` (ciclo).
 */
import type { FakeOrgDb } from '../../execucao/support/fake-org-db';

/** Tabelas lidas pela hierarquia (`lib/org/load.ts`); as demais vêm de `world.own`. */
const ORG_MODELS = ['user', 'unit', 'unitManagerAssignment', 'managerDelegation', 'orgRole', 'orgRoleHolder', 'sectorMember'];

/** Estado compartilhado entre o teste (via `vi.hoisted`) e os mocks. */
export interface PersonaWorld {
  session: string | null;
  fake: FakeOrgDb;
  orgDown: boolean;
  /** Handlers `modelo.metodo` das tabelas de negócio; o que não existir devolve `[]`/`null`. */
  own: Record<string, (args: any) => unknown>;
}

export function userDTOFor(world: Pick<PersonaWorld, 'fake'>, id: string) {
  const u = world.fake.state.users.find((x) => x.id === id);
  if (!u) return null;
  const unit = u.departmentId ? world.fake.state.units.find((x) => x.id === u.departmentId) : null;
  return {
    id: u.id,
    name: `Pessoa ${u.id}`,
    email: `${u.id}@scitecjr.com`,
    avatar: null,
    cargo: null,
    status: u.status,
    globalRole: u.globalRole,
    departmentCode: unit?.code ?? null,
    departmentRole: u.departmentRole,
    sectors: [],
  };
}

export function makePrismaMock(world: PersonaWorld) {
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method: string) => async (args: any) => {
          const handler = world.own[`${name}.${method}`];
          if (handler) return handler(args);
          if (name === 'cardMeeting' && method === 'findMany') {
            const card = await world.own['card.findUnique']?.({ where: { id: args?.where?.cardId }, include: { meetings: true } });
            return (card?.meetings ?? []).filter((meeting: any) => args?.where?.hiddenAt === undefined || meeting.hiddenAt === args.where.hiddenAt);
          }
          if (ORG_MODELS.includes(name)) {
            if (world.orgDown) throw new Error('db down');
            return (world.fake.db as any)[name][method](args);
          }
          // A rota do documento do diagnóstico calcula a próxima `version` do Card (sequência interna).
          if (method === 'aggregate') return { _max: { version: null } };
          return method === 'findMany' ? [] : null;
        },
      },
    );
  const prisma: any = new Proxy({}, {
    get: (_t, p: string) => {
      if (p === '$transaction') {
        return async (cb: any) => {
          const handler = world.own.$transaction;
          return handler ? handler(cb) : cb(prisma);
        };
      }
      if (p === '$queryRaw') return async () => []; // trava da linha do Card (SELECT … FOR UPDATE)
      return model(p);
    },
  });
  return { prisma };
}

/** Card de um funil da unidade de vendas, rico o bastante para todas as rotas de Card. `SEGREDO` prova vazamento. */
export function cardFixture(over: Record<string, unknown> = {}, phaseOver: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    title: 'SEGREDO',
    description: null,
    phaseId: 'ph-rp',
    order: 0,
    cancelledAt: null,
    createdDirectlyInRp: false,
    originalProposalValue: null,
    finalNegotiatedValue: null,
    values: [],
    meetings: [],
    documentAttachments: [],
    commercialEvents: [],
    projectPlan: null,
    projects: [],
    activities: [],
    phase: { id: 'ph-rp', name: 'Proposta', order: 2, stageType: 'RP', isFinal: false, pipeId: 'pipe1', fields: [], pipe: { unit: { code: 'NEGOCIOS' } }, ...phaseOver },
    ...over,
  };
}

/** Corpo de recusa: só `{ error }` (sem dados do Card). */
export async function denialBody(res: Response) {
  const text = await res.text();
  return { text, json: JSON.parse(text) as Record<string, unknown> };
}
