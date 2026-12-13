/** GET /api/cards/[id]/commercial expõe `pricingFinalPrice` (R8.10): string com 2 casas ou null; só informativo. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({ pricing: null as null | { finalPrice: { toFixed: (n: number) => string } }, lookups: [] as any[] }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'neg' } }) }));
vi.mock('@/lib/users', () => ({
  findUserDTO: async () => ({ id: 'neg', name: 'Ana', email: 'a@x', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [] }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    phase: { findMany: async () => [] },
    pricingProposal: { findUnique: async (args: any) => { world.lookups.push(args); return world.pricing; } },
  },
}));
vi.mock('@/lib/commercial/repository', () => ({
  loadCommercialCard: async () => ({
    id: 'c1', cancelledAt: null, finalNegotiatedValue: null, projectPlan: null, documentAttachments: [], commercialEvents: [],
    phase: { stageType: 'RP', pipe: { unit: { code: 'NEGOCIOS' } } },
  }),
}));

const get = async () => {
  const { GET } = await import('@/app/api/cards/[id]/commercial/route');
  const res = await GET(new Request('http://x'), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
};

describe('GET /api/cards/[id]/commercial: pricingFinalPrice', () => {
  beforeEach(() => { world.pricing = null; world.lookups = []; });

  it('devolve o finalPrice da precificação ligada ao Card por cardId, com 2 casas', async () => {
    world.pricing = { finalPrice: { toFixed: (n) => (10000).toFixed(n) } };
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.pricingFinalPrice).toBe('10000.00');
    expect(world.lookups[0].where).toEqual({ cardId: 'c1' });
  });

  it('devolve null sem precificação vinculada', async () => {
    const { body } = await get();
    expect(body.pricingFinalPrice).toBeNull();
  });
});
