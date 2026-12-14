/**
 * Acesso à rota do Plano do Projeto (tarefa 7.17): PATCH só para o titular do Papel_Diretoria_de_Projetos (negado a
 * gerente de Negócios, Presidência e Vice sem o papel); GET para `canViewUnit` da unidade do Card e para o papel;
 * falha fechada 503 `ORG_UNAVAILABLE`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, type PersonaId } from './support/commercial-personas';
import { cardFixture, denialBody } from './support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], saved: [] as any[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('./support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('./support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/commercial/repository', async (orig) => ({
  ...(await orig<typeof import('@/lib/commercial/repository')>()),
  saveProjectPlan: async (input: any) => { world.writes.push('plan'); world.saved.push(input); return { projectPlan: { confirmed: input.confirm, units: input.units } }; },
}));

const P = { id: 'c1' };
const CORPO = { generalDueDate: '2027-01-31', units: [{ unitCode: 'DESIGN', order: 1, plannedSize: 2, dueDate: '2027-01-15' }], confirm: true };
const patch = (body: unknown = CORPO) => import('@/app/api/cards/[id]/project-plan/route').then(({ PATCH }) => PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), { params: P }));
const get = () => import('@/app/api/cards/[id]/project-plan/route').then(({ GET }) => GET(new Request('http://x'), { params: P }));
const entrar = (id: string | null) => { world.session = id; };

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.writes = [];
  world.saved = [];
  world.own = { 'card.findUnique': () => cardFixture() };
});

describe('PATCH /api/cards/[id]/project-plan', () => {
  it('sem sessão → 401; pendente e inativo → 403', async () => {
    expect((await patch()).status).toBe(401);
    for (const id of ['pend', 'inat'] as PersonaId[]) { entrar(id); expect((await patch()).status).toBe(403); }
    expect(world.writes).toEqual([]);
  });

  it('só o titular da Diretoria de Projetos confirma o plano, mesmo sem vínculo com Negócios', async () => {
    entrar('dir');
    const r = await patch();
    expect(r.status).toBe(200);
    expect(world.saved).toHaveLength(1);
    expect(world.saved[0]).toMatchObject({ cardId: 'c1', confirm: true, actorId: 'dir' });
  });

  it.each(['pres', 'vice', 'ger', 'ass', 'outro', 'sem'] as PersonaId[])('%s (sem o papel) → 403 sem dados do Card e sem gravar', async (id) => {
    entrar(id);
    const r = await patch();
    expect(r.status).toBe(403);
    const { text, json } = await denialBody(r);
    expect(Object.keys(json)).toEqual(['error']);
    expect(text).not.toContain('SEGREDO');
    expect(world.writes).toEqual([]);
  });

  it('o autor vem da sessão: id forjado no corpo é recusado (400) e nada é gravado', async () => {
    entrar('dir');
    const r = await patch({ ...CORPO, actorId: 'pres', confirmedById: 'pres' });
    expect(r.status).toBe(400);
    expect(world.writes).toEqual([]);
  });

  it('hierarquia indisponível → 503 para todos, inclusive Presidência, Vice e o titular do papel', async () => {
    world.orgDown = true;
    for (const id of ['pres', 'vice', 'dir', 'ger', 'outro'] as PersonaId[]) {
      entrar(id);
      const r = await patch();
      expect(r.status).toBe(503);
      expect(await r.text()).not.toContain('SEGREDO');
    }
    expect(world.writes).toEqual([]);
  });

  it('Card inexistente → 404', async () => {
    world.own['card.findUnique'] = () => null;
    entrar('dir');
    expect((await patch()).status).toBe(404);
  });
});

describe('GET /api/cards/[id]/project-plan', () => {
  it('sem sessão → 401; pendente e inativo → 403', async () => {
    expect((await get()).status).toBe(401);
    for (const id of ['pend', 'inat'] as PersonaId[]) { entrar(id); expect((await get()).status).toBe(403); }
  });

  it.each(['pres', 'vice', 'ger', 'ass', 'dir'] as PersonaId[])('%s lê o plano (membro da unidade, global ou Diretoria)', async (id) => {
    entrar(id);
    const r = await get();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ plan: null });
  });

  it.each(['outro', 'sem'] as PersonaId[])('%s (outra unidade / sem vínculo) → 403 sem corpo do Card', async (id) => {
    entrar(id);
    const r = await get();
    expect(r.status).toBe(403);
    const { text, json } = await denialBody(r);
    expect(Object.keys(json)).toEqual(['error']);
    expect(text).not.toContain('SEGREDO');
  });

  it('hierarquia indisponível → 503 para todos', async () => {
    world.orgDown = true;
    for (const id of ['pres', 'vice', 'dir', 'ass'] as PersonaId[]) { entrar(id); expect((await get()).status).toBe(503); }
  });
});
