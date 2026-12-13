/**
 * Tarefa 10.1: fluxo completo do Fechamento, com Postgres.
 * Reunião marcada → RD → RP → GANHO, pelo repositório real (`lib/commercial/repository.ts`) e pela criação real do Projeto
 * (`createProjectFromCardPlan`, com o plano lido na mesma transação). Também confere, com o `PlanReader` real
 * (`commercialPlanReader`), que repetir a criação do Projeto devolve o existente.
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 * Todos os ids criados começam por um prefixo único, apagado no início e no fim.
 *
 * Requisitos: 3.3, 10.1, 10.2, 11.1, 11.4, 11.11, 11.12, 11.13, 11.14 (D-74), 12.10.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  RUN_INTEGRATION,
  assertTestDatabase,
  at,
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

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — Fechamento completo, reversão e PERDIDO → GANHO (Postgres)', () => {
  const prefix = uniquePrefix('fluxo');
  let db: PrismaClient;
  let fx: Fixtures;
  let funnel: FunnelFixture;
  let sales: UserFixture; // quem conduz o Card (Presidente: edita qualquer unidade)
  let director: UserFixture; // titular da Diretoria de Projetos: confirma o plano
  let repo: Awaited<ReturnType<typeof loadRepository>>;

  const actorRef = () => ({ id: sales.id, name: sales.name });
  const stage = (key: keyof FunnelFixture['phases']) => funnel.phases[key].id;
  const FINAL_DUE = new Date('2030-04-30T12:00:00.000Z');
  const PLAN_UNITS = ['TEC_SOFTWARE', 'DESIGN_CONCEPCAO'];

  async function refused(operation: Promise<unknown>): Promise<{ code?: string; status?: number; message: string }> {
    try {
      await operation;
    } catch (error) {
      const e = error as { code?: string; status?: number; message?: string };
      return { code: e.code, status: e.status, message: e.message ?? '' };
    }
    throw new Error('A operação deveria ter sido recusada.');
  }

  /** Tudo o que uma recusa não pode alterar. */
  async function stateOf(cardId: string) {
    return {
      card: await db.card.findUniqueOrThrow({ where: { id: cardId } }),
      events: await db.commercialEvent.findMany({ where: { cardId }, orderBy: { id: 'asc' } }),
      activities: await db.cardActivity.count({ where: { cardId } }),
      projects: await db.project.count({ where: { cardId } }),
    };
  }

  const eventsOf = (cardId: string) => db.commercialEvent.findMany({ where: { cardId }, orderBy: [{ occurredAt: 'asc' }, { type: 'asc' }] });
  const projectsOf = (cardId: string) =>
    db.project.findMany({
      where: { cardId },
      orderBy: { createdAt: 'asc' },
      include: { stages: { orderBy: { order: 'asc' }, include: { unit: { select: { code: true } } } }, events: true },
    });
  const phaseOf = async (cardId: string) => (await db.card.findUniqueOrThrow({ where: { id: cardId }, select: { phaseId: true } })).phaseId;
  const confirmPlanAgain = (cardId: string) =>
    db.cardProjectPlan.updateMany({ where: { cardId }, data: { confirmed: true, confirmedAt: at(20), confirmedById: director.id } });

  /** Card pronto na RP (RD e RP realizadas, documento do diagnóstico, PDF v1) e plano confirmado ou em rascunho. */
  async function cardInRp(opts: { planConfirmed: boolean }) {
    const card = await fx.card(funnel, 'REUNIAO_MARCADA');
    const rd = await fx.meeting(card.id, 'RD', sales, { scheduledAt: at(1), heldAt: at(2) });
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RD'), actor: actorRef(), now: at(3) });
    await fx.diagnosticDocument(card.id, rd.id, sales);
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RP'), fieldValues: { [funnel.diagnosticFieldId]: 'Conclusões.' }, actor: actorRef(), now: at(4) });
    await fx.meeting(card.id, 'RP', sales, { scheduledAt: at(5), heldAt: at(6) });
    await fx.proposalAttachment(card.id, 1, sales);
    const plan = await fx.plan(card.id, director, { unitCodes: PLAN_UNITS, confirmed: opts.planConfirmed });
    return { card, plan };
  }

  /** Confere o Projeto criado a partir do plano (unidades, ordem, tamanhos, prazos) e a capacidade nos eventos de criação. */
  function expectProjectFromPlan(project: Awaited<ReturnType<typeof projectsOf>>[number], plan: Awaited<ReturnType<Fixtures['plan']>>) {
    expect(project.status).toBe('AGUARDANDO_ALOCACAO');
    expect(project.generalDueDateOriginal.toISOString()).toBe(FINAL_DUE.toISOString());
    expect(project.generalDueDateCurrent.toISOString()).toBe(FINAL_DUE.toISOString());
    expect(project.stages.map((s) => s.unit.code)).toEqual(PLAN_UNITS);
    expect(project.stages.map((s) => s.order)).toEqual([1, 2]);
    expect(project.stages.map((s) => s.plannedSize)).toEqual(plan.units.map((u) => u.plannedSize));
    expect(project.stages.map((s) => s.dueDateOriginal.toISOString())).toEqual(plan.units.map((u) => u.dueDate!.toISOString()));
    expect(project.stages.map((s) => s.status)).toEqual(['LIBERADA', 'PENDENTE']);
    const created = project.events.filter((e) => e.type === 'PROJECT_CREATED' || e.type === 'STAGE_RELEASED');
    expect(created.map((e) => e.type).sort()).toEqual(['PROJECT_CREATED', 'STAGE_RELEASED']);
    for (const event of created) {
      expect(event.metadata).toMatchObject({ capacity: 'COMMERCIAL_EDITOR' });
      expect((event.metadata as Record<string, unknown>).delegatedById).toBeUndefined();
      expect(event.actorId).toBe(sales.id);
      expect(event.actorNameSnapshot).toBe(sales.name);
    }
  }

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    assertTestDatabase(process.env.DATABASE_URL, 'fluxo completo do Fechamento');
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    repo = await loadRepository();
    sales = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    director = await fx.user('DIRETORIA_PROJETOS', { name: 'Diretora de Projetos' });
    funnel = await fx.funnel();
  }, 300_000);

  afterAll(async () => {
    if (!db) return;
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  // ───────────────────────── Fluxo feliz (R3.3, R10.1, R10.2, R11.1, R11.4, R11.11) ─────────────────────────

  it('Reunião marcada → RD → RP → GANHO grava valores, eventos e o Projeto do plano confirmado', async () => {
    const card = await fx.card(funnel, 'REUNIAO_MARCADA');

    // Sem reunião RD marcada a saída da primeira etapa é recusada, sem gravar nada.
    const beforeRd = await stateOf(card.id);
    expect(await refused(repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RD'), actor: actorRef(), now: at(1) }))).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(await stateOf(card.id)).toEqual(beforeRd);

    const rd = await fx.meeting(card.id, 'RD', sales, { scheduledAt: at(1), heldAt: at(2) });
    expect((await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RD'), actor: actorRef(), now: at(3) })).changed).toBe(true);
    await fx.diagnosticDocument(card.id, rd.id, sales);
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RP'), fieldValues: { [funnel.diagnosticFieldId]: 'Conclusões do diagnóstico.' }, actor: actorRef(), now: at(4) });
    expect(await phaseOf(card.id)).toBe(stage('RP'));
    expect(await eventsOf(card.id)).toEqual([]); // nada comercial até a RP ser concluída

    // RP: reunião realizada, PDF da proposta (v1) e plano confirmado pelo papel da Diretoria de Projetos.
    await fx.meeting(card.id, 'RP', sales, { scheduledAt: at(5), heldAt: at(6) });
    await fx.proposalAttachment(card.id, 1, sales);
    const plan = await fx.plan(card.id, director, { unitCodes: PLAN_UNITS });
    expect(plan.confirmed).toBe(true);
    expect(plan.confirmedById).toBe(director.id);

    // Sem valor original informado na saída da RP, o Fechamento é recusado e nada é gravado (R10.1).
    const beforeClose = await stateOf(card.id);
    expect(await refused(repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), finalNegotiatedValue: '4500.00', justification: 'Desconto.', actor: actorRef(), now: at(7) }))).toMatchObject({ status: 422 });
    expect(await stateOf(card.id)).toEqual(beforeClose);
    // Valor final diferente do original, sem justificativa: recusado (R10.2).
    expect(await refused(repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '5000.00', finalNegotiatedValue: '4500.00', actor: actorRef(), now: at(7) }))).toMatchObject({ status: 422 });
    expect(await stateOf(card.id)).toEqual(beforeClose);

    const closeAt = at(8);
    const closed = await repo.moveCommercialCard({
      cardId: card.id,
      targetPhaseId: stage('GANHO'),
      originalProposalValue: '5000.00',
      finalNegotiatedValue: '4500.00',
      justification: 'Desconto negociado na reunião.',
      actor: actorRef(),
      now: closeAt,
    });
    expect(closed.changed).toBe(true);
    expect(await phaseOf(card.id)).toBe(stage('GANHO'));

    const row = await db.card.findUniqueOrThrow({ where: { id: card.id } });
    expect(row.originalProposalValue?.toFixed(2)).toBe('5000.00');
    expect(row.finalNegotiatedValue?.toFixed(2)).toBe('4500.00');
    expect(row.cancelledAt).toBeNull();

    const events = await eventsOf(card.id);
    expect(events.map((e) => e.type).sort()).toEqual(['CLOSED_WON', 'RP_CONCLUDED']);
    const rpConcluded = events.find((e) => e.type === 'RP_CONCLUDED')!;
    expect(rpConcluded.metadata).toMatchObject({ attachmentVersion: 1 });
    expect(rpConcluded.valueAfter?.toFixed(2)).toBe('5000.00');
    expect(rpConcluded.actorId).toBe(sales.id);
    const closedWon = events.find((e) => e.type === 'CLOSED_WON')!;
    expect(closedWon.valueBefore?.toFixed(2)).toBe('5000.00');
    expect(closedWon.valueAfter?.toFixed(2)).toBe('4500.00');
    expect(closedWon.justification).toBe('Desconto negociado na reunião.');
    expect(closedWon.fromPhaseId).toBe(stage('RP'));
    expect(closedWon.toPhaseId).toBe(stage('GANHO'));
    expect(closedWon.occurredAt.toISOString()).toBe(closeAt.toISOString());
    expect(events.some((e) => e.type === 'LOST' || e.type === 'REOPENED')).toBe(false);

    // Projeto criado na mesma transação, a partir do plano confirmado (R11.11, R11.13).
    const projects = await projectsOf(card.id);
    expect(projects).toHaveLength(1);
    expectProjectFromPlan(projects[0], plan);
  });

  it('repetir o Fechamento não grava evento novo nem duplica o Projeto; criar o Projeto com o PlanReader real devolve o existente', async () => {
    const { card, plan } = await cardInRp({ planConfirmed: true });
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '3000.00', finalNegotiatedValue: '3000.00', actor: actorRef(), now: at(7) });
    const after = await stateOf(card.id);
    const [project] = await projectsOf(card.id);
    expectProjectFromPlan(project, plan);
    expect(after.events.filter((e) => e.type === 'CLOSED_WON')).toHaveLength(1);

    const again = await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), finalNegotiatedValue: '3000.00', actor: actorRef(), now: at(9) });
    expect(again.changed).toBe(false);
    expect(await stateOf(card.id)).toEqual(after);

    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    const { commercialPlanReader } = await import('@/lib/commercial/execucao-ports');
    const { buildCommercialEngineActor } = await import('@/lib/commercial/engine-actor');
    const { prisma } = await import('@/lib/prisma');
    expect(await commercialPlanReader.readConfirmedPlan(card.id)).toMatchObject({ cardId: card.id, units: PLAN_UNITS.map((unitCode) => expect.objectContaining({ unitCode })) });
    const existing = await prisma.$transaction((tx) => createProjectFromCardPlan(tx, { plans: commercialPlanReader }, card.id, buildCommercialEngineActor(actorRef()), at(10)));
    expect(existing.id).toBe(project.id);
    const projects = await projectsOf(card.id);
    expect(projects).toHaveLength(1);
    expect(projects[0].events).toHaveLength(project.events.length);
  });

  // ───────────────────────── Fechar de novo depois de reabrir (R11.12, R12.10) ─────────────────────────

  it('reabrir e fechar de novo mantém o Primeiro_Fechamento, não refaz RP_CONCLUDED e cria um novo Projeto só depois de cancelar o anterior', async () => {
    const { card, plan } = await cardInRp({ planConfirmed: true });
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '6000.00', finalNegotiatedValue: '6000.00', actor: actorRef(), now: at(7) });
    const firstClosing = (await eventsOf(card.id)).find((e) => e.type === 'CLOSED_WON')!;
    const [firstProject] = await projectsOf(card.id);

    await repo.reverseCommercialCard({ cardId: card.id, action: 'REOPEN', targetPhaseId: stage('RP'), justification: 'Revisar escopo.', actor: actorRef(), now: at(11) });
    const [cancelled] = await projectsOf(card.id);
    expect(cancelled.id).toBe(firstProject.id);
    expect(cancelled.status).toBe('CANCELADO');
    expect(cancelled.cancelledByReversal).toBe(true);
    const reversal = cancelled.events.filter((e) => e.type === 'COMMERCIAL_REVERSAL');
    expect(reversal).toHaveLength(1);
    expect(reversal[0].metadata).toMatchObject({ capacity: 'COMMERCIAL_EDITOR' });
    expect((await db.cardProjectPlan.findUniqueOrThrow({ where: { cardId: card.id } })).confirmed).toBe(false);

    // O plano voltou a rascunho: fechar de novo exige confirmá-lo outra vez, e a recusa não grava nada.
    const beforeRefusal = await stateOf(card.id);
    expect(await refused(repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), finalNegotiatedValue: '5500.00', justification: 'Ajuste de escopo.', actor: actorRef(), now: at(12) }))).toMatchObject({ status: 422 });
    expect(await stateOf(card.id)).toEqual(beforeRefusal);

    await confirmPlanAgain(card.id);
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), finalNegotiatedValue: '5500.00', justification: 'Ajuste de escopo.', actor: actorRef(), now: at(13) });

    const events = await eventsOf(card.id);
    const closings = events.filter((e) => e.type === 'CLOSED_WON');
    expect(closings).toHaveLength(2);
    expect(closings[0].id).toBe(firstClosing.id); // o mais antigo (Primeiro_Fechamento) continua o mesmo, intocado
    expect(closings[0].occurredAt.toISOString()).toBe(at(7).toISOString());
    expect(closings[1].occurredAt.toISOString()).toBe(at(13).toISOString());
    expect(closings[1].valueBefore?.toFixed(2)).toBe('6000.00'); // o original congelado não muda
    expect(closings[1].valueAfter?.toFixed(2)).toBe('5500.00');
    expect(events.filter((e) => e.type === 'RP_CONCLUDED')).toHaveLength(1); // o valor original é congelado uma só vez
    expect(events.filter((e) => e.type === 'REOPENED')).toHaveLength(1);
    const row = await db.card.findUniqueOrThrow({ where: { id: card.id } });
    expect(row.originalProposalValue?.toFixed(2)).toBe('6000.00');
    expect(row.finalNegotiatedValue?.toFixed(2)).toBe('5500.00');

    // Um Projeto cancelado (histórico) e exatamente um não cancelado, com os eventos de criação de autor comercial.
    const projects = await projectsOf(card.id);
    expect(projects).toHaveLength(2);
    expect(projects.filter((p) => p.status !== 'CANCELADO')).toHaveLength(1);
    const fresh = projects.find((p) => p.status !== 'CANCELADO')!;
    expect(fresh.id).not.toBe(firstProject.id);
    expectProjectFromPlan(fresh, plan);
  });

  // ───────────────────────── PERDIDO → GANHO direto (R11.14, D-74) ─────────────────────────

  it('PERDIDO → GANHO direto, sem RP concluída antes: RP_CONCLUDED (congela o original) e CLOSED_WON, sem LOST/REOPENED novos, e Projeto na mesma transação', async () => {
    const { card, plan } = await cardInRp({ planConfirmed: false });
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('PERDIDO'), lossReason: 'Sem orçamento agora.', actor: actorRef(), now: at(7) });
    expect(await phaseOf(card.id)).toBe(stage('PERDIDO'));
    const afterLoss = await eventsOf(card.id);
    expect(afterLoss.map((e) => e.type)).toEqual(['LOST']);

    // Plano em rascunho: o Fechamento é validado por inteiro e recusado sem gravar nada (R11.14).
    const before = await stateOf(card.id);
    expect(await refused(repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '8000.00', finalNegotiatedValue: '8000.00', actor: actorRef(), now: at(8) }))).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(await stateOf(card.id)).toEqual(before);
    expect(await phaseOf(card.id)).toBe(stage('PERDIDO'));
    expect(await db.project.count({ where: { cardId: card.id } })).toBe(0);

    await confirmPlanAgain(card.id);
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '8000.00', finalNegotiatedValue: '8000.00', actor: actorRef(), now: at(9) });
    expect(await phaseOf(card.id)).toBe(stage('GANHO'));

    const events = await eventsOf(card.id);
    const added = events.filter((e) => !afterLoss.some((old) => old.id === e.id));
    expect(added.map((e) => e.type).sort()).toEqual(['CLOSED_WON', 'RP_CONCLUDED']);
    expect(added.find((e) => e.type === 'RP_CONCLUDED')!.metadata).toMatchObject({ attachmentVersion: 1 });
    expect(events.filter((e) => e.type === 'LOST')).toHaveLength(1);
    expect(events.some((e) => e.type === 'REOPENED')).toBe(false);
    const closedWon = added.find((e) => e.type === 'CLOSED_WON')!;
    expect(closedWon.fromPhaseId).toBe(stage('PERDIDO'));
    expect(closedWon.toPhaseId).toBe(stage('GANHO'));
    const row = await db.card.findUniqueOrThrow({ where: { id: card.id } });
    expect(row.originalProposalValue?.toFixed(2)).toBe('8000.00');
    expect(row.finalNegotiatedValue?.toFixed(2)).toBe('8000.00');

    const projects = await projectsOf(card.id);
    expect(projects).toHaveLength(1);
    expectProjectFromPlan(projects[0], plan);
  });

  it('PERDIDO → GANHO direto com o valor original já congelado: só CLOSED_WON entra, o Primeiro_Fechamento é preservado e há um novo Projeto', async () => {
    const { card, plan } = await cardInRp({ planConfirmed: true });
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '7000.00', finalNegotiatedValue: '7000.00', actor: actorRef(), now: at(7) });
    await repo.reverseCommercialCard({ cardId: card.id, action: 'REOPEN', targetPhaseId: stage('RP'), justification: 'Cliente pediu revisão.', actor: actorRef(), now: at(8) });
    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('PERDIDO'), lossReason: 'Cliente desistiu.', actor: actorRef(), now: at(9) });
    expect(await phaseOf(card.id)).toBe(stage('PERDIDO'));
    await confirmPlanAgain(card.id);
    const before = await eventsOf(card.id);
    const firstClosing = before.find((e) => e.type === 'CLOSED_WON')!;

    await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), finalNegotiatedValue: '7000.00', actor: actorRef(), now: at(10) });
    expect(await phaseOf(card.id)).toBe(stage('GANHO'));

    const events = await eventsOf(card.id);
    const added = events.filter((e) => !before.some((old) => old.id === e.id));
    expect(added.map((e) => e.type)).toEqual(['CLOSED_WON']); // nunca LOST nem REOPENED, e sem novo RP_CONCLUDED
    expect(events.filter((e) => e.type === 'CLOSED_WON')[0].id).toBe(firstClosing.id);
    expect(events.filter((e) => e.type === 'LOST')).toHaveLength(1); // o da etapa anterior, preservado
    expect(events.filter((e) => e.type === 'REOPENED')).toHaveLength(1);

    const projects = await projectsOf(card.id);
    expect(projects).toHaveLength(2);
    expect(projects.filter((p) => p.status === 'CANCELADO')).toHaveLength(1);
    expectProjectFromPlan(projects.find((p) => p.status !== 'CANCELADO')!, plan);
  });
});
