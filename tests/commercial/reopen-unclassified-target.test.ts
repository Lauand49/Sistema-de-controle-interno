/** D-65: reabrir um Card para etapa NAO_CLASSIFICADA é recusado (422) antes de qualquer gravação. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  targetType: 'NAO_CLASSIFICADA' as string,
  unit: 'NEGOCIOS',
  writes: [] as string[],
  cancelProject: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/users', () => ({
  findUserDTO: async () => ({ id: 'u1', name: 'Ana', email: 'a@scitecjr.com', status: 'ATIVO', globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, sectors: [] }),
}));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: world.cancelProject }));
vi.mock('@/lib/prisma', () => {
  const closedAt = new Date('2026-01-01T00:00:00Z');
  const card = () => ({
    id: 'c1', phaseId: 'won', cancelledAt: null, createdDirectlyInRp: false, originalProposalValue: null, finalNegotiatedValue: null, updatedAt: closedAt,
    phase: { id: 'won', name: 'Ganho', order: 5, stageType: 'GANHO', pipeId: 'pipe', pipe: { unit: { code: world.unit } }, fields: [] },
    values: [], meetings: [], documentAttachments: [], projectPlan: null, projects: [],
    commercialEvents: [{ type: 'CLOSED_WON', occurredAt: closedAt, valueAfter: null }],
  });
  const phases: Record<string, any> = {
    dst: { id: 'dst', name: 'Etapa livre', order: 1, stageType: world.targetType, pipeId: 'pipe' },
  };
  const tx: any = {
    card: {
      findUnique: async () => card(),
      updateMany: async () => { world.writes.push('card.updateMany'); return { count: 1 }; },
    },
    phase: { findUnique: async ({ where }: any) => (where.id === 'dst' ? { ...phases.dst, stageType: world.targetType } : null) },
    commercialEvent: { create: async () => { world.writes.push('commercialEvent.create'); return {}; } },
    cardActivity: { create: async () => { world.writes.push('cardActivity.create'); return {}; } },
    project: { findFirst: async () => { world.writes.push('project.findFirst'); return null; } },
  };
  const prisma: any = {
    card: { findUnique: async () => ({ phase: { pipe: { unit: { code: world.unit } } } }) },
    $transaction: async (callback: any) => callback(tx),
  };
  return { prisma };
});

async function reopen(targetPhaseId = 'dst') {
  const { POST } = await import('@/app/api/cards/[id]/reopen/route');
  const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ targetPhaseId, justification: 'Cliente voltou.' }) }), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(() => {
  world.targetType = 'NAO_CLASSIFICADA';
  world.unit = 'NEGOCIOS';
  world.writes = [];
  world.cancelProject.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('POST /api/cards/[id]/reopen: destino sem classificação', () => {
  it('recusa com 422 UNCLASSIFIED_TARGET_STAGE, sem nenhuma escrita e sem cancelar projeto', async () => {
    const r = await reopen();
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: 'UNCLASSIFIED_TARGET_STAGE', canClassify: true, targetPhaseId: 'dst' });
    expect(r.body.error).toMatch(/Etapa livre/);
    expect(r.body.error).toMatch(/classifique-a no funil/i);
    expect(world.writes).toEqual([]);
    expect(world.cancelProject).not.toHaveBeenCalled();
  });

  it('a mensagem sem permissão de classificar orienta a pedir a quem gerencia o funil', async () => {
    const { reverseCommercialCard } = await import('@/lib/commercial/repository');
    const error = await reverseCommercialCard({ cardId: 'c1', action: 'REOPEN', targetPhaseId: 'dst', justification: 'x', actor: { id: 'u1', name: 'Ana' }, canClassify: false }).catch((e) => e);
    expect(error).toMatchObject({ code: 'UNCLASSIFIED_TARGET_STAGE', status: 422 });
    expect(error.message).toMatch(/peça a quem gerencia/i);
    expect(world.writes).toEqual([]);
  });

  it('destino classificado continua sendo reaberto', async () => {
    world.targetType = 'OUTRA';
    const r = await reopen();
    expect(r.status).toBe(200);
    expect(world.writes).toContain('card.updateMany');
    expect(world.writes).toContain('commercialEvent.create');
  });

  it('outro funil e etapa GANHO seguem recusados como antes', async () => {
    world.targetType = 'GANHO';
    const r = await reopen();
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('TARGET_PHASE_INVALID');
    expect(world.writes).toEqual([]);
  });
});
