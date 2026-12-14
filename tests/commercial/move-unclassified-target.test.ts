/** Fluxo comercial (D-66): Card em etapa classificada não vai para etapa sem classificação; funis operacionais seguem as regras normais. */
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

describe('PATCH /api/cards/[id]/move: destino sem classificação', () => {
  it('etapa classificada → NAO_CLASSIFICADA: 422 UNCLASSIFIED_TARGET_STAGE, nenhuma escrita', async () => {
    const r = await mover();
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: 'UNCLASSIFIED_TARGET_STAGE', targetPhaseId: 'dst', targetPhaseName: 'Destino livre', canClassify: true });
    expect(r.body.error).toMatch(/classifi/i);
    expect(world.writes).toEqual([]);
  });

  it('a simulação (dryRun) também recusa, para a interface orientar', async () => {
    const r = await mover({ dryRun: true });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('UNCLASSIFIED_TARGET_STAGE');
  });

  it('funil comercial: OUTRA (classificada) → NAO_CLASSIFICADA também é bloqueada', async () => {
    world.sourceType = 'OUTRA';
    const r = await mover({ dryRun: true });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('UNCLASSIFIED_TARGET_STAGE');
  });

  it('funil operacional: OUTRA → NAO_CLASSIFICADA é permitida (simulação e movimentação real)', async () => {
    world.unit = 'GENTE';
    world.sourceType = 'OUTRA';
    const dry = await mover({ dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body.code).toBeUndefined();
    const real = await mover();
    expect(real.status).toBe(200);
    expect(world.writes).toContain('card.update');
  });

  it('funil operacional com etapa OUTRA não é tratado como comercial: classificada → NAO_CLASSIFICADA segue livre', async () => {
    world.unit = 'GENTE';
    world.sourceType = 'RD';
    const r = await mover({ dryRun: true });
    expect(r.status).toBe(200);
  });

  it('card legado em funil legado segue livre (caminho legado)', async () => {
    world.sourceType = 'NAO_CLASSIFICADA';
    const r = await mover();
    expect(r.status).toBe(200);
    expect(world.writes).toContain('card.update');
  });

  it('card legado para etapa classificada segue livre', async () => {
    world.sourceType = 'NAO_CLASSIFICADA';
    world.targetType = 'OUTRA';
    const r = await mover({ dryRun: true });
    expect(r.status).toBe(200);
  });
});

describe('moveCommercialCard: defesa no repositório', () => {
  it('recusa destino NAO_CLASSIFICADA com CommercialRepositoryError 422 antes de qualquer gravação', async () => {
    const { moveCommercialCard, CommercialRepositoryError } = await import('@/lib/commercial/repository');
    const error = await moveCommercialCard({ cardId: 'c1', targetPhaseId: 'dst', actor: { id: 'u1', name: 'Ana' } }).catch((e) => e);
    expect(error).toBeInstanceOf(CommercialRepositoryError);
    expect(error).toMatchObject({ code: 'UNCLASSIFIED_TARGET_STAGE', status: 422 });
    expect(world.writes).toEqual([]);
  });

  it('a mensagem muda conforme a pessoa possa ou não classificar', async () => {
    const { moveCommercialCard } = await import('@/lib/commercial/repository');
    const base = { cardId: 'c1', targetPhaseId: 'dst', actor: { id: 'u1', name: 'Ana' } };
    const can = await moveCommercialCard({ ...base, canClassify: true }).catch((e) => e);
    const cannot = await moveCommercialCard({ ...base, canClassify: false }).catch((e) => e);
    expect(can.message).toMatch(/classifique-a no funil/i);
    expect(cannot.message).toMatch(/peça a quem gerencia/i);
  });
});
