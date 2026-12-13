/** GET /api/cards/[id]/commercial: leitura por canViewCardCommercialDetail (R14.8, D-46), 401, 403 e 503 fail-closed. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const world = vi.hoisted(() => ({ session: null as null | { id: string }, pessoas: {} as Record<string, any>, orgDown: false, opts: [] as any[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: world.session } : null) }));
vi.mock('@/lib/users', () => ({ findUserDTO: async (id: string) => world.pessoas[id] ?? null }));
vi.mock('@/lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/api')>();
  const { OrgUnavailableError } = await import('@/lib/org/errors');
  return {
    ...real,
    withUnitOrg: async (actor: any, _codes: string[], opts: any = {}) => {
      world.opts.push(opts);
      if (world.orgDown) throw new OrgUnavailableError();
      return { ...actor, org: emptyOrg({ projectAuthority: !!(opts.projectAuthority && actor.diretoria) }) };
    },
  };
});
vi.mock('@/lib/prisma', () => ({ prisma: { phase: { findMany: async () => [] }, pricingProposal: { findUnique: async () => null } } }));
vi.mock('@/lib/commercial/repository', () => ({
  loadCommercialCard: async () => ({
    id: 'c1', cancelledAt: null, finalNegotiatedValue: null, projectPlan: null, documentAttachments: [], commercialEvents: [],
    title: 'SEGREDO', phase: { stageType: 'RP', pipe: { unit: { code: 'NEGOCIOS' } } },
  }),
}));
import { emptyOrg } from '../execucao/support/fake-service-deps';
const pessoa = (id: string, over: object = {}) => ({ id, name: id, email: `${id}@scitecjr.com`, status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: 'ASSESSOR', sectors: [], ...over });
const get = async () => {
  const { GET } = await import('@/app/api/cards/[id]/commercial/route');
  const res = await GET(new Request('http://x'), { params: { id: 'c1' } });
  return { status: res.status, text: await res.text() };
};
describe('GET /api/cards/[id]/commercial: autorização', () => {
  beforeEach(() => {
    world.session = null; world.orgDown = false; world.opts = [];
    world.pessoas = {
      dir: pessoa('dir', { departmentCode: 'MIDIAS', diretoria: true }),
      neg: pessoa('neg', { departmentCode: 'NEGOCIOS' }),
      outro: pessoa('outro', { departmentCode: 'MIDIAS' }),
      pres: pessoa('pres', { globalRole: 'PRESIDENTE' }),
    };
  });
  it('diretoria de projetos sem vínculo com a unidade lê; a hierarquia é carregada com projectAuthority', async () => {
    world.session = { id: 'dir' };
    const { status } = await get();
    expect(status).toBe(200);
    expect(world.opts[0]).toMatchObject({ projectAuthority: true });
  });
  it('membro da unidade lê', async () => {
    world.session = { id: 'neg' };
    expect((await get()).status).toBe(200);
  });
  it('membro de outra unidade sem papel de diretoria recebe 403 sem dados do Card', async () => {
    world.session = { id: 'outro' };
    const { status, text } = await get();
    expect(status).toBe(403);
    expect(text).not.toContain('SEGREDO');
    expect(text).not.toContain('events');
  });
  it('sem sessão: 401', async () => {
    expect((await get()).status).toBe(401);
  });
  it('hierarquia indisponível: 503 para todos, inclusive Presidência', async () => {
    world.orgDown = true;
    for (const id of ['dir', 'neg', 'outro', 'pres']) {
      world.session = { id };
      const { status, text } = await get();
      expect(status).toBe(503);
      expect(text).not.toContain('events');
    }
  });
});
