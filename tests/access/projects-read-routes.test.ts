/**
 * Rotas de leitura de projeto (tarefa 7.1): 401/403/404, detalhe sem acesso, Presidência/Vice,
 * 503 ORG_UNAVAILABLE e cabeçalhos do PDF. Offline: serviço real com dublês (sem banco).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  session: null as null | { id: string },
  pessoas: {} as Record<string, any>,
  service: null as any,
  pdf: null as null | { fileName: string; sizeBytes: number; data: Uint8Array },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: world.session } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return { ...real, findUserDTO: async (id: string) => world.pessoas[id] ?? null };
});
vi.mock('@/lib/execucao/route-deps', () => ({
  getExecucaoService: () => world.service,
  getProposalPdfFile: async () => world.pdf,
}));

import { GET as listar } from '@/app/api/projects/route';
import { GET as resumo } from '@/app/api/projects/[id]/summary/route';
import { GET as detalhe } from '@/app/api/projects/[id]/route';
import { GET as proposta } from '@/app/api/projects/[id]/proposal/route';
import { createExecucaoService } from '@/lib/execucao/service';
import { canViewProjectDetail } from '@/lib/permissions';
import { emptyOrg, makeActor, makeFakeServiceDeps } from '../execucao/support/fake-service-deps';

const equipeAtiva: string[] = [];

function montar(orgFails = false) {
  const fake = makeFakeServiceDeps({
    orgs: {
      pres: emptyOrg(),
      vice: emptyOrg(),
      ger: emptyOrg({ managedUnits: ['MIDIAS'] }),
      outro: emptyOrg({ managedUnits: ['OUTRA'] }),
    },
    orgFails,
  });
  // Detalhe decidido pela regra real de permissões, com a hierarquia escopada que o serviço carregou.
  fake.deps.repo.getProjectDetail = (async (projectId: string, viewer: any) => {
    const ok = canViewProjectDetail(viewer, {
      participatingUnitCodes: ['MIDIAS', 'GENTE'],
      activeTeamMemberIds: equipeAtiva,
    });
    return { summary: { id: projectId }, detail: ok ? { stages: [], id: projectId } : null };
  }) as never;
  fake.deps.repo.listProjects = (async () => [{ id: 'p1' }]) as never;
  fake.deps.repo.getProjectSummary = (async (id: string) => (id === 'p1' ? { id } : null)) as never;
  world.service = createExecucaoService(fake.deps);
  return fake;
}

const pessoa = (id: string, over: Record<string, unknown> = {}) => makeActor(id, over as never);
const entrar = (id: string | null) => {
  world.session = id ? { id } : null;
};
const ctx = (id = 'p1') => ({ params: { id } });
const req = (path: string) => new Request(`http://x${path}`);

beforeEach(() => {
  world.session = null;
  world.pdf = null;
  equipeAtiva.length = 0;
  world.pessoas = {
    pres: pessoa('pres', { globalRole: 'PRESIDENTE' }),
    vice: pessoa('vice', { globalRole: 'VICE_PRESIDENTE' }),
    ger: pessoa('ger', { departmentCode: 'MIDIAS', departmentRole: 'GERENTE' }),
    outro: pessoa('outro', { departmentCode: 'OUTRA', departmentRole: 'GERENTE' }),
    assessor: pessoa('assessor', { departmentCode: 'NEGOCIOS' }),
    pend: pessoa('pend', { status: 'PENDENTE' }),
    inativo: pessoa('inativo', { status: 'INATIVO' }),
  };
  montar();
});

describe('GET /api/projects e /summary', () => {
  it('sem sessão → 401; pendente e inativo → 403', async () => {
    expect((await listar(req('/api/projects'), { params: {} as never })).status).toBe(401);
    expect((await resumo(req('/'), ctx())).status).toBe(401);
    for (const id of ['pend', 'inativo']) {
      entrar(id);
      expect((await listar(req('/api/projects'), { params: {} as never })).status).toBe(403);
      expect((await resumo(req('/'), ctx())).status).toBe(403);
    }
  });

  it('todo membro ativo lista e vê o resumo; projeto inexistente → 404', async () => {
    entrar('assessor');
    const lista = await listar(req('/api/projects'), { params: {} as never });
    expect(lista.status).toBe(200);
    expect((await lista.json()).projects).toEqual([{ id: 'p1' }]);
    const ok = await resumo(req('/'), ctx());
    expect(ok.status).toBe(200);
    expect((await ok.json()).summary).toEqual({ id: 'p1' });
    expect((await resumo(req('/'), ctx('nao-existe'))).status).toBe(404);
  });
});

describe('GET /api/projects/[id] (detalhe)', () => {
  it('sem sessão → 401; pendente → 403', async () => {
    expect((await detalhe(req('/'), ctx())).status).toBe(401);
    entrar('pend');
    expect((await detalhe(req('/'), ctx())).status).toBe(403);
  });

  it('projeto inexistente → 404', async () => {
    entrar('pres');
    const fake = montar();
    fake.state.projects = {};
    expect((await detalhe(req('/'), ctx('x'))).status).toBe(404);
  });

  it('sem acesso ao detalhe: 403 sem nenhum campo do detalhe nem do resumo', async () => {
    for (const id of ['assessor', 'outro']) {
      entrar(id);
      const res = await detalhe(req('/'), ctx());
      expect(res.status).toBe(403);
      const text = JSON.stringify(await res.json());
      expect(text).not.toMatch(/stages|detail|summary|"id":"p1"/);
    }
  });

  it('Presidente, Vice e gerente de unidade participante leem o detalhe', async () => {
    for (const id of ['pres', 'vice', 'ger']) {
      entrar(id);
      const res = await detalhe(req('/'), ctx());
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      const body = await res.json();
      expect(body.detail.id).toBe('p1');
      expect(body.summary.id).toBe('p1');
    }
  });

  it('membro da equipe ativa lê o detalhe', async () => {
    equipeAtiva.push('assessor');
    entrar('assessor');
    expect((await detalhe(req('/'), ctx())).status).toBe(200);
  });

  it('hierarquia indisponível → 503 para todos, inclusive Presidência e Vice, só { error }', async () => {
    montar(true);
    for (const id of ['pres', 'vice', 'ger']) {
      entrar(id);
      const res = await detalhe(req('/'), ctx());
      expect(res.status).toBe(503);
      expect(Object.keys(await res.json())).toEqual(['error']);
    }
  });
});

describe('GET /api/projects/[id]/proposal', () => {
  const pdf = () => ({ fileName: 'proposta.pdf', sizeBytes: 5, data: new TextEncoder().encode('%PDF-') });

  it('401 sem sessão; 403 sem acesso ao detalhe (mesmo havendo PDF)', async () => {
    world.pdf = pdf();
    expect((await proposta(req('/'), ctx())).status).toBe(401);
    entrar('assessor');
    expect((await proposta(req('/'), ctx())).status).toBe(403);
  });

  it('404 sem PDF; 503 com hierarquia indisponível', async () => {
    entrar('pres');
    expect((await proposta(req('/'), ctx())).status).toBe(404);
    montar(true);
    world.pdf = pdf();
    expect((await proposta(req('/'), ctx())).status).toBe(503);
  });

  it('Presidência baixa o PDF com os cabeçalhos do anexo de card', async () => {
    entrar('pres');
    world.pdf = pdf();
    const res = await proposta(req('/?download=1'), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment/);
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-');
  });
});
