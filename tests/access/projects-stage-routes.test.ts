/**
 * Rotas de etapa de projeto (tarefa 7.2): 401, 403, 404, 409, 422, 400 e 503, com corpo só { error, code }.
 * Offline: sessão e usuários simulados; o serviço real roda sobre as dependências em memória de
 * `tests/execucao/support/fake-service-deps.ts` (sem Prisma, sem banco).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  session: null as null | { id: string },
  pessoas: {} as Record<string, any>,
  deps: null as any,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: world.session } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return { ...real, findUserDTO: async (id: string) => world.pessoas[id] ?? null };
});
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/execucao/service', async (orig) => {
  const real = await orig<typeof import('@/lib/execucao/service')>();
  return { ...real, createDefaultDeps: () => world.deps };
});

import { POST as team } from '@/app/api/projects/[id]/stages/[stageId]/team/route';
import { POST as start } from '@/app/api/projects/[id]/stages/[stageId]/start/route';
import { POST as complete } from '@/app/api/projects/[id]/stages/[stageId]/complete/route';
import { POST as reopen } from '@/app/api/projects/[id]/stages/[stageId]/reopen/route';
import { ExecucaoError } from '@/lib/execucao/repository';
import { OrgUnavailableError } from '@/lib/org/errors';
import { emptyOrg, makeActor, makeFakeServiceDeps } from '../execucao/support/fake-service-deps';

type Fake = ReturnType<typeof makeFakeServiceDeps>;
let fake: Fake;

const gerente = emptyOrg({ managedUnits: ['MIDIAS'] });
const diretoria = emptyOrg({ projectAuthority: true });

function montar(partial: Parameters<typeof makeFakeServiceDeps>[0] = {}) {
  fake = makeFakeServiceDeps(partial);
  world.deps = fake.deps;
}
const entrar = (id: string | null) => {
  world.session = id ? { id } : null;
};

const chamar = (
  rota: (req: Request, ctx: { params: any }) => Promise<Response>,
  corpo?: unknown,
  params = { id: 'p1', stageId: 's1' },
) =>
  rota(
    new Request('http://x', {
      method: 'POST',
      body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    }),
    { params },
  );

beforeEach(() => {
  world.session = null;
  world.pessoas = {
    g1: makeActor('g1'),
    outro: makeActor('outro'),
    dir: makeActor('dir'),
    pend: makeActor('pend', { status: 'PENDENTE' }),
    inat: makeActor('inat', { status: 'INATIVO' }),
  };
  montar({
    orgs: { g1: gerente, dir: diretoria },
    authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } as any },
  });
});

const rotasDeGerencia = [
  ['team', team, { userIds: ['m1'] }],
  ['start', start, undefined],
  ['complete', complete, { note: 'Entregue.' }],
] as const;

describe.each(rotasDeGerencia)('POST .../%s', (_nome, rota, corpo) => {
  it('sem sessão → 401; pendente e inativo → 403; nada é gravado', async () => {
    expect((await chamar(rota, corpo)).status).toBe(401);
    for (const id of ['pend', 'inat']) {
      entrar(id);
      expect((await chamar(rota, corpo)).status).toBe(403);
    }
    expect(fake.calls).toHaveLength(0);
  });

  it('gerente da unidade da etapa age, com o autor da sessão', async () => {
    entrar('g1');
    const res = await chamar(rota, corpo);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].who).toMatchObject({ id: 'g1', capacity: 'OFFICIAL' });
  });

  it('quem não gerencia a unidade → 403 só com { error }; etapa de outro projeto → 404', async () => {
    entrar('outro');
    const res = await chamar(rota, corpo);
    expect(res.status).toBe(403);
    expect(Object.keys(await res.json())).toEqual(['error']);
    entrar('g1');
    expect((await chamar(rota, corpo, { id: 'p2', stageId: 's1' })).status).toBe(404);
    expect(fake.calls).toHaveLength(0);
  });

  it('unidade sem ninguém para agir → 409 NO_MANAGER_AVAILABLE com a unidade', async () => {
    montar({ authorities: { MIDIAS: { status: 'UNMANAGED' } as any } });
    entrar('outro');
    const res = await chamar(rota, corpo);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'NO_MANAGER_AVAILABLE',
      code: 'NO_MANAGER_AVAILABLE',
      unit: { code: 'MIDIAS', name: 'Mídias' },
    });
  });

  it('regra de sequência do repositório → 422 com mensagem em português e code', async () => {
    entrar('g1');
    fake.failWith(new ExecucaoError('STAGE_NOT_ACTIVE', 'A etapa não está em andamento.'));
    const res = await chamar(rota, corpo);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'A etapa não está em andamento.', code: 'STAGE_NOT_ACTIVE' });
  });

  it('concorrência → 409; erro inesperado → 500 genérico sem detalhe', async () => {
    entrar('g1');
    fake.failWith(new ExecucaoError('CONCURRENT_MODIFICATION', 'A etapa mudou. Atualize a tela.'));
    expect((await chamar(rota, corpo)).status).toBe(409);
    fake.failWith(new Error('select * from "ProjectStage" violou constraint'));
    const res = await chamar(rota, corpo);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Erro interno do servidor.' });
  });

  it('hierarquia indisponível → 503 só com { error }, inclusive para Presidente', async () => {
    montar({ orgFails: true });
    world.pessoas.pres = makeActor('pres', { globalRole: 'PRESIDENTE' });
    entrar('pres');
    const res = await chamar(rota, corpo);
    expect(res.status).toBe(503);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(new OrgUnavailableError().message).toBeTruthy();
  });
});

describe('POST .../team: entrada', () => {
  it('sem userIds, tipo errado ou campo extra (autor, papel) → 400 INVALID_INPUT sem detalhes do zod', async () => {
    entrar('g1');
    for (const corpo of [{}, { userIds: 'm1' }, { userIds: [''] }, { userIds: ['m1'], actorId: 'x' }, { userIds: ['m1'], role: 'GERENTE' }]) {
      const res = await chamar(team, corpo);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(['code', 'error']);
      expect(body.code).toBe('INVALID_INPUT');
    }
    expect(fake.calls).toHaveLength(0);
  });

  it('JSON inválido → 400; ids repetidos são unificados', async () => {
    entrar('g1');
    expect((await chamar(team, '{quebrado')).status).toBe(400);
    await chamar(team, { userIds: ['m1', 'm1', 'm2'] });
    expect(fake.calls[0].args).toEqual(['s1', ['m1', 'm2']]);
  });

  it('pessoa fora da equipe elegível (regra do repositório) → 422', async () => {
    entrar('g1');
    fake.failWith(new ExecucaoError('MEMBER_NOT_ACTIVE', 'Todas as pessoas da equipe precisam ser membros ativos.'));
    expect((await chamar(team, { userIds: ['x'] })).status).toBe(422);
  });
});

describe('POST .../complete: nota e link', () => {
  it.each([[''], ['   '], ['\n\t ']])('nota em branco %j → 400 BLANK_REQUIRED_TEXT', async (note) => {
    entrar('g1');
    const res = await chamar(complete, { note });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Preencha a nota de conclusão da etapa.', code: 'BLANK_REQUIRED_TEXT' });
    expect(fake.calls).toHaveLength(0);
  });

  it('sem nota ou nota não textual → 400; mais de 1.000 caracteres → 400; exatamente 1.000 passa', async () => {
    entrar('g1');
    expect((await chamar(complete, {})).status).toBe(400);
    expect((await chamar(complete, { note: 7 })).status).toBe(400);
    expect((await chamar(complete, { note: 'a'.repeat(1001) })).status).toBe(400);
    expect((await chamar(complete, { note: 'a'.repeat(1000) })).status).toBe(200);
  });

  it('o limite conta o texto sem espaços nas pontas; a nota é guardada aparada; link vazio vira null', async () => {
    entrar('g1');
    expect((await chamar(complete, { note: `  ${'a'.repeat(1000)}  `, link: '  ' })).status).toBe(200);
    expect(fake.calls[0].args).toEqual(['s1', 'a'.repeat(1000), null]);
  });

  it('link que não é http(s) → 400; link válido é repassado', async () => {
    entrar('g1');
    for (const link of ['javascript:alert(1)', 'ftp://x.com/a', 'não é link']) {
      expect((await chamar(complete, { note: 'ok', link })).status).toBe(400);
    }
    expect((await chamar(complete, { note: 'ok', link: 'https://drive.example.com/a' })).status).toBe(200);
    expect(fake.calls[0].args[2]).toBe('https://drive.example.com/a');
  });
});

describe('POST .../reopen', () => {
  it('sem sessão → 401; pendente → 403', async () => {
    expect((await chamar(reopen, { justification: 'ajuste' })).status).toBe(401);
    entrar('pend');
    expect((await chamar(reopen, { justification: 'ajuste' })).status).toBe(403);
  });

  it('só a Diretoria de Projetos: gerente da unidade → 403 (mesmo com a unidade sem gerente)', async () => {
    montar({ orgs: { g1: gerente }, authorities: { MIDIAS: { status: 'UNMANAGED' } as any } });
    entrar('g1');
    const res = await chamar(reopen, { justification: 'ajuste' });
    expect(res.status).toBe(403);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(fake.calls).toHaveLength(0);
  });

  it('Diretoria reabre com a justificativa aparada e o autor da sessão', async () => {
    entrar('dir');
    const res = await chamar(reopen, { justification: '  Faltou o anexo.  ' });
    expect(res.status).toBe(200);
    expect(fake.calls[0].args).toEqual(['p1', 's1', 'Faltou o anexo.']);
    expect(fake.calls[0].who).toMatchObject({ id: 'dir' });
  });

  it.each([[''], ['   ']])('justificativa em branco %j → 400 BLANK_REQUIRED_TEXT', async (justification) => {
    entrar('dir');
    const res = await chamar(reopen, { justification });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('BLANK_REQUIRED_TEXT');
  });

  it('justificativa acima de 1.000 caracteres ou campo extra → 400', async () => {
    entrar('dir');
    expect((await chamar(reopen, { justification: 'a'.repeat(1001) })).status).toBe(400);
    expect((await chamar(reopen, { justification: 'ok', actorId: 'x' })).status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  it('só a última etapa concluída → 422; etapa de outro projeto → 404', async () => {
    entrar('dir');
    fake.failWith(new ExecucaoError('NOT_LAST_COMPLETED_STAGE', 'Só a última etapa concluída pode ser reaberta.'));
    const res = await chamar(reopen, { justification: 'ajuste' });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe('NOT_LAST_COMPLETED_STAGE');
    fake.clearFailure();
    expect((await chamar(reopen, { justification: 'ajuste' }, { id: 'p2', stageId: 's1' })).status).toBe(404);
  });

  it('hierarquia indisponível → 503', async () => {
    montar({ orgFails: true });
    entrar('dir');
    expect((await chamar(reopen, { justification: 'ajuste' })).status).toBe(503);
  });
});
