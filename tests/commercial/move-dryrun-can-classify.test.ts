/** D-70: a simulação do move devolve `canClassify`, que orienta a janela de movimentação sobre a leitura do PDF por IA. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  sourceType: 'RD' as string,
  targetType: 'NAO_CLASSIFICADA' as string,
  unit: 'NEGOCIOS',
  writes: [] as string[],
  commercialCalls: 0,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/users', () => ({
  findUserDTO: async () => ({ id: 'u1', name: 'Ana', email: 'a@scitecjr.com', status: 'ATIVO', globalRole: world.unit === 'NEGOCIOS' ? null : 'PRESIDENTE', departmentCode: world.unit === 'NEGOCIOS' ? 'NEGOCIOS' : null, departmentRole: world.unit === 'NEGOCIOS' ? 'ASSESSOR' : null, sectors: [] }),
}));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));
vi.mock('@/lib/prisma', () => {
  const phases = () => [
    { id: 'src', name: 'Origem', order: 0, isFinal: false, stageType: world.sourceType, pipeId: 'pipe', fields: [] },
    { id: 'dst', name: 'Destino livre', order: 1, isFinal: false, stageType: world.targetType, pipeId: 'pipe', fields: [] },
  ];
  const tx: any = {
    card: { findUnique: async () => ({ id: 'c1', phaseId: 'src', phase: { ...phases()[0], pipe: { unit: { code: world.unit } } }, values: [], meetings: [], documentAttachments: [], commercialEvents: [], projects: [], projectPlan: null, createdDirectlyInRp: false }) },
    phase: { findUnique: async ({ where }: any) => phases().find((p) => p.id === where.id) ?? null, findMany: async () => { world.writes.push('phase.findMany'); return phases(); } },
  };
  const prisma: any = {
    ...tx,
    card: {
      findUnique: async () => ({ id: 'c1', title: 't', order: 0, phaseId: 'src', phase: { ...phases()[0], pipe: { unit: { code: world.unit } } }, values: [], meetings: [], documentAttachments: [], commercialEvents: [], projects: [], projectPlan: null, createdDirectlyInRp: false, originalProposalValue: null, finalNegotiatedValue: null }),
      update: async () => { world.writes.push('card.update'); return {}; },
    },
    phase: { ...tx.phase, findMany: async () => phases().map((p) => ({ ...p, fields: [] })) },
    cardAttachment: { findUnique: async () => null },
    commercialEvent: { findMany: async () => [] },
    cardActivity: { create: async () => { world.writes.push('activity'); return {}; } },
    cardFieldValue: { upsert: async () => ({}) },
    field: { findMany: async () => [] },
    $transaction: async (callback: any) => callback({
      ...tx,
      phase: { ...tx.phase, findMany: async () => phases().map((p) => ({ ...p, fields: [] })) },
      card: { ...tx.card, updateMany: async () => { world.writes.push('card.updateMany'); return { count: 1 }; } },
    }),
  };
  return { prisma };
});

async function mover(body: Record<string, unknown> = {}) {
  const { PATCH } = await import('@/app/api/cards/[id]/move/route');
  const res = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: 'dst', ...body }) }), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(() => {
  world.sourceType = 'RD';
  world.targetType = 'NAO_CLASSIFICADA';
  world.unit = 'NEGOCIOS';
  world.writes = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('PATCH /api/cards/[id]/move: canClassify na simulação (D-70)', () => {
  it('Etapa de origem sem classificação no funil de vendas: canClassify true', async () => {
    world.sourceType = 'NAO_CLASSIFICADA';
    const r = await mover({ dryRun: true });
    expect(r.status).toBe(200);
    expect(r.body.canClassify).toBe(true);
    expect(world.writes).toEqual([]);
  });
  it('em funil que não é o de vendas ninguém classifica: canClassify false', async () => {
    world.sourceType = 'NAO_CLASSIFICADA';
    world.unit = 'GENTE';
    const r = await mover({ dryRun: true });
    expect(r.status).toBe(200);
    expect(r.body.canClassify).toBe(false);
  });
});
