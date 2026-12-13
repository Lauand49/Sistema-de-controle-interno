/** Reabrir/cancelar com Projeto em andamento ou concluído: 422 PROJECT_NOT_REVERSIBLE com o `projectId` que bloqueia (R12.3). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  projects: [] as { id: string; status: string }[],
  writes: [] as string[],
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
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));
vi.mock('@/lib/prisma', () => {
  const closedAt = new Date('2026-01-01T00:00:00Z');
  const card = () => ({
    id: 'c1', phaseId: 'won', cancelledAt: null, createdDirectlyInRp: false, originalProposalValue: null, finalNegotiatedValue: null, updatedAt: closedAt,
    phase: { id: 'won', name: 'Ganho', order: 5, stageType: 'GANHO', pipeId: 'pipe', pipe: { unit: { code: 'NEGOCIOS' } }, fields: [] },
    values: [], meetings: [], documentAttachments: [], projectPlan: null, projects: world.projects,
    commercialEvents: [{ type: 'CLOSED_WON', occurredAt: closedAt, valueAfter: null }],
  });
  const tx: any = {
    card: { findUnique: async () => card(), updateMany: async () => { world.writes.push('card.updateMany'); return { count: 1 }; } },
    phase: { findUnique: async () => ({ id: 'dst', name: 'Diagnóstico', order: 1, stageType: 'OUTRA', pipeId: 'pipe' }) },
    commercialEvent: { create: async () => { world.writes.push('commercialEvent.create'); return {}; } },
    cardActivity: { create: async () => { world.writes.push('cardActivity.create'); return {}; } },
    project: { findFirst: async () => null },
  };
  const prisma: any = {
    card: { findUnique: async () => ({ phase: { pipe: { unit: { code: 'NEGOCIOS' } } } }) },
    $transaction: async (callback: any) => callback(tx),
  };
  return { prisma };
});

async function call(action: 'reopen' | 'cancel') {
  const route = action === 'reopen' ? await import('@/app/api/cards/[id]/reopen/route') : await import('@/app/api/cards/[id]/cancel/route');
  const body = action === 'reopen' ? { targetPhaseId: 'dst', justification: 'Cliente voltou.' } : { justification: 'Cliente desistiu.' };
  const res = await route.POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(() => {
  world.projects = [];
  world.writes = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe.each(['reopen', 'cancel'] as const)('POST /api/cards/[id]/%s com Projeto bloqueando', (action) => {
  it.each(['EM_ANDAMENTO', 'CONCLUIDO'])('Projeto %s: 422 com code e projectId, sem gravar nada', async (status) => {
    world.projects = [{ id: 'p9', status }];
    const r = await call(action);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: 'PROJECT_NOT_REVERSIBLE', projectId: 'p9' });
    expect(typeof r.body.error).toBe('string');
    expect(world.writes).toEqual([]);
  });

  it('Projeto aguardando alocação não bloqueia e a resposta não traz projectId', async () => {
    world.projects = [{ id: 'p1', status: 'AGUARDANDO_ALOCACAO' }];
    const r = await call(action);
    expect(r.status).toBe(200);
    expect(r.body.projectId).toBeUndefined();
  });
});
