/**
 * Tarefa 10.4: Reabertura e Cancelamento comerciais e o Projeto de execução (Postgres).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Usa os handlers reais das rotas `reopen` e `cancel` (com `@/auth` simulado e `withAuth` lendo o ator do banco) e as
 * funções reais do repositório comercial. Todos os ids criados começam por um prefixo único, apagado no início e no fim.
 *
 * Escolha documentada para o estado do Projeto: levar um Projeto a EM_ANDAMENTO/CONCLUIDO pelas funções de `lib/execucao`
 * exigiria alocar equipe, liberar e concluir etapas (muita montagem alheia ao que se testa aqui). Por isso o teste faz uma
 * atualização direta e mínima em `Project.status` (e, no CONCLUIDO, `completedAt`/`completedById`/`completedValue`) no banco
 * de teste. Nenhuma CHECK ou índice do banco depende desses campos além do índice único parcial `Project_one_open_per_card`.
 * O que o teste prova é a decisão da reversão comercial diante do `status` lido do banco.
 *
 * Requisitos: 12.3, 12.4, 12.9, 12.15, 12.18, 15.7; decisões D-35, D-44, D-60, D-65.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  RUN_INTEGRATION,
  callRoute,
  cleanupCommercial,
  createFixtures,
  loadRepository,
  openCommercialDb,
  uniquePrefix,
  type FunnelFixture,
  type Fixtures,
  type UserFixture,
} from './support';

vi.mock('server-only', () => ({}));
vi.mock('@/auth', async () => (await import('./support')).authModuleMock());

type Routes = Record<string, any>;

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — reversão e Projeto de execução (Postgres)', () => {
  const prefix = uniquePrefix('rev');
  let db: PrismaClient;
  let fx: Fixtures;
  let funnel: FunnelFixture;
  let pres: UserFixture;
  let repo: Awaited<ReturnType<typeof loadRepository>>;
  let r: Routes;

  const actorRef = () => ({ id: pres.id, name: pres.name });
  const stage = (key: keyof FunnelFixture['phases'], f: FunnelFixture = funnel) => f.phases[key].id;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function refused(operation: Promise<unknown>): Promise<{ code?: string; status?: number; message: string }> {
    try {
      await operation;
    } catch (error) {
      const e = error as { code?: string; status?: number; message?: string };
      return { code: e.code, status: e.status, message: e.message ?? '' };
    }
    throw new Error('A operação deveria ter sido recusada.');
  }

  /** Tudo o que uma recusa não pode alterar (Card, eventos, atividades, plano, Projetos com etapas e eventos). */
  async function stateOf(cardId: string) {
    return {
      card: await db.card.findUniqueOrThrow({ where: { id: cardId } }),
      events: await db.commercialEvent.findMany({ where: { cardId }, orderBy: { id: 'asc' } }),
      activities: await db.cardActivity.count({ where: { cardId } }),
      plans: await db.cardProjectPlan.findMany({ where: { cardId }, include: { units: { orderBy: { order: 'asc' } } } }),
      projects: await db.project.findMany({ where: { cardId }, orderBy: { id: 'asc' }, include: { stages: { orderBy: { order: 'asc' } }, events: { orderBy: { id: 'asc' } } } }),
    };
  }

  const projectsOf = (cardId: string) => db.project.findMany({ where: { cardId }, orderBy: { createdAt: 'asc' } });
  const openProject = async (cardId: string) => (await db.project.findMany({ where: { cardId, status: { not: 'CANCELADO' } } }))[0];

  /** Move o Projeto para o estado dado por atualização direta (ver o comentário do arquivo). */
  async function setProjectStatus(cardId: string, status: 'EM_ANDAMENTO' | 'CONCLUIDO' | 'CANCELADO') {
    const data = status === 'CONCLUIDO'
      ? { status, completedAt: new Date(), completedById: pres.id, completedValue: '5000.00' }
      : status === 'CANCELADO'
        ? { status, cancelledAt: new Date(), cancelledById: pres.id, cancelReason: 'Preparado pelo teste.' }
        : { status };
    const result = await db.project.updateMany({ where: { cardId, status: { not: 'CANCELADO' } }, data });
    expect(result.count).toBe(1);
  }

  const reverse = (action: 'REOPEN' | 'CANCEL', cardId: string, targetKey: keyof FunnelFixture['phases'] = 'RD', f: FunnelFixture = funnel) =>
    action === 'REOPEN'
      ? callRoute(pres.id, r.reopen.POST, { params: { id: cardId }, json: { targetPhaseId: stage(targetKey, f), justification: 'Reabrir para rever.' } })
      : callRoute(pres.id, r.cancel.POST, { params: { id: cardId }, json: { justification: 'Cliente cancelou.' } });

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    repo = await loadRepository();
    r = {
      reopen: await import('@/app/api/cards/[id]/reopen/route'),
      cancel: await import('@/app/api/cards/[id]/cancel/route'),
      dashboards: await import('@/lib/dashboards/repository'),
    };
    pres = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    funnel = await fx.funnel();
  }, 300_000);

  afterAll(async () => {
    if (!db) return;
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  // ───────────────────────── Projeto AGUARDANDO_ALOCACAO (R12.3, R12.4, R12.15) ─────────────────────────

  it.each(['REOPEN', 'CANCEL'] as const)('%s com o Projeto AGUARDANDO_ALOCACAO cancela o Projeto na mesma operação, como COMMERCIAL_EDITOR e sem delegação (R12.3, R12.4, D-44)', async (action) => {
    const won = await fx.closedWonCard(funnel, pres, { unitCodes: ['TEC_SOFTWARE', 'DESIGN_CONCEPCAO'] });
    const before = await stateOf(won.card.id);
    expect(before.projects).toHaveLength(1);
    expect(before.projects[0].status).toBe('AGUARDANDO_ALOCACAO');
    const projectId = before.projects[0].id;
    const planBefore = before.plans[0];
    expect(planBefore.confirmed).toBe(true);

    const res = await reverse(action, won.card.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    // Card e evento de reversão (referencia o fechamento vigente, R12.15).
    const card = await db.card.findUniqueOrThrow({ where: { id: won.card.id } });
    if (action === 'REOPEN') {
      expect(card.phaseId).toBe(stage('RD'));
      expect(card.cancelledAt).toBeNull();
    } else {
      expect(card.phaseId).toBe(stage('GANHO'));
      expect(card.cancelledAt).not.toBeNull();
    }
    const closing = await db.commercialEvent.findFirstOrThrow({ where: { cardId: won.card.id, type: 'CLOSED_WON' } });
    const reversal = await db.commercialEvent.findFirstOrThrow({ where: { cardId: won.card.id, type: action === 'REOPEN' ? 'REOPENED' : 'CANCELLED' } });
    expect(reversal.metadata).toMatchObject({ closingEventId: closing.id });
    expect(reversal.actorId).toBe(pres.id);

    // Projeto: o mesmo registro foi cancelado pela reversão (nenhum Projeto novo).
    const projects = await projectsOf(won.card.id);
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({ id: projectId, status: 'CANCELADO', cancelledByReversal: true, cancelledById: pres.id });
    expect(projects[0].cancelledAt).not.toBeNull();
    expect(projects[0].cancelReason).toMatch(/revers/i);

    // ProjectEvent: capacidade de editor comercial, sem delegação e sem papel de gerência.
    const events = await db.projectEvent.findMany({ where: { projectId, type: 'COMMERCIAL_REVERSAL' } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId: pres.id, actorNameSnapshot: pres.name });
    const metadata = events[0].metadata as Record<string, unknown>;
    expect(metadata.capacity).toBe('COMMERCIAL_EDITOR');
    expect('delegatedById' in metadata).toBe(false);
    expect(await db.projectEvent.count({ where: { projectId, type: 'PROJECT_CANCELLED' } })).toBe(0);

    // D-44: plano de volta a rascunho, mesmas linhas.
    const planAfter = await db.cardProjectPlan.findUniqueOrThrow({ where: { cardId: won.card.id }, include: { units: { orderBy: { order: 'asc' } } } });
    expect(planAfter).toMatchObject({ id: planBefore.id, confirmed: false, confirmedAt: null, confirmedById: null });
    expect(planAfter.generalDueDate).toEqual(planBefore.generalDueDate);
    expect(planAfter.units).toEqual(planBefore.units);
  });

  // ───────────────────────── Projeto CANCELADO (permitido) ─────────────────────────

  it.each(['REOPEN', 'CANCEL'] as const)('%s com o Projeto já CANCELADO é permitido e não mexe no Projeto (R12.4)', async (action) => {
    const won = await fx.closedWonCard(funnel, pres);
    await setProjectStatus(won.card.id, 'CANCELADO');
    const projectBefore = (await projectsOf(won.card.id))[0];
    const projectEventsBefore = await db.projectEvent.count({ where: { projectId: projectBefore.id } });

    const res = await reverse(action, won.card.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const types = (await db.commercialEvent.findMany({ where: { cardId: won.card.id }, orderBy: { occurredAt: 'asc' } })).map((e) => e.type);
    expect(types).toContain(action === 'REOPEN' ? 'REOPENED' : 'CANCELLED');
    const card = await db.card.findUniqueOrThrow({ where: { id: won.card.id } });
    expect(card.cancelledAt !== null).toBe(action === 'CANCEL');

    // Projeto intacto: mesma linha, nenhum evento novo.
    const projectsAfter = await projectsOf(won.card.id);
    expect(projectsAfter).toHaveLength(1);
    expect(projectsAfter[0]).toEqual(projectBefore);
    expect(await db.projectEvent.count({ where: { projectId: projectBefore.id } })).toBe(projectEventsBefore);
    expect(await db.projectEvent.count({ where: { projectId: projectBefore.id, type: 'COMMERCIAL_REVERSAL' } })).toBe(0);
  });

  // ───────────────────────── Projeto EM_ANDAMENTO / CONCLUIDO (R12.3) ─────────────────────────

  const blocked = (['EM_ANDAMENTO', 'CONCLUIDO'] as const).flatMap((status) => (['REOPEN', 'CANCEL'] as const).map((action) => [status, action] as const));
  it.each(blocked)('Projeto %s: %s é recusado com 422 PROJECT_NOT_REVERSIBLE e nada é gravado (R12.3)', async (status, action) => {
    const won = await fx.closedWonCard(funnel, pres);
    await setProjectStatus(won.card.id, status);
    const before = await stateOf(won.card.id);
    const projectId = before.projects[0].id;

    const res = await reverse(action, won.card.id);
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(res.body.code).toBe('PROJECT_NOT_REVERSIBLE');
    expect(res.body.projectId).toBe(projectId); // leva a pessoa ao Projeto que bloqueia

    expect(await stateOf(won.card.id)).toEqual(before); // Card, eventos, atividades, plano confirmado e Projeto intactos
    expect(before.card.cancelledAt).toBeNull();
    expect(await db.commercialEvent.count({ where: { cardId: won.card.id, type: { in: ['REOPENED', 'CANCELLED'] } } })).toBe(0);
    expect(await db.projectEvent.count({ where: { projectId, type: 'COMMERCIAL_REVERSAL' } })).toBe(0);
    expect((await db.project.findUniqueOrThrow({ where: { id: projectId } })).status).toBe(status);
  });

  // ───────────────────────── Indicador de cards por etapa (R15.7, D-35) ─────────────────────────

  it('Card cancelado fica em GANHO mas sai da contagem de cards por etapa (R15.7, D-35)', async () => {
    const f = await fx.funnel();
    const keep = await fx.closedWonCard(f, pres);
    const cancelled = await fx.closedWonCard(f, pres);
    const countInGanho = async () => {
      const rows = await r.dashboards.prismaDashboardRepository(db).cardRowsByPhase([stage('GANHO', f)]);
      return rows.find((row: { key: string | null }) => row.key === stage('GANHO', f))?.count ?? 0;
    };
    expect(await countInGanho()).toBe(2);

    const res = await reverse('CANCEL', cancelled.card.id, 'RD', f);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = await db.card.findUniqueOrThrow({ where: { id: cancelled.card.id }, select: { phaseId: true, cancelledAt: true } });
    expect(row.phaseId).toBe(stage('GANHO', f)); // continua na Etapa de Ganho
    expect(row.cancelledAt).not.toBeNull();
    expect(await countInGanho()).toBe(1); // mas não conta
    expect((await db.card.findUniqueOrThrow({ where: { id: keep.card.id } })).cancelledAt).toBeNull();
  });

  // ───────────────────────── Novo Fechamento depois da reversão (D-44) ─────────────────────────

  it('novo Fechamento depois da reversão exige reconfirmar o plano e cria outro Projeto (D-44)', async () => {
    const won = await fx.closedWonCard(funnel, pres);
    const firstProject = (await projectsOf(won.card.id))[0];
    const cancel = await reverse('CANCEL', won.card.id);
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);
    const reopen = await reverse('REOPEN', won.card.id, 'RP'); // reabrir um ganho cancelado é permitido (R12.9)
    expect(reopen.status, JSON.stringify(reopen.body)).toBe(200);
    expect((await db.card.findUniqueOrThrow({ where: { id: won.card.id } })).cancelledAt).toBeNull();

    const close = () => repo.moveCommercialCard({ cardId: won.card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '5000.00', finalNegotiatedValue: '5000.00', actor: actorRef() });

    // Plano em rascunho: o Fechamento é recusado e nada muda.
    const before = await stateOf(won.card.id);
    const refusal = await refused(close());
    expect(refusal.message).toMatch(/plano/i);
    expect(await stateOf(won.card.id)).toEqual(before);
    expect((await projectsOf(won.card.id)).map((p) => p.status)).toEqual(['CANCELADO']);

    // Reconfirma o plano pela função real (as unidades continuam as mesmas) e fecha de novo.
    const draft = await db.cardProjectPlan.findUniqueOrThrow({ where: { cardId: won.card.id }, include: { units: { orderBy: { order: 'asc' }, include: { unit: true } } } });
    expect(draft.confirmed).toBe(false);
    await repo.saveProjectPlan({
      cardId: won.card.id,
      generalDueDate: draft.generalDueDate!.toISOString().slice(0, 10),
      confirm: true,
      units: draft.units.map((unit) => ({ unitCode: unit.unit.code, order: unit.order, plannedSize: unit.plannedSize ?? undefined, dueDate: unit.dueDate!.toISOString().slice(0, 10), source: 'MANUAL' as const })),
      actorId: pres.id,
      actorName: pres.name,
    });
    const moved = await close();
    expect(moved.changed).toBe(true);

    // Outro Projeto: o cancelado fica no histórico, o novo está aguardando alocação com as etapas do plano.
    const projects = await projectsOf(won.card.id);
    expect(projects).toHaveLength(2);
    expect(projects[0]).toMatchObject({ id: firstProject.id, status: 'CANCELADO' });
    const created = await openProject(won.card.id);
    expect(created.id).not.toBe(firstProject.id);
    expect(created.status).toBe('AGUARDANDO_ALOCACAO');
    expect(await db.projectStage.count({ where: { projectId: created.id } })).toBe(draft.units.length);
    expect(await db.commercialEvent.count({ where: { cardId: won.card.id, type: 'CLOSED_WON' } })).toBe(2);
    expect((await db.cardProjectPlan.findUniqueOrThrow({ where: { cardId: won.card.id } })).confirmed).toBe(true);
  });

  // ───────────────────────── Destino sem classificação (R12.18, D-65) ─────────────────────────

  it('Reabertura para Etapa NAO_CLASSIFICADA no funil comercial é recusada antes de qualquer gravação (D-65)', async () => {
    const f = await fx.funnel();
    const unclassifiedId = `${prefix}phase_naoclass`;
    await db.phase.create({ data: { id: unclassifiedId, name: 'Etapa solta', order: 1, pipeId: f.pipeId, isFinal: false, stageType: 'NAO_CLASSIFICADA' } });
    const won = await fx.closedWonCard(f, pres);
    const before = await stateOf(won.card.id);
    expect(before.projects[0].status).toBe('AGUARDANDO_ALOCACAO');

    const res = await callRoute(pres.id, r.reopen.POST, { params: { id: won.card.id }, json: { targetPhaseId: unclassifiedId, justification: 'Voltar para a etapa solta.' } });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(res.body.code).toBe('UNCLASSIFIED_TARGET_STAGE');
    expect(typeof res.body.canClassify).toBe('boolean');
    expect(res.body.targetPhaseId).toBe(unclassifiedId);

    // Sem evento, atividade, mudança de Etapa/cancelledAt/plano e sem cancelamento do Projeto.
    expect(await stateOf(won.card.id)).toEqual(before);
    expect((await db.project.findUniqueOrThrow({ where: { id: before.projects[0].id } })).status).toBe('AGUARDANDO_ALOCACAO');
    expect(await db.projectEvent.count({ where: { projectId: before.projects[0].id, type: 'COMMERCIAL_REVERSAL' } })).toBe(0);
    expect((await db.cardProjectPlan.findUniqueOrThrow({ where: { cardId: won.card.id } })).confirmed).toBe(true);

    // Controle: uma Etapa classificada continua funcionando para o mesmo Card.
    const ok = await callRoute(pres.id, r.reopen.POST, { params: { id: won.card.id }, json: { targetPhaseId: stage('RD', f), justification: 'Voltar ao diagnóstico.' } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await db.project.findUniqueOrThrow({ where: { id: before.projects[0].id } })).status).toBe('CANCELADO');
  });
});
