/**
 * Serviço de execução com dublês (tarefa 6.4): permissão por unidade, unidade vaga/delegada/sem gerente,
 * mapeamento de erros, etapa pertence ao projeto, autor da sessão, fail-closed da hierarquia.
 * Requisitos 2.9, 3.7, 3.12, 3.14, 4.9, 5.4, 5.9, 6.3, 6.6, 8.5, 8.6.
 */
import { describe, expect, it } from 'vitest';
import { OrgUnavailableError } from '@/lib/org/errors';
import { ExecucaoError, type RepositoryErrorCode } from '@/lib/execucao/repository';
import {
  createExecucaoService,
  ExecucaoServiceError,
  HTTP_BY_CODE,
  mapExecucaoError,
} from '@/lib/execucao/service';
import { emptyOrg, makeActor, makeFakeServiceDeps } from './support/fake-service-deps';

const setup = (partial: Parameters<typeof makeFakeServiceDeps>[0] = {}) => {
  const fake = makeFakeServiceDeps(partial);
  return { ...fake, service: createExecucaoService(fake.deps) };
};

/** Aguarda a rejeição (também de funções síncronas que lançam) e devolve o erro. */
async function rejection(fn: () => unknown): Promise<any> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error('esperava erro, mas a chamada teve sucesso');
}

const manager = (units: string[]) => ({ org: emptyOrg({ managedUnits: units }) });

describe('permissão de gerência da etapa', () => {
  it('gerente oficial da unidade da etapa age; autor e capacidade vêm da sessão', async () => {
    const { service, calls } = setup({ orgs: { g1: manager(['MIDIAS']).org } });
    const actor = makeActor('g1', { name: 'Gerente Um' });

    await service.startStage(actor, 'p1', 's1');

    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe('startStage');
    expect(calls[0].who).toEqual({ id: 'g1', name: 'Gerente Um', capacity: 'OFFICIAL', delegatedById: null });
  });

  it('gerente de OUTRA unidade recebe 403 e nada é gravado', async () => {
    const { service, calls } = setup({
      orgs: { g2: manager(['GENTE']).org },
      authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } },
    });
    const err = await rejection(() => service.startStage(makeActor('g2'), 'p1', 's1'));
    expect(err).toMatchObject({ status: 403 });
    expect(calls).toHaveLength(0);
  });

  it('Presidente sem gerência da unidade não escreve na etapa (403)', async () => {
    const { service } = setup({ authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } } });
    const err = await rejection(() => service.completeStage(makeActor('pres', { globalRole: 'PRESIDENTE' }), 'p1', 's1', { note: 'ok' }));
    expect(err.status).toBe(403);
  });

  it('conta inativa recebe 403 sem consultar a hierarquia', async () => {
    const { service, counters } = setup();
    const err = await rejection(() => service.startStage(makeActor('x', { status: 'INATIVO' }), 'p1', 's1'));
    expect(err.status).toBe(403);
    expect(counters.loadActorOrg).toBe(0);
  });
});

describe('unidade vaga, coberta, delegada e sem ninguém', () => {
  it('unidade UNMANAGED sem permissão -> 409 NO_MANAGER_AVAILABLE com a unidade no corpo', async () => {
    const { service, calls } = setup({ authorities: { MIDIAS: { status: 'UNMANAGED' } } });
    const err = await rejection(() => service.startStage(makeActor('qualquer'), 'p1', 's1'));
    expect(err).toBeInstanceOf(ExecucaoServiceError);
    expect(err.status).toBe(409);
    expect(err.code).toBe('NO_MANAGER_AVAILABLE');
    expect(err.message).toBe('NO_MANAGER_AVAILABLE');
    expect(err.extra).toMatchObject({ code: 'NO_MANAGER_AVAILABLE', unit: { code: 'MIDIAS', name: 'Mídias' } });
    expect(calls).toHaveLength(0);
  });

  it('unidade VACANT sem permissão continua 403 (há quem possa agir)', async () => {
    const { service } = setup({
      authorities: { MIDIAS: { status: 'VACANT', responsibleRole: 'diretoria', responsibleIds: ['r1'], delegateIds: [] } },
    });
    const err = await rejection(() => service.startStage(makeActor('qualquer'), 'p1', 's1'));
    expect(err.status).toBe(403);
  });

  it('cobertura hierárquica age e grava capacity COVERAGE', async () => {
    const { service, calls } = setup({ orgs: { r1: emptyOrg({ coveredUnits: ['MIDIAS'] }) } });
    await service.confirmStageTeam(makeActor('r1'), 'p1', 's1', ['m1']);
    expect(calls[0].who).toMatchObject({ id: 'r1', capacity: 'COVERAGE', delegatedById: null });
  });

  it('delegação age e grava DELEGATION com quem delegou (carregado na hora)', async () => {
    const { service, calls } = setup({
      orgs: { d1: emptyOrg({ delegatedUnits: ['MIDIAS'] }) },
      grantors: { 'MIDIAS:d1': 'r1' },
    });
    await service.completeStage(makeActor('d1'), 'p1', 's1', { note: 'feito' });
    expect(calls[0].who).toMatchObject({ id: 'd1', capacity: 'DELEGATION', delegatedById: 'r1' });
  });

  it('delegação não vale em outra unidade (escopo da ação)', async () => {
    const { service } = setup({ orgs: { d1: emptyOrg({ delegatedUnits: ['GENTE'] }) }, authorities: { MIDIAS: { status: 'UNMANAGED' } } });
    const err = await rejection(() => service.startStage(makeActor('d1'), 'p1', 's1'));
    expect(err.code).toBe('NO_MANAGER_AVAILABLE');
  });
});

describe('hierarquia indisponível (fail-closed, sem cache)', () => {
  it('503 para todos, inclusive Presidente, e nada é gravado', async () => {
    const { service, calls } = setup({ orgFails: true });
    for (const globalRole of [null, 'PRESIDENTE', 'VICE_PRESIDENTE'] as const) {
      const err = await rejection(() => service.startStage(makeActor('u', { globalRole }), 'p1', 's1'));
      expect(err).toBeInstanceOf(OrgUnavailableError);
      expect(err.status).toBe(503);
    }
    expect(calls).toHaveLength(0);
  });

  it('cada ação recarrega a hierarquia (delegação revogada deixa de valer na seguinte)', async () => {
    const { service, state, counters, calls } = setup({ orgs: { d1: emptyOrg({ delegatedUnits: ['MIDIAS'] }) } });
    await service.startStage(makeActor('d1'), 'p1', 's1');
    state.orgs.d1 = emptyOrg(); // revogada
    state.authorities.MIDIAS = { status: 'UNMANAGED' };
    const err = await rejection(() => service.startStage(makeActor('d1'), 'p1', 's1'));
    expect(err.status).toBe(409);
    expect(counters.loadActorOrg).toBe(2);
    expect(calls).toHaveLength(1);
  });

  it('leitura do detalhe também falha com 503 para Presidente (D-40)', async () => {
    const { service } = setup({ orgFails: true });
    const err = await rejection(() => service.getProjectDetail(makeActor('pres', { globalRole: 'PRESIDENTE' }), 'p1'));
    expect(err).toBeInstanceOf(OrgUnavailableError);
  });
});

describe('etapa pertence ao projeto', () => {
  it('stageId de outro projeto -> 404 e nenhuma gravação, em todas as ações com etapa', async () => {
    const { service, calls } = setup({
      orgs: { g1: emptyOrg({ managedUnits: ['MIDIAS', 'GENTE'], projectAuthority: true }) },
    });
    const g = makeActor('g1');
    const attempts = [
      () => service.confirmStageTeam(g, 'p2', 's1', ['m1']),
      () => service.startStage(g, 'p2', 's1'),
      () => service.completeStage(g, 'p2', 's1', { note: 'x' }),
      () => service.reopenLastCompletedStage(g, 'p2', 's1', 'porque'),
      () => service.openClientPendency(g, 'p2', 's1', 'cliente'),
      () => service.recordDeadlineSuggestion(g, 'p2', { stageId: 's1', proposedDueDate: new Date(), reason: 'r' }),
      () => service.changeFuturePlan(g, 'p2', [{ stageId: 's1' } as never]),
    ];
    for (const attempt of attempts) expect((await rejection(attempt)).status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it('pendência e sugestão de outro projeto -> 404', async () => {
    const { service, calls } = setup({ orgs: { g1: emptyOrg({ managedUnits: ['MIDIAS'], projectAuthority: true }) } });
    expect((await rejection(() => service.endClientPendency(makeActor('g1'), 'p2', 'pe1'))).status).toBe(404);
    expect((await rejection(() => service.decideDeadlineSuggestion(makeActor('g1'), 'p2', 'sg1', { approve: true }))).status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it('stageId da URL diferente do registro -> 404, sem carregar permissões nem gravar', async () => {
    const { service, calls, counters } = setup({
      orgs: { d: emptyOrg({ projectAuthority: true }) },
    });
    const d = makeActor('d');
    const attempts = [
      () => service.endClientPendency(d, 'p1', 'pe1', 's2'),
      () => service.decideDeadlineSuggestion(d, 'p1', 'sg1', { approve: true }, 's2'),
      () => service.decideDeadlineSuggestion(d, 'p1', 'sg2', { approve: true }, 's1'), // geral via rota com etapa
    ];
    for (const attempt of attempts) {
      const err = await rejection(attempt);
      expect(err.status).toBe(404);
    }
    expect(calls).toHaveLength(0);
    expect(counters.loadActorOrg).toBe(0);
  });

  it('stageId correto -> sucesso; rota sem etapa continua aceitando geral e por etapa', async () => {
    const { service, calls } = setup({ orgs: { d: emptyOrg({ projectAuthority: true }) } });
    const d = makeActor('d');
    await service.endClientPendency(d, 'p1', 'pe1', 's1');
    await service.decideDeadlineSuggestion(d, 'p1', 'sg1', { approve: true }, 's1');
    await service.decideDeadlineSuggestion(d, 'p1', 'sg2', { approve: true });
    await service.decideDeadlineSuggestion(d, 'p1', 'sg1', { approve: true });
    expect(calls.map((c) => c.fn)).toEqual([
      'endClientPendency',
      'decideDeadlineSuggestion',
      'decideDeadlineSuggestion',
      'decideDeadlineSuggestion',
    ]);
  });

  it('projeto inexistente -> 404', async () => {
    const { service } = setup({ orgs: { g1: emptyOrg({ projectAuthority: true }) } });
    expect((await rejection(() => service.cancelProject(makeActor('g1'), 'nao-existe', 'motivo'))).status).toBe(404);
  });
});

describe('ações da Diretoria de Projetos', () => {
  const director = { d: emptyOrg({ projectAuthority: true }) };

  it('titular da Diretoria reabre, conclui e cancela; autor da sessão, capacidade OFFICIAL', async () => {
    const { service, calls, deps } = setup({ orgs: director });
    const d = makeActor('d', { name: 'Diretora' });
    await service.reopenLastCompletedStage(d, 'p1', 's1', 'ajuste');
    await service.completeProject(d, 'p1', { note: 'entregue' });
    await service.cancelProject(d, 'p1', 'cliente desistiu');
    expect(calls.map((c) => c.fn)).toEqual(['reopenLastCompletedStage', 'completeProject', 'cancelProjectExecution']);
    for (const c of calls) expect(c.who).toEqual({ id: 'd', name: 'Diretora', capacity: 'OFFICIAL', delegatedById: null });
    expect((calls[1].args[3] as { values: unknown }).values).toBe(deps.ports.values);
  });

  it('quem não é da Diretoria recebe 403, mesmo gerente e mesmo com a unidade sem gerente', async () => {
    const { service, calls } = setup({
      orgs: { g1: emptyOrg({ managedUnits: ['MIDIAS'] }) },
      authorities: { MIDIAS: { status: 'UNMANAGED' }, GENTE: { status: 'UNMANAGED' } },
    });
    const g = makeActor('g1');
    for (const attempt of [
      () => service.reopenLastCompletedStage(g, 'p1', 's1', 'x'),
      () => service.changeFuturePlan(g, 'p1', []),
      () => service.decideDeadlineSuggestion(g, 'p1', 'sg1', { approve: true }),
      () => service.completeProject(g, 'p1', { note: 'x' }),
      () => service.cancelProject(g, 'p1', 'x'),
    ]) {
      expect((await rejection(attempt)).status).toBe(403);
    }
    expect(calls).toHaveLength(0);
  });

  it('Presidente sem o papel não executa ações de escrita da Diretoria (D-28)', async () => {
    const { service } = setup();
    const err = await rejection(() => service.cancelProject(makeActor('pres', { globalRole: 'PRESIDENTE' }), 'p1', 'x'));
    expect(err.status).toBe(403);
  });
});

describe('pendência e sugestão de prazo', () => {
  it('Diretoria registra e encerra pendência mesmo sem gerenciar a unidade', async () => {
    const { service, calls } = setup({ orgs: { d: emptyOrg({ projectAuthority: true }) } });
    await service.openClientPendency(makeActor('d'), 'p1', 's1', 'aguardando cliente');
    await service.endClientPendency(makeActor('d'), 'p1', 'pe1');
    expect(calls.map((c) => c.fn)).toEqual(['openClientPendency', 'endClientPendency']);
  });

  it('sem permissão em unidade UNMANAGED -> 409; em unidade gerida -> 403', async () => {
    const un = setup({ authorities: { MIDIAS: { status: 'UNMANAGED' } } });
    expect((await rejection(() => un.service.openClientPendency(makeActor('x'), 'p1', 's1', 'r'))).code).toBe('NO_MANAGER_AVAILABLE');
    const mg = setup({ authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } } });
    expect((await rejection(() => mg.service.endClientPendency(makeActor('x'), 'p1', 'pe1'))).status).toBe(403);
  });

  it('sugestão geral exige gerência de unidade participante; por etapa, da unidade da etapa', async () => {
    const { service, calls } = setup({
      orgs: { g2: emptyOrg({ managedUnits: ['GENTE'] }) },
      authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } },
    });
    const g = makeActor('g2');
    await service.recordDeadlineSuggestion(g, 'p1', { stageId: null, proposedDueDate: new Date(), reason: 'r' });
    expect(calls[0].who).toMatchObject({ id: 'g2', capacity: 'OFFICIAL' });
    const err = await rejection(() =>
      service.recordDeadlineSuggestion(g, 'p1', { stageId: 's1', proposedDueDate: new Date(), reason: 'r' }),
    );
    expect(err.status).toBe(403);
    const outsider = await rejection(() =>
      service.recordDeadlineSuggestion(makeActor('z'), 'p1', { stageId: null, proposedDueDate: new Date(), reason: 'r' }),
    );
    expect(outsider.status).toBe(403);
  });
});

describe('textos obrigatórios: 400 antes de qualquer leitura', () => {
  it('vazio ou só espaços -> 400 BLANK_REQUIRED_TEXT sem carregar hierarquia nem abrir transação', async () => {
    const { service, counters } = setup({ orgs: { d: emptyOrg({ projectAuthority: true, managedUnits: ['MIDIAS'] }) } });
    const d = makeActor('d');
    const attempts = [
      () => service.completeStage(d, 'p1', 's1', { note: '   ' }),
      () => service.reopenLastCompletedStage(d, 'p1', 's1', ''),
      () => service.cancelProject(d, 'p1', ' \n\t'),
      () => service.openClientPendency(d, 'p1', 's1', ' '),
      () => service.recordDeadlineSuggestion(d, 'p1', { stageId: null, proposedDueDate: new Date(), reason: ' ' }),
      () => service.decideDeadlineSuggestion(d, 'p1', 'sg1', { approve: false, reason: '  ' }),
      () => service.completeProject(d, 'p1', { note: ' ', link: '' }),
    ];
    for (const attempt of attempts) {
      const err = await rejection(attempt);
      expect(err).toMatchObject({ status: 400, code: 'BLANK_REQUIRED_TEXT' });
    }
    expect(counters.transactions).toBe(0);
    expect(counters.loadActorOrg).toBe(0);
  });

  it('recusar aprovação sem motivo é permitido (motivo só é obrigatório ao recusar)', async () => {
    const { service, calls } = setup({ orgs: { d: emptyOrg({ projectAuthority: true }) } });
    await service.decideDeadlineSuggestion(makeActor('d'), 'p1', 'sg1', { approve: true });
    expect(calls[0].fn).toBe('decideDeadlineSuggestion');
  });
});

describe('mapeamento de erros do repositório', () => {
  const expected: Record<string, number> = {
    STAGE_NEEDS_TEAM: 422,
    STAGE_NOT_ACTIVE: 422,
    PLAN_LOCKED: 422,
    NOT_LAST_COMPLETED_STAGE: 422,
    STAGES_PENDING: 422,
    PROJECT_ALREADY_COMPLETED: 422,
    FINAL_VALUE_REQUIRED: 422,
    PLAN_UNIT_SWAP_UNSUPPORTED: 422,
    BLANK_REQUIRED_TEXT: 400,
    CONCURRENT_MODIFICATION: 409,
    STAGE_HAS_HISTORY: 409,
  };

  it.each(Object.entries(expected))('%s -> %i', (code, status) => {
    const mapped = mapExecucaoError(new ExecucaoError(code as RepositoryErrorCode, 'mensagem em português'));
    expect(mapped).toBeInstanceOf(ExecucaoServiceError);
    expect(mapped).toMatchObject({ status, code, message: 'mensagem em português' });
  });

  it('todo código do repositório tem status HTTP definido', () => {
    for (const status of Object.values(HTTP_BY_CODE)) expect([400, 404, 409, 422]).toContain(status);
  });

  it('erro lançado pelo repositório dentro da ação sai mapeado', async () => {
    const { service, failWith } = setup({ orgs: { g1: manager(['MIDIAS']).org } });
    failWith(new ExecucaoError('STAGE_NEEDS_TEAM', 'Confirme a equipe.'));
    const err = await rejection(() => service.startStage(makeActor('g1'), 'p1', 's1'));
    expect(err).toMatchObject({ status: 422, code: 'STAGE_NEEDS_TEAM', message: 'Confirme a equipe.' });
  });

  it('erros que não são do repositório passam sem alteração', () => {
    const e = new Error('boom');
    expect(mapExecucaoError(e)).toBe(e);
  });
});

describe('leitura', () => {
  it('detalhe sem acesso -> 403 sem nenhum campo do detalhe', async () => {
    const { service } = setup({ detailVisible: false });
    const err = await rejection(() => service.getProjectDetail(makeActor('a'), 'p1'));
    expect(err.status).toBe(403);
  });

  it('detalhe com acesso devolve resumo e detalhe; hierarquia carregada com as unidades do projeto', async () => {
    const { service, calls } = setup({ detailVisible: true });
    const views = await service.getProjectDetail(makeActor('a'), 'p1');
    expect(views.detail).toBeTruthy();
    const viewer = calls.find((c) => c.fn === 'getProjectDetail')!.args[1] as { org: unknown };
    expect(viewer.org).toBeTruthy();
  });
});
