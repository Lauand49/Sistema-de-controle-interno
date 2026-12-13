/**
 * Tarefa 10.3 (Property 11; Requisitos 3.6, 6.7, 11.x): atomicidade do Fechamento.
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * `moveCommercialCard` grava fase, valores de campo, valores do Card, `CommercialEvent` e `CardActivity` e SÓ DEPOIS cria
 * o Projeto (`createProjectFromCardPlan`), tudo na mesma transação Serializable. Se a criação do Projeto falha, nada pode
 * ficar gravado. Sem alterar código de produção, a falha é provocada no banco de teste:
 *
 *  - erro CONHECIDO: plano `confirmed = true` mas sem `generalDueDate`. O gate (que só olha `confirmed`) deixa passar,
 *    `readConfirmedPlan` devolve `null` e o serviço lança `NO_CONFIRMED_PLAN`, que o repositório traduz em 422 com orientação.
 *  - erro INESPERADO: trigger `BEFORE INSERT ON "Project"` (criado só neste banco de teste e restrito a Cards cujo id começa
 *    por `<prefixo>boom`) que lança exceção; a falha é do próprio banco, durante o `INSERT` do Projeto, e a rota responde 500 genérico.
 *
 * Em ambos os casos o teste confere o estado completo antes e depois e que, corrigida a causa, a mesma Movimentação funciona
 * (o Card não ficou meio movido).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  RUN_INTEGRATION,
  at,
  callRoute,
  cleanupCommercial,
  createFixtures,
  loadRepository,
  openCommercialDb,
  pdfBytes,
  uniquePrefix,
  type FunnelFixture,
  type Fixtures,
  type UserFixture,
} from './support';

vi.mock('server-only', () => ({}));
vi.mock('@/auth', async () => (await import('./support')).authModuleMock());

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — atomicidade do Fechamento (Postgres)', () => {
  const prefix = uniquePrefix('atom');
  const fnName = `${prefix}boom_project_fn`;
  const triggerName = `${prefix}boom_project_trg`;
  let db: PrismaClient;
  let fx: Fixtures;
  let funnel: FunnelFixture;
  let pres: UserFixture;
  let repo: Awaited<ReturnType<typeof loadRepository>>;
  let moveRoute: { PATCH: unknown };
  let seq = 0;

  const actorRef = () => ({ id: pres.id, name: pres.name });
  const CHANGED_DIAGNOSTIC = 'Texto novo que NÃO pode persistir.';
  const closeBody = () => ({
    targetPhaseId: funnel.phases.GANHO.id,
    originalProposalValue: '7000.00',
    finalNegotiatedValue: '6500.00',
    justification: 'Desconto negociado na reunião.', // valor final ≠ original exige justificativa (R10.x); sem ela a recusa seria outra
    fieldValues: { [funnel.diagnosticFieldId]: CHANGED_DIAGNOSTIC },
  });

  /** Card na RP, pronto para fechar, sem plano (cada teste cria o seu). `boom` usa o padrão de id que o trigger de falha reconhece. */
  async function readyCard(kind: 'plain' | 'boom'): Promise<string> {
    const id = `${prefix}${kind === 'boom' ? 'boom_card_' : 'card_'}${++seq}`;
    await db.card.create({ data: { id, title: `Cliente ${kind} ${seq}`, phaseId: funnel.phases.REUNIAO_MARCADA.id } });
    await fx.meeting(id, 'RD', pres, { scheduledAt: at(1), heldAt: at(2) });
    await repo.moveCommercialCard({ cardId: id, targetPhaseId: funnel.phases.RD.id, actor: actorRef() });
    await repo.moveCommercialCard({ cardId: id, targetPhaseId: funnel.phases.RP.id, fieldValues: { [funnel.diagnosticFieldId]: 'Conclusões do diagnóstico.' }, actor: actorRef() });
    await fx.meeting(id, 'RP', pres, { scheduledAt: at(4), heldAt: at(5) });
    await fx.proposalAttachment(id, 1, pres, pdfBytes(`proposta-${id}`));
    return id;
  }

  /** Tudo o que a Movimentação grava ou poderia gravar. */
  async function stateOf(cardId: string) {
    return {
      card: await db.card.findUniqueOrThrow({ where: { id: cardId } }), // fase, valores originais/finais e updatedAt
      fieldValues: await db.cardFieldValue.findMany({ where: { cardId }, orderBy: { fieldId: 'asc' } }),
      events: await db.commercialEvent.findMany({ where: { cardId }, orderBy: { id: 'asc' } }),
      activities: await db.cardActivity.findMany({ where: { cardId }, orderBy: { id: 'asc' } }),
      projects: await db.project.findMany({ where: { cardId } }),
      stages: await db.projectStage.count({ where: { project: { cardId } } }),
      plan: await db.cardProjectPlan.findUnique({ where: { cardId }, include: { units: { orderBy: { order: 'asc' } } } }),
    };
  }

  function expectNothingPersisted(before: Awaited<ReturnType<typeof stateOf>>, after: Awaited<ReturnType<typeof stateOf>>) {
    expect(after.card.phaseId).toBe(funnel.phases.RP.id);
    expect(after.card.originalProposalValue).toBeNull();
    expect(after.card.finalNegotiatedValue).toBeNull();
    expect(after.fieldValues.find((value) => value.fieldId === funnel.diagnosticFieldId)?.value).toBe('Conclusões do diagnóstico.');
    expect(after.events.some((event) => event.type === 'RP_CONCLUDED' || event.type === 'CLOSED_WON')).toBe(false);
    expect(after.projects).toHaveLength(0);
    expect(after.stages).toBe(0);
    expect(after).toEqual(before); // nada mais mudou (inclusive updatedAt, atividades e plano)
  }

  /** Depois da correção da causa, a mesma Movimentação funciona e deixa um único conjunto de efeitos. */
  async function expectRetrySucceeds(cardId: string) {
    const res = await callRoute(pres.id, moveRoute.PATCH, { method: 'PATCH', params: { id: cardId }, json: closeBody() });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const after = await stateOf(cardId);
    expect(after.card.phaseId).toBe(funnel.phases.GANHO.id);
    expect(after.card.originalProposalValue?.toFixed(2)).toBe('7000.00');
    expect(after.card.finalNegotiatedValue?.toFixed(2)).toBe('6500.00');
    expect(after.fieldValues.find((value) => value.fieldId === funnel.diagnosticFieldId)?.value).toBe(CHANGED_DIAGNOSTIC);
    expect(after.events.filter((event) => event.type === 'CLOSED_WON')).toHaveLength(1);
    expect(after.events.filter((event) => event.type === 'RP_CONCLUDED')).toHaveLength(1);
    expect(after.activities.filter((a) => a.type === 'PHASE_CHANGE' && a.metadata && JSON.parse(a.metadata).toPhaseId === funnel.phases.GANHO.id)).toHaveLength(1);
    expect(after.projects).toHaveLength(1);
  }

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    repo = await loadRepository();
    moveRoute = await import('@/app/api/cards/[id]/move/route');
    pres = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    funnel = await fx.funnel();
    // A função só falha para Cards `<prefixo>boom…`; o trigger é criado e removido dentro do teste que o usa.
    await db.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION "${fnName}"() RETURNS trigger AS $$ BEGIN IF NEW."cardId" LIKE '${prefix}boom%' THEN RAISE EXCEPTION 'falha_injetada_no_insert_do_projeto'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`,
    );
  }, 300_000);

  afterAll(async () => {
    if (!db) return;
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON "Project"`).catch(() => undefined);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fnName}"()`).catch(() => undefined);
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  // ───────────────────────── Erro conhecido: NO_CONFIRMED_PLAN → 422 (R6.7) ─────────────────────────

  it('plano confirmado sem prazo geral: 422 com orientação e NADA da Movimentação persiste (Property 11)', async () => {
    const cardId = await readyCard('plain');
    const plan = await fx.plan(cardId, pres, { confirmed: true });
    await db.cardProjectPlan.update({ where: { id: plan.id }, data: { generalDueDate: null } }); // gate passa (confirmed), o leitor do plano devolve null
    const before = await stateOf(cardId);
    expect(before.plan?.confirmed).toBe(true);

    const res = await callRoute(pres.id, moveRoute.PATCH, { method: 'PATCH', params: { id: cardId }, json: closeBody() });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(res.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(res.body.error).toMatch(/plano do projeto n[ãa]o est[áa] confirmado/i);
    expect(res.body.error).toMatch(/confirme o plano antes de fechar/i);
    expectNothingPersisted(before, await stateOf(cardId));

    // Mesma recusa direto no repositório (a transação lança e reverte).
    let refusal: { code?: string; status?: number } | null = null;
    try {
      await repo.moveCommercialCard({ cardId, targetPhaseId: funnel.phases.GANHO.id, originalProposalValue: '7000.00', finalNegotiatedValue: '6500.00', justification: closeBody().justification, fieldValues: closeBody().fieldValues, actor: actorRef() });
    } catch (error) {
      refusal = error as { code?: string; status?: number };
    }
    expect(refusal).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expectNothingPersisted(before, await stateOf(cardId));

    // Corrigido o plano (prazo geral informado), o mesmo Fechamento passa por inteiro.
    await db.cardProjectPlan.update({ where: { id: plan.id }, data: { generalDueDate: new Date('2030-04-30T12:00:00.000Z') } });
    await expectRetrySucceeds(cardId);
  }, 120_000);

  // ───────────────────────── Erro inesperado: 500 genérico, sem gravação parcial ─────────────────────────

  it('falha do banco ao criar o Projeto: 500 genérico, sem vazar detalhe, e NADA da Movimentação persiste (Property 11)', async () => {
    const cardId = await readyCard('boom');
    await fx.plan(cardId, pres, { confirmed: true });
    const before = await stateOf(cardId);
    await db.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" BEFORE INSERT ON "Project" FOR EACH ROW EXECUTE FUNCTION "${fnName}"()`);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const res = await callRoute(pres.id, moveRoute.PATCH, { method: 'PATCH', params: { id: cardId }, json: closeBody() });
      expect(res.status, JSON.stringify(res.body)).toBe(500);
      expect(res.body).toEqual({ error: 'Erro interno do servidor.' });
      expect(JSON.stringify(res.body)).not.toMatch(/falha_injetada|Project|prisma/i);
      expect(logged).toHaveBeenCalled(); // o erro real fica só no log do servidor
    } finally {
      logged.mockRestore();
    }
    // O Projeto era a última escrita da transação: fase, valores, evento e atividade já tinham sido gravados e foram revertidos.
    expectNothingPersisted(before, await stateOf(cardId));

    // Removida a causa da falha, o mesmo Fechamento funciona.
    await db.$executeRawUnsafe(`DROP TRIGGER "${triggerName}" ON "Project"`);
    await expectRetrySucceeds(cardId);
  }, 120_000);
});
