/**
 * Notificações ligadas aos eventos do serviço (tarefa 8.6; R9.3-R9.9, D-29, D-30, D-35; Property 13).
 * Dublês em memória: sem banco, sem rede, sem remetente concreto de e-mail.
 */
import { describe, expect, it } from 'vitest';
import { OrgUnavailableError } from '@/lib/org/errors';
import type { OrgSnapshot } from '@/lib/org/types';
import type { EmailSender } from '@/lib/execucao/notify';
import { ExecucaoError } from '@/lib/execucao/repository';
import { affectedUnits, createExecucaoService, type StageSnapshot } from '@/lib/execucao/service';
import { emptyOrg, emptySnapshot, makeActor, makeFakeServiceDeps } from './support/fake-service-deps';

const MIDIAS = { code: 'MIDIAS', name: 'Mídias' };
const GENTE = { code: 'GENTE', name: 'Gente' };

const stage = (id: string, order: number, status: string, unit = id === 's1' ? MIDIAS : GENTE): StageSnapshot => ({
  id,
  order,
  status,
  dueDate: new Date('2026-06-01T00:00:00.000Z'),
  plannedSize: 1,
  deliverable: null,
  unit,
});

/** Diretoria: dir1 e dir2; gerentes oficiais: g1 (Mídias) e gg (Gente). */
const snapshot = (over: Partial<OrgSnapshot> = {}): OrgSnapshot =>
  emptySnapshot({
    roles: [{ code: 'DIRETORIA', reportsToCode: null, isProjectAuthority: true }],
    roleHolders: { DIRETORIA: ['dir1', 'dir2'] },
    managers: { MIDIAS: { userId: 'g1', active: true }, GENTE: { userId: 'gg', active: true } },
    ...over,
  });

const setup = (partial: Parameters<typeof makeFakeServiceDeps>[0] = {}) => {
  const fake = makeFakeServiceDeps({
    orgs: {
      g1: emptyOrg({ managedUnits: ['MIDIAS'] }),
      gg: emptyOrg({ managedUnits: ['GENTE'] }),
      dir1: emptyOrg({ projectAuthority: true }),
    },
    snapshot: snapshot(),
    projectStages: { p1: [stage('s1', 1, 'INICIADA'), stage('s2', 2, 'PENDENTE')] },
    ...partial,
  });
  return { ...fake, service: createExecucaoService(fake.deps) };
};

const byUser = (rows: { userId: string; type: string }[]) =>
  Object.fromEntries(rows.map((r) => [r.userId, r.type]));

describe('cada evento notifica os destinatários certos', () => {
  it('concluir etapa: gerente da próxima unidade recebe STAGE_RELEASED, a Diretoria STAGE_COMPLETED, o autor nada', async () => {
    const { service, notifications, onRepo, state } = setup();
    onRepo('completeStage', () => {
      state.projectStages.p1 = [stage('s1', 1, 'CONCLUIDA'), stage('s2', 2, 'LIBERADA')];
    });

    await service.completeStage(makeActor('g1'), 'p1', 's1', { note: 'feito' });

    expect(byUser(notifications)).toEqual({ gg: 'STAGE_RELEASED', dir1: 'STAGE_COMPLETED', dir2: 'STAGE_COMPLETED' });
    expect(notifications.every((n) => n.projectId === 'p1')).toBe(true);
    expect(notifications.find((n) => n.userId === 'gg')!.title).toContain('Gente');
    expect(notifications.find((n) => n.userId === 'dir1')!.title).toContain('Mídias');
    expect(notifications.map((n) => n.userId)).not.toContain('g1');
  });

  it('concluir a última etapa: só a Diretoria é avisada (não há próxima unidade)', async () => {
    const { service, notifications, state } = setup({
      projectStages: { p1: [stage('s1', 1, 'CONCLUIDA'), stage('s2', 2, 'INICIADA')] },
    });
    void state;
    await service.completeStage(makeActor('gg'), 'p1', 's2', { note: 'feito' });
    expect(byUser(notifications)).toEqual({ dir1: 'STAGE_COMPLETED', dir2: 'STAGE_COMPLETED' });
  });

  it('confirmar equipe: avisa as pessoas selecionadas, sem repetir e sem o autor', async () => {
    const { service, notifications } = setup();
    await service.confirmStageTeam(makeActor('g1'), 'p1', 's1', ['m1', 'm2', 'm1', 'g1']);
    expect(byUser(notifications)).toEqual({ m1: 'TEAM_CONFIRMED', m2: 'TEAM_CONFIRMED' });
    expect(notifications).toHaveLength(2);
    expect(notifications[0].title).toContain('Mídias');
  });

  it('alterar etapas futuras: Diretoria + gerentes das unidades afetadas, sem o autor (D-29, D-30)', async () => {
    const { service, notifications, onRepo, state } = setup({ orgs: { dir1: emptyOrg({ projectAuthority: true }) } });
    onRepo('changeFuturePlan', () => {
      state.projectStages.p1 = [stage('s1', 1, 'INICIADA'), { ...stage('s2', 2, 'PENDENTE'), plannedSize: 5 }];
    });

    await service.changeFuturePlan(makeActor('dir1'), 'p1', []);

    expect(byUser(notifications)).toEqual({ dir2: 'FUTURE_STAGES_CHANGED', gg: 'FUTURE_STAGES_CHANGED' });
  });

  it('alterar etapas futuras sem mudança real não avisa ninguém', async () => {
    const { service, notifications } = setup({ orgs: { dir1: emptyOrg({ projectAuthority: true }) } });
    await service.changeFuturePlan(makeActor('dir1'), 'p1', []);
    expect(notifications).toHaveLength(0);
  });

  it('sugestão de prazo: Diretoria é avisada, o autor não', async () => {
    const { service, notifications } = setup();
    await service.recordDeadlineSuggestion(makeActor('g1'), 'p1', {
      stageId: 's1',
      proposedDueDate: new Date('2026-07-01T00:00:00.000Z'),
      reason: 'cliente atrasou',
    });
    expect(byUser(notifications)).toEqual({ dir1: 'DEADLINE_SUGGESTED', dir2: 'DEADLINE_SUGGESTED' });
  });

  it('sugestão de prazo geral também avisa a Diretoria', async () => {
    const { service, notifications } = setup();
    await service.recordDeadlineSuggestion(makeActor('gg'), 'p1', {
      stageId: null,
      proposedDueDate: new Date('2026-07-01T00:00:00.000Z'),
      reason: 'ajuste geral',
    });
    expect(Object.keys(byUser(notifications)).sort()).toEqual(['dir1', 'dir2']);
  });
});

describe('o autor nunca é notificado (R9.9, D-30)', () => {
  it('nem quando seria o único destinatário', async () => {
    // dir1 é o único titular da Diretoria e é quem sugere o prazo (gerente de Mídias e da Diretoria).
    const { service, notifications } = setup({
      orgs: { dir1: emptyOrg({ managedUnits: ['MIDIAS'] }) },
      snapshot: snapshot({ roleHolders: { DIRETORIA: ['dir1'] }, managers: { MIDIAS: { userId: 'dir1', active: true } } }),
    });
    await service.recordDeadlineSuggestion(makeActor('dir1'), 'p1', {
      stageId: 's1',
      proposedDueDate: new Date('2026-07-01T00:00:00.000Z'),
      reason: 'x',
    });
    expect(notifications).toHaveLength(0);
  });

  it('autor que é gerente da próxima unidade e da Diretoria não recebe STAGE_RELEASED nem STAGE_COMPLETED', async () => {
    const { service, notifications, onRepo, state } = setup({
      orgs: { dir1: emptyOrg({ managedUnits: ['MIDIAS'] }) },
      snapshot: snapshot({ managers: { MIDIAS: { userId: 'dir1', active: true }, GENTE: { userId: 'dir1', active: true } } }),
    });
    onRepo('completeStage', () => {
      state.projectStages.p1 = [stage('s1', 1, 'CONCLUIDA'), stage('s2', 2, 'LIBERADA')];
    });
    await service.completeStage(makeActor('dir1'), 'p1', 's1', { note: 'feito' });
    expect(byUser(notifications)).toEqual({ dir2: 'STAGE_COMPLETED' });
  });
});

describe('transação: sem notificação órfã (rollback)', () => {
  it('falha ao resolver destinatários reverte a ação e não deixa notificação', async () => {
    const { service, notifications } = setup({ snapshotFails: true });
    await expect(
      service.recordDeadlineSuggestion(makeActor('g1'), 'p1', { stageId: 's1', proposedDueDate: new Date(), reason: 'r' }),
    ).rejects.toBeInstanceOf(OrgUnavailableError);
    expect(notifications).toHaveLength(0);
  });

  it('erro do repositório não grava notificação nem agenda e-mail', async () => {
    const { service, notifications, failWith, scheduled } = setup();
    failWith(new ExecucaoError('STAGE_NEEDS_TEAM', 'Confirme a equipe.'));
    await expect(service.completeStage(makeActor('g1'), 'p1', 's1', { note: 'x' })).rejects.toMatchObject({ status: 422 });
    expect(notifications).toHaveLength(0);
    expect(scheduled).toHaveLength(0);
  });

  it('ação negada por permissão não grava nem agenda nada', async () => {
    const { service, notifications, scheduled } = setup({ authorities: { MIDIAS: { status: 'MANAGED', managerId: 'g1' } } });
    await expect(service.confirmStageTeam(makeActor('gg'), 'p1', 's1', ['m1'])).rejects.toMatchObject({ status: 403 });
    expect(notifications).toHaveLength(0);
    expect(scheduled).toHaveLength(0);
  });
});

describe('e-mail depois da resposta (R9.5, R9.6; Property 13)', () => {
  const failingSender: EmailSender = {
    async send() {
      throw new Error('smtp caiu com detalhe interno');
    },
  };

  it('o e-mail só é tentado depois do commit, fora da ação', async () => {
    const sent: string[] = [];
    const { service, notifications, scheduled, runScheduled, setEmailSender } = setup();
    setEmailSender({ async send(to) { sent.push(to); } });

    await service.confirmStageTeam(makeActor('g1'), 'p1', 's1', ['m1']);
    expect(notifications).toHaveLength(1);
    expect(sent).toEqual([]); // ainda não: agendado para depois da resposta
    expect(scheduled).toHaveLength(1);

    await runScheduled();
    expect(sent).toEqual(['m1@scitecjr.com']);
    expect(notifications[0]).toMatchObject({ emailStatus: 'ENVIADO', emailAttempts: 1 });
  });

  it('falha do provedor não afeta o resultado nem o estado: notificação fica, e-mail vira FALHOU', async () => {
    const { service, notifications, calls, runScheduled, setEmailSender } = setup();
    setEmailSender(failingSender);

    const result = await service.confirmStageTeam(makeActor('g1'), 'p1', 's1', ['m1']);
    expect(result).toMatchObject({ fn: 'confirmStageTeam' });
    await expect(runScheduled()).resolves.toBeUndefined();

    expect(calls.map((c) => c.fn)).toEqual(['confirmStageTeam']);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ emailStatus: 'FALHOU', emailAttempts: 1, emailLastError: 'ERRO_ENVIO' });
  });

  it('pessoa sem e-mail utilizável: ação concluída e notificação gravada', async () => {
    const { service, notifications, runScheduled, setEmailSender } = setup({ emails: { m1: null } });
    setEmailSender({ async send() {} });
    await service.confirmStageTeam(makeActor('g1'), 'p1', 's1', ['m1']);
    await runScheduled();
    expect(notifications[0]).toMatchObject({ emailStatus: 'FALHOU', emailLastError: 'SEM_EMAIL' });
  });

  it('sem provedor (NoopEmailSender): notificação interna gravada e e-mail segue PENDENTE, sem contar tentativa', async () => {
    const { service, notifications, runScheduled } = setup();
    await service.confirmStageTeam(makeActor('g1'), 'p1', 's1', ['m1']);
    await runScheduled();
    expect(notifications[0]).toMatchObject({ emailStatus: 'PENDENTE', emailAttempts: 0 });
  });

  it('agendador que lança não derruba a ação já confirmada', async () => {
    const { service, notifications, deps } = setup();
    deps.afterResponse = () => {
      throw new Error('agendador quebrado');
    };
    await expect(service.confirmStageTeam(makeActor('g1'), 'p1', 's1', ['m1'])).resolves.toBeTruthy();
    expect(notifications).toHaveLength(1);
  });

  it('tarefa agendada nunca rejeita, mesmo se o banco da fila falhar', async () => {
    const { service, deps, scheduled } = setup();
    deps.emailSender = { async send() {} };
    (deps.db as unknown as { notification: { findMany: () => never } }).notification.findMany = () => {
      throw new Error('banco fora');
    };
    await service.confirmStageTeam(makeActor('g1'), 'p1', 's1', ['m1']);
    await expect(scheduled[0]()).resolves.toBeDefined();
  });
});

describe('affectedUnits', () => {
  const a = [stage('s1', 1, 'INICIADA'), stage('s2', 2, 'PENDENTE')];

  it('vazio quando nada mudou', () => {
    expect(affectedUnits(a, a.map((s) => ({ ...s })))).toEqual([]);
  });

  it('etapa removida, criada ou movida de unidade afeta as unidades envolvidas', () => {
    const outra = { code: 'ADMJURFIN', name: 'AdmJurFin' };
    expect(affectedUnits(a, [a[0]])).toEqual(['GENTE']);
    expect(affectedUnits(a, [...a, stage('s3', 3, 'PENDENTE', outra)])).toEqual(['ADMJURFIN']);
    expect(affectedUnits(a, [a[0], { ...a[1], unit: outra }]).sort()).toEqual(['ADMJURFIN', 'GENTE']);
  });

  it('mudança de prazo, tamanho, entrega ou ordem afeta a unidade da etapa', () => {
    expect(affectedUnits(a, [a[0], { ...a[1], dueDate: new Date('2026-09-01T00:00:00.000Z') }])).toEqual(['GENTE']);
    expect(affectedUnits(a, [a[0], { ...a[1], plannedSize: 9 }])).toEqual(['GENTE']);
    expect(affectedUnits(a, [a[0], { ...a[1], deliverable: 'nova' }])).toEqual(['GENTE']);
    expect(affectedUnits(a, [a[0], { ...a[1], order: 3 }])).toEqual(['GENTE']);
  });
});
