/**
 * Tarefa 10.2 (Properties 9 e 10; Requisito 3.5): Movimentações simultâneas do MESMO Card e idempotência.
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Usa o handler real `PATCH /api/cards/[id]/move` (que chama `moveCommercialCard` em transação Serializable) e as
 * funções reais do repositório, com `@/auth` simulado e `withAuth` lendo o ator do banco.
 *
 * Como a corrida é forçada (sem alterar código de produção): os Cards "lentos" têm id `<prefixo>slow…` e um trigger
 * `BEFORE INSERT ON "Project"`, criado só neste banco de teste e restrito a esse padrão de id, dorme 1,5 s na criação do
 * Projeto do Fechamento. Todas as N requisições leem o Card ainda na RP e entram na transação; a vencedora segura a
 * linha do Card durante o sono e as demais, que já têm o snapshot da fase antiga, falham ao gravar (40001/P2034 ou
 * `updateMany` com `count 0`), o que a rota devolve como 409 `CONCURRENT_MODIFICATION`.
 *
 * Requisitos: 3.5, 3.6 (exatamente uma Movimentação aplicada; sem evento ou atividade duplicados).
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

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — Movimentações simultâneas e idempotência (Postgres)', () => {
  const prefix = uniquePrefix('conc');
  const fnName = `${prefix}slow_project_fn`;
  const triggerName = `${prefix}slow_project_trg`;
  let db: PrismaClient;
  let fx: Fixtures;
  let funnel: FunnelFixture;
  let pres: UserFixture;
  let repo: Awaited<ReturnType<typeof loadRepository>>;
  let moveRoute: { PATCH: unknown };
  let seq = 0;

  const actorRef = () => ({ id: pres.id, name: pres.name });
  const closeBody = () => ({ targetPhaseId: funnel.phases.GANHO.id, originalProposalValue: '7000.00', finalNegotiatedValue: '7000.00' });

  /** Card "lento" pronto para fechar: na RP, com RD realizada, PDF da proposta e plano confirmado. */
  async function slowCardReadyToClose(): Promise<string> {
    const id = `${prefix}slow_card_${++seq}`;
    await db.card.create({ data: { id, title: `Cliente lento ${seq}`, phaseId: funnel.phases.REUNIAO_MARCADA.id } });
    await fx.meeting(id, 'RD', pres, { scheduledAt: at(1), heldAt: at(2) });
    await repo.moveCommercialCard({ cardId: id, targetPhaseId: funnel.phases.RD.id, actor: actorRef() });
    await repo.moveCommercialCard({ cardId: id, targetPhaseId: funnel.phases.RP.id, fieldValues: { [funnel.diagnosticFieldId]: 'Conclusões do diagnóstico.' }, actor: actorRef() });
    await fx.meeting(id, 'RP', pres, { scheduledAt: at(4), heldAt: at(5) });
    await fx.proposalAttachment(id, 1, pres, pdfBytes(`proposta-${id}`));
    await fx.plan(id, pres);
    return id;
  }

  async function snapshot(cardId: string) {
    const card = await db.card.findUniqueOrThrow({ where: { id: cardId } });
    const events = await db.commercialEvent.findMany({ where: { cardId }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] });
    const activities = await db.cardActivity.findMany({ where: { cardId }, orderBy: { createdAt: 'asc' } });
    return { card, events, activities, projects: await db.project.count({ where: { cardId } }) };
  }

  const phaseChangesInto = (activities: { type: string; metadata: string | null }[], phaseId: string) =>
    activities.filter((a) => a.type === 'PHASE_CHANGE' && a.metadata && JSON.parse(a.metadata).toPhaseId === phaseId);

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    // Pool maior que o número de requisições simultâneas, para que todas entrem na transação antes da vencedora gravar.
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set('connection_limit', '12');
    process.env.DATABASE_URL = url.toString();
    repo = await loadRepository();
    moveRoute = await import('@/app/api/cards/[id]/move/route');
    pres = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    funnel = await fx.funnel();
    await db.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION "${fnName}"() RETURNS trigger AS $$ BEGIN IF NEW."cardId" LIKE '${prefix}slow%' THEN PERFORM pg_sleep(1.5); END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`,
    );
    await db.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" BEFORE INSERT ON "Project" FOR EACH ROW EXECUTE FUNCTION "${fnName}"()`);
  }, 300_000);

  afterAll(async () => {
    if (!db) return;
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON "Project"`).catch(() => undefined);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fnName}"()`).catch(() => undefined);
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  // ───────────────────────── Property 10: uma só aplicada, as demais 409 ─────────────────────────

  it.each([2, 5])('%i Movimentações simultâneas do mesmo Card (mesma fase lida): exatamente uma aplicada, as outras 409 CONCURRENT_MODIFICATION (R3.5; Property 10)', async (n) => {
    const cardId = await slowCardReadyToClose();
    const before = await snapshot(cardId);
    expect(before.card.phaseId).toBe(funnel.phases.RP.id);
    expect(before.projects).toBe(0);

    const results = await Promise.all(
      Array.from({ length: n }, () => callRoute(pres.id, moveRoute.PATCH, { method: 'PATCH', params: { id: cardId }, json: closeBody() })),
    );

    const applied = results.filter((res) => res.status === 200);
    const conflicts = results.filter((res) => res.status === 409);
    expect(applied, JSON.stringify(results.map((res) => [res.status, res.body?.code ?? res.body?.error]))).toHaveLength(1);
    expect(conflicts).toHaveLength(n - 1);
    for (const res of conflicts) expect(res.body.code).toBe('CONCURRENT_MODIFICATION');
    expect(applied[0].body.phaseId).toBe(funnel.phases.GANHO.id);

    const after = await snapshot(cardId);
    expect(after.card.phaseId).toBe(funnel.phases.GANHO.id);
    expect(after.card.originalProposalValue?.toFixed(2)).toBe('7000.00');
    expect(after.card.finalNegotiatedValue?.toFixed(2)).toBe('7000.00');

    // Um só PHASE_CHANGE para o destino e um só conjunto de eventos do Fechamento.
    expect(phaseChangesInto(after.activities, funnel.phases.GANHO.id)).toHaveLength(1);
    expect(after.activities.length).toBe(before.activities.length + 1);
    const newEvents = after.events.filter((event) => !before.events.some((old) => old.id === event.id));
    expect(newEvents.map((event) => event.type).sort()).toEqual(['CLOSED_WON', 'RP_CONCLUDED']);
    expect(after.events.filter((event) => event.type === 'CLOSED_WON')).toHaveLength(1);
    expect(after.events.filter((event) => event.type === 'RP_CONCLUDED')).toHaveLength(1);
    expect(after.projects).toBe(1);
  }, 120_000);

  it('Movimentações simultâneas diretas no repositório: nenhuma segunda aplicação, nenhum efeito duplicado', async () => {
    const cardId = await slowCardReadyToClose();
    const before = await snapshot(cardId);
    const settled = await Promise.allSettled(
      Array.from({ length: 3 }, () => repo.moveCommercialCard({ cardId, targetPhaseId: funnel.phases.GANHO.id, originalProposalValue: '7000.00', finalNegotiatedValue: '7000.00', actor: actorRef() })),
    );
    const fulfilled = settled.filter((item) => item.status === 'fulfilled') as PromiseFulfilledResult<{ changed: boolean }>[];
    expect(fulfilled.filter((item) => item.value.changed)).toHaveLength(1);
    for (const item of settled) {
      if (item.status !== 'rejected') continue;
      const e = item.reason as { code?: string };
      expect(['P2034', 'CONCURRENT_MODIFICATION'], String(item.reason)).toContain(e.code);
    }
    const after = await snapshot(cardId);
    expect(phaseChangesInto(after.activities, funnel.phases.GANHO.id)).toHaveLength(1);
    expect(after.events.length).toBe(before.events.length + 2);
    expect(after.projects).toBe(1);
  }, 120_000);

  // ───────────────────────── Property 9: idempotência ─────────────────────────

  it('repetir a mesma Movimentação (já na Etapa destino) não muda nada: sem novo evento, atividade, Projeto ou alteração do Card (Property 9)', async () => {
    const cardId = await slowCardReadyToClose();
    const first = await callRoute(pres.id, moveRoute.PATCH, { method: 'PATCH', params: { id: cardId }, json: closeBody() });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const settled = await snapshot(cardId);

    // Repetição sequencial pela rota e pelo repositório.
    const again = await callRoute(pres.id, moveRoute.PATCH, { method: 'PATCH', params: { id: cardId }, json: closeBody() });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.phaseId).toBe(funnel.phases.GANHO.id);
    const viaRepo = await repo.moveCommercialCard({ cardId, targetPhaseId: funnel.phases.GANHO.id, originalProposalValue: '9999.00', finalNegotiatedValue: '9999.00', actor: actorRef() });
    expect(viaRepo.changed).toBe(false);

    // Repetição simultânea também é inofensiva.
    const parallel = await Promise.all(Array.from({ length: 4 }, () => callRoute(pres.id, moveRoute.PATCH, { method: 'PATCH', params: { id: cardId }, json: closeBody() })));
    for (const res of parallel) expect(res.status, JSON.stringify(res.body)).toBe(200);

    const after = await snapshot(cardId);
    expect(after.card).toEqual(settled.card); // inclusive updatedAt e valores congelados (o 9999.00 não substitui)
    expect(after.events).toEqual(settled.events);
    expect(after.activities).toEqual(settled.activities);
    expect(after.projects).toBe(1);
    expect(after.events.filter((event) => event.type === 'CLOSED_WON')).toHaveLength(1);
  }, 120_000);
});
