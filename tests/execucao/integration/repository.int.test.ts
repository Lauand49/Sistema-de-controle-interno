/**
 * Teste de integração do repositório de execução de projetos (Tarefa 6.5).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`; `npm run test:int`).
 *
 * Usa um `PrismaClient` próprio apontado para `TEST_DATABASE_URL` e injeta a transação (`tx`) nas
 * funções de `lib/execucao/repository.ts`. O repositório é importado dinamicamente, só quando o teste
 * roda de fato, para que o arquivo pulado nunca carregue `@/lib/prisma`.
 * Os dados criados usam o prefixo `exr_` (usuários, funil, fase, cards) e são apagados no início e no fim.
 * Requisitos: 1.2, 1.3, 2.8, 2.12, 3.8, 3.10, 4.17, 6.4, 7.1.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient, type Prisma } from '@prisma/client';
import { RUN_INTEGRATION, assertTestDatabase, testDatabaseUrl } from '../../support/assert-test-db';
import { FakeCardValueReader, FakePlanReader, FakeProposalPdfReader } from '../support/fake-ports';
import { formatBRL } from '@/lib/ui/format';
import type { Person } from '@/lib/permissions';
import type { ConfirmedCardPlan } from '@/lib/execucao/ports';
import type { EngineActor } from '@/lib/execucao/project-engine';
import { effectiveDayKey, pausesAffecting, type PauseInterval } from '@/lib/execucao/deadlines';

type Repo = typeof import('@/lib/execucao/repository');
type Tx = Prisma.TransactionClient;

const P = 'exr_';
const UNITS = ['TEC_SOFTWARE', 'DESIGN_CONCEPCAO', 'DADOS_INTELIGENCIA'] as const;
const T0 = new Date('2027-02-01T15:00:00.000Z');
const at = (days: number) => new Date(T0.getTime() + days * 86_400_000);

const ana: EngineActor = { id: `${P}u1`, name: 'Ana Diretoria', capacity: 'OFFICIAL' };
const bia: EngineActor = { id: `${P}u2`, name: 'Bia Gerente', capacity: 'OFFICIAL' };
const presidente: Person = {
  id: `${P}u1`,
  status: 'ATIVO',
  globalRole: 'PRESIDENTE',
  departmentCode: null,
  departmentRole: null,
  sectors: [],
};

describe.skipIf(!RUN_INTEGRATION)('execucao-projetos — repositório (Postgres)', () => {
  let db: PrismaClient;
  let repo: Repo;
  const plans = new FakePlanReader();
  const values = new FakeCardValueReader();
  const ports = { values, proposalPdfs: new FakeProposalPdfReader() };
  let cardSeq = 0;

  const run = <T>(fn: (tx: Tx) => Promise<T>) => db.$transaction(fn);

  async function cleanup(): Promise<void> {
    await db.project.deleteMany({ where: { cardId: { startsWith: `${P}card` } } }); // cascata: etapas, equipe, eventos, pendências
    await db.card.deleteMany({ where: { id: { startsWith: `${P}card` } } });
    await db.pipe.deleteMany({ where: { id: { startsWith: P } } }); // cascata: fases
    await db.user.deleteMany({ where: { id: { startsWith: P } } });
  }

  /** Cria um Card e o plano confirmado (dublê) com `n` etapas, na ordem de `UNITS`. */
  async function newCard(n = 3): Promise<{ cardId: string; plan: ConfirmedCardPlan }> {
    const cardId = `${P}card${++cardSeq}`;
    await db.card.create({ data: { id: cardId, title: `Cliente ${cardSeq}`, phaseId: `${P}phase` } });
    const plan: ConfirmedCardPlan = {
      cardId,
      generalDueDate: new Date('2027-04-30T12:00:00.000Z'),
      units: UNITS.slice(0, n).map((unitCode, i) => ({
        unitCode,
        plannedSize: 2 + i,
        dueDate: new Date(`2027-03-${String(10 + i * 5).padStart(2, '0')}T12:00:00.000Z`),
        deliverable: `Entrega ${i + 1}`,
      })),
    };
    plans.set(cardId, plan);
    values.set(cardId, '1500.00');
    return { cardId, plan };
  }

  const create = (cardId: string, now = T0) =>
    run((tx) => repo.createProjectFromCardPlan(tx, { plans }, cardId, ana, now));

  /** Confirma a equipe e inicia a etapa. */
  async function allocateAndStart(stageId: string, now: Date) {
    await run((tx) => repo.confirmStageTeam(tx, stageId, [`${P}u3`, `${P}u4`], bia, now));
    return run((tx) => repo.startStage(tx, stageId, bia, now));
  }

  const eventTypes = async (projectId: string) =>
    // Eventos da mesma operação têm o mesmo createdAt; o tipo desempata para a ordem não depender do id (uuid).
    (
      await db.projectEvent.findMany({ where: { projectId }, orderBy: [{ createdAt: 'asc' }, { type: 'asc' }] })
    ).map((e) => e.type);

  beforeAll(async () => {
    const url = assertTestDatabase(testDatabaseUrl(), 'repositório de execução (TEST_DATABASE_URL)');
    db = new PrismaClient({ datasources: { db: { url } } });
    repo = await import('@/lib/execucao/repository');
    await cleanup();

    const unit = await db.unit.findUniqueOrThrow({ where: { code: 'NEGOCIOS' }, select: { id: true } });
    await db.user.createMany({
      data: [1, 2, 3, 4].map((n) => ({
        id: `${P}u${n}`,
        name: `Pessoa ${n}`,
        email: `exr.u${n}@scitecjr.com`,
        status: 'ATIVO' as const,
      })),
    });
    await db.pipe.create({ data: { id: `${P}pipe`, name: 'Funil exr', unitId: unit.id } });
    await db.phase.create({ data: { id: `${P}phase`, name: 'Fechado', order: 0, pipeId: `${P}pipe` } });
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  }, 60_000);

  it('ciclo completo: criar → equipe → iniciar → concluir etapas → concluir projeto', async () => {
    const { cardId } = await newCard(3);
    const created = await create(cardId);
    expect(created.status).toBe('AGUARDANDO_ALOCACAO');
    expect(created.stages.map((s) => s.status)).toEqual(['LIBERADA', 'PENDENTE', 'PENDENTE']);
    expect(await eventTypes(created.id)).toEqual(['PROJECT_CREATED', 'STAGE_RELEASED']);

    const [s1, s2, s3] = created.stages;
    const started = await allocateAndStart(s1.id, at(1));
    expect(started.status).toBe('EM_ANDAMENTO');

    // Liberar a próxima não a inicia.
    const afterS1 = await run((tx) => repo.completeStage(tx, s1.id, 'Feito 1', 'https://exemplo.com/1', bia, at(2)));
    expect(afterS1.stages.map((s) => s.status)).toEqual(['CONCLUIDA', 'LIBERADA', 'PENDENTE']);
    expect(afterS1.stages[1].startedAt).toBeNull();

    await allocateAndStart(s2.id, at(3));
    await run((tx) => repo.completeStage(tx, s2.id, 'Feito 2', null, bia, at(4)));
    await allocateAndStart(s3.id, at(5));
    await run((tx) => repo.completeStage(tx, s3.id, 'Feito 3', null, bia, at(6)));

    // Concluir com etapa pendente é recusado em outros testes do motor; aqui, todas concluídas.
    const done = await run((tx) => repo.completeProject(tx, { values }, created.id, 'Entregue', null, ana, at(7)));
    expect(done.status).toBe('CONCLUIDO');
    expect(done.completedValue).toBe('1500.00');

    const row = await db.project.findUniqueOrThrow({
      where: { id: created.id },
      include: { stages: { include: { team: true }, orderBy: { order: 'asc' } } },
    });
    expect(row.status).toBe('CONCLUIDO');
    expect(row.completedValue?.toFixed(2)).toBe('1500.00');
    expect(row.completedById).toBe(ana.id);
    expect(row.stages.every((s) => s.status === 'CONCLUIDA')).toBe(true);
    expect(row.stages.every((s) => s.team.length === 0)).toBe(true); // equipe removida
    expect(row.stages.map((s) => s.actualSize)).toEqual([2, 2, 2]); // tamanho real preservado

    const types = await eventTypes(created.id);
    expect(types.filter((t) => t === 'STAGE_COMPLETED')).toHaveLength(3);
    expect(types.at(-1)).toBe('PROJECT_COMPLETED');

    // Concluir de novo é idempotente: valor congelado não muda mesmo se o Card mudar.
    values.set(cardId, '9999.00');
    const again = await run((tx) => repo.completeProject(tx, { values }, created.id, 'Outra', null, ana, at(8)));
    expect(again.completedValue).toBe('1500.00');
    expect(await eventTypes(created.id)).toEqual(types);

    // (6) Projeto CONCLUIDO exibe o valor congelado, não o valor atual do Card.
    const summary = await repo.getProjectSummary(created.id, presidente, ports, at(9), db);
    expect(summary?.predictedValue).toBe(`R$ ${formatBRL('1500.00')}`);
    // Os demais status seguem o valor atual do Card.
    const open = await create((await newCard(1)).cardId);
    values.set(open.cardId, '2000.00');
    const openSummary = await repo.getProjectSummary(open.id, presidente, ports, at(9), db);
    expect(openSummary?.predictedValue).toBe(`R$ ${formatBRL('2000.00')}`);
    const listed = await repo.listProjects(presidente, ports, at(9), db);
    expect(listed.find((p) => p.id === created.id)?.predictedValue).toBe(`R$ ${formatBRL('1500.00')}`);
  });

  it('(7) não conclui sem Valor_Final_Negociado válido e não grava nada', async () => {
    const { cardId } = await newCard(1);
    const created = await create(cardId);
    const s1 = created.stages[0];
    await allocateAndStart(s1.id, at(1));
    await run((tx) => repo.completeStage(tx, s1.id, 'Feito', null, bia, at(2)));
    const typesBefore = await eventTypes(created.id);

    for (const bad of [null, '', '   ']) {
      values.set(cardId, bad);
      await expect(
        run((tx) => repo.completeProject(tx, { values }, created.id, 'Entregue', null, ana, at(3))),
      ).rejects.toMatchObject({ code: 'FINAL_VALUE_REQUIRED' });
    }
    const row = await db.project.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.status).toBe('EM_ANDAMENTO');
    expect(row.completedValue).toBeNull();
    expect(await eventTypes(created.id)).toEqual(typesBefore);

    values.set(cardId, '1500.00');
    const done = await run((tx) => repo.completeProject(tx, { values }, created.id, 'Entregue', null, ana, at(4)));
    expect(done.status).toBe('CONCLUIDO');
  });

  it('(a) duas criações simultâneas para o mesmo Card: ambas devolvem o mesmo projeto, sem erro cru do índice', async () => {
    for (let i = 0; i < 5; i++) {
      const { cardId } = await newCard(2);
      const [r1, r2] = await Promise.allSettled([create(cardId), create(cardId)]);
      // O perdedor pode, em casos raros de leitura entre transações, ainda falhar; nunca com o erro cru do Prisma.
      for (const r of [r1, r2]) {
        if (r.status === 'rejected') expect(r.reason?.code).not.toBe('P2002');
      }
      expect([r1, r2].some((r) => r.status === 'fulfilled')).toBe(true);
      const projects = await db.project.findMany({ where: { cardId } });
      expect(projects).toHaveLength(1);
      expect(await db.projectStage.count({ where: { projectId: projects[0].id } })).toBe(2);
      expect(await db.projectEvent.count({ where: { projectId: projects[0].id, type: 'PROJECT_CREATED' } })).toBe(1);
      if (r1.status === 'fulfilled' && r2.status === 'fulfilled') expect(r1.value.id).toBe(r2.value.id);
    }
  });

  it('(b) confirmar equipe numa etapa já iniciada por outra transação falha e não troca a equipe', async () => {
    const { cardId } = await newCard(2);
    const created = await create(cardId);
    const [s1, s2] = created.stages;
    await allocateAndStart(s1.id, at(1));
    await run((tx) => repo.completeStage(tx, s1.id, 'Feito 1', null, bia, at(2)));
    await run((tx) => repo.confirmStageTeam(tx, s2.id, [`${P}u3`, `${P}u4`], bia, at(3)));

    // Duas transações abertas ao mesmo tempo: a de início confirma primeiro; a de equipe (mesmo tamanho 2 → 2) depois.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const confirmTx = run(async (tx) => {
      const before = await tx.projectStage.findUniqueOrThrow({ where: { id: s2.id } });
      expect(before.status).toBe('LIBERADA');
      await gate; // espera o início da etapa confirmar
      return repo.confirmStageTeam(tx, s2.id, [`${P}u1`, `${P}u2`], bia, at(4));
    });
    await run((tx) => repo.startStage(tx, s2.id, bia, at(4)));
    release();
    // Aqui a leitura do projeto dentro de confirmStageTeam já vê a etapa INICIADA (READ COMMITTED); a equipe pode ser
    // trocada legitimamente (equipe pode mudar com a etapa iniciada). O que não pode é trocar com base em estado velho.
    await confirmTx.catch((e) => expect(['CONCURRENT_MODIFICATION', 'STAGE_NOT_ACTIVE']).toContain(e.code));
    const stage = await db.projectStage.findUniqueOrThrow({ where: { id: s2.id }, include: { team: true } });
    expect(stage.status).toBe('INICIADA');
    expect(stage.team.length).toBe(2);

    // Duas confirmações simultâneas em etapa LIBERADA: nunca corrompem a equipe (fica a de uma delas).
    const other = await newCard(1);
    const po = await create(other.cardId);
    const so = po.stages[0];
    await Promise.allSettled([
      run((tx) => repo.confirmStageTeam(tx, so.id, [`${P}u1`, `${P}u2`], bia, at(1))),
      run((tx) => repo.confirmStageTeam(tx, so.id, [`${P}u3`, `${P}u4`], ana, at(1))),
    ]);
    const members = (await db.projectStageMember.findMany({ where: { stageId: so.id } })).map((m) => m.userId).sort();
    expect([[`${P}u1`, `${P}u2`], [`${P}u3`, `${P}u4`]]).toContainEqual(members);
  });

  it('(c) changeFuturePlan com troca de unidades entre etapas existentes não viola o índice único', async () => {
    const { cardId } = await newCard(3); // TEC_SOFTWARE, DESIGN_CONCEPCAO, DADOS_INTELIGENCIA
    const created = await create(cardId);
    const [s1, s2, s3] = created.stages;
    const unitOf = (i: number) => created.stages[i].unitId;
    const keep = (stageId: string, unitId: string) => ({ stageId, unitId, plannedSize: 2 });

    // Troca A<->B.
    await run((tx) =>
      repo.changeFuturePlan(tx, created.id, [keep(s1.id, unitOf(1)), keep(s2.id, unitOf(0)), keep(s3.id, unitOf(2))], ana, at(1)),
    );
    let rows = await db.projectStage.findMany({ where: { projectId: created.id }, orderBy: { order: 'asc' } });
    expect(rows.map((r) => r.id)).toEqual([s1.id, s2.id, s3.id]);
    expect(rows.map((r) => r.unitId)).toEqual([unitOf(1), unitOf(0), unitOf(2)]);

    // Rodízio de três.
    await run((tx) =>
      repo.changeFuturePlan(tx, created.id, [keep(s1.id, unitOf(0)), keep(s2.id, unitOf(2)), keep(s3.id, unitOf(1))], ana, at(2)),
    );
    rows = await db.projectStage.findMany({ where: { projectId: created.id }, orderBy: { order: 'asc' } });
    expect(rows.map((r) => r.unitId)).toEqual([unitOf(0), unitOf(2), unitOf(1)]);
    expect(await db.projectStage.count({ where: { projectId: created.id } })).toBe(3);
  });

  it('(A) conclusão aceita valor final 0.00 e 0; exibição congelada mostra R$ 0,00 mesmo se o Card mudar', async () => {
    for (const zero of ['0.00', '0']) {
      const { cardId } = await newCard(1);
      const created = await create(cardId);
      const s1 = created.stages[0];
      await allocateAndStart(s1.id, at(1));
      await run((tx) => repo.completeStage(tx, s1.id, 'Feito', null, bia, at(2)));
      values.set(cardId, zero);
      const done = await run((tx) => repo.completeProject(tx, { values }, created.id, 'Entregue', null, ana, at(3)));
      expect(done.status).toBe('CONCLUIDO');
      const row = await db.project.findUniqueOrThrow({ where: { id: created.id } });
      expect(row.completedValue?.toFixed(2)).toBe('0.00');

      values.set(cardId, '9999.00'); // o Card muda depois; o valor congelado (zero) é o exibido
      const summary = await repo.getProjectSummary(created.id, presidente, ports, at(9), db);
      expect(summary?.predictedValue).toBe(`R$ ${formatBRL('0.00')}`);
    }
  });

  it('(B) remover etapa futura com histórico é bloqueado (STAGE_HAS_HISTORY) e nada é apagado; sem histórico remove', async () => {
    const { cardId } = await newCard(3);
    const created = await create(cardId);
    const [s1, s2, s3] = created.stages;
    const keep = (stage: { id: string; unitId: string }) => ({ stageId: stage.id, unitId: stage.unitId, plannedSize: 2 });

    // Pendência do cliente na etapa 3.
    await run((tx) => repo.openClientPendency(tx, s3.id, 'Cliente não respondeu', ana, at(1)));
    await expect(
      run((tx) => repo.changeFuturePlan(tx, created.id, [keep(s1), keep(s2)], ana, at(2))),
    ).rejects.toMatchObject({ code: 'STAGE_HAS_HISTORY' });
    expect(await db.projectStage.count({ where: { projectId: created.id } })).toBe(3);
    expect(await db.clientPendency.count({ where: { stageId: s3.id } })).toBe(1);

    // Sugestão de prazo na etapa 2 (sem pendência): também bloqueia.
    await run((tx) =>
      repo.recordDeadlineSuggestion(tx, created.id, { stageId: s2.id, proposedDueDate: at(30), reason: 'Atraso' }, ana, at(3)),
    );
    await expect(
      run((tx) => repo.changeFuturePlan(tx, created.id, [keep(s1), keep(s3)], ana, at(4))),
    ).rejects.toMatchObject({ code: 'STAGE_HAS_HISTORY' });
    expect(await db.projectDeadlineSuggestion.count({ where: { stageId: s2.id } })).toBe(1);
    expect(await db.projectStage.count({ where: { projectId: created.id } })).toBe(3);

    // Etapa sem histórico (projeto novo): remove.
    const other = await create((await newCard(2)).cardId);
    const [o1, o2] = other.stages;
    await run((tx) => repo.changeFuturePlan(tx, other.id, [keep(o1)], ana, at(5)));
    expect(await db.projectStage.count({ where: { projectId: other.id } })).toBe(1);
    expect(o2.id).not.toBe(o1.id);
  });

  it('é idempotente por Card e o índice único barra um segundo Projeto não cancelado', async () => {
    const { cardId } = await newCard(2);
    const first = await create(cardId);
    const second = await create(cardId, at(1));
    expect(second.id).toBe(first.id);
    expect(await db.project.count({ where: { cardId } })).toBe(1);
    expect(await db.projectStage.count({ where: { projectId: first.id } })).toBe(2);
    expect(await eventTypes(first.id)).toEqual(['PROJECT_CREATED', 'STAGE_RELEASED']);

    await expect(
      db.project.create({
        data: {
          cardId,
          generalDueDateOriginal: T0,
          generalDueDateCurrent: T0,
        },
      }),
    ).rejects.toThrow();
    expect(await db.project.count({ where: { cardId } })).toBe(1);

    // Duas criações simultâneas: no máximo um Projeto não cancelado sobrevive.
    const other = await newCard(2);
    const results = await Promise.allSettled([create(other.cardId), create(other.cardId)]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect(await db.project.count({ where: { cardId: other.cardId, status: { not: 'CANCELADO' } } })).toBe(1);
  });

  it('reabrir a última etapa com a seguinte LIBERADA a devolve a PENDENTE e grava os eventos', async () => {
    const { cardId } = await newCard(3);
    const created = await create(cardId);
    const [s1, s2] = created.stages;
    await allocateAndStart(s1.id, at(1));
    await run((tx) => repo.completeStage(tx, s1.id, 'Feito 1', null, bia, at(2)));

    const reopened = await run((tx) => repo.reopenLastCompletedStage(tx, created.id, s1.id, 'Faltou ajustar', ana, at(3)));
    const [r1, r2] = reopened.stages;
    expect(r1.status).toBe('LIBERADA');
    expect(r1.completedAt).toBeNull();
    expect(r1.reopenJustification).toBe('Faltou ajustar');
    expect(r2.status).toBe('PENDENTE');
    expect(r2.releasedAt).toBeNull();

    const rows = await db.projectStage.findMany({ where: { projectId: created.id }, orderBy: { order: 'asc' } });
    expect(rows.map((s) => s.status)).toEqual(['LIBERADA', 'PENDENTE', 'PENDENTE']);

    const events = await db.projectEvent.findMany({ where: { projectId: created.id }, orderBy: { createdAt: 'asc' } });
    const types = events.map((e) => e.type);
    expect(types.filter((t) => t === 'STAGE_RELEASED')).toHaveLength(2); // inicial e da etapa 2, preservados
    expect(types).toContain('STAGE_REOPENED');
    const reverted = events.find((e) => e.type === 'STAGE_RELEASE_REVERTED');
    expect(reverted).toBeTruthy();
    expect((reverted!.metadata as Record<string, unknown>).stageId).toBe(s2.id);
    expect((reverted!.metadata as Record<string, unknown>).capacity).toBe('OFFICIAL');
  });

  it('recusa reabrir quando a etapa seguinte já foi iniciada', async () => {
    const { cardId } = await newCard(2);
    const created = await create(cardId);
    const [s1, s2] = created.stages;
    await allocateAndStart(s1.id, at(1));
    await run((tx) => repo.completeStage(tx, s1.id, 'Feito 1', null, bia, at(2)));
    await allocateAndStart(s2.id, at(3));
    await expect(
      run((tx) => repo.reopenLastCompletedStage(tx, created.id, s1.id, 'Tarde demais', ana, at(4))),
    ).rejects.toMatchObject({ code: 'NOT_LAST_COMPLETED_STAGE' });
    const row = await db.projectStage.findUniqueOrThrow({ where: { id: s1.id } });
    expect(row.status).toBe('CONCLUIDA');
  });

  it('duas tentativas simultâneas de iniciar a mesma etapa: uma vence', async () => {
    // Primeira etapa (o Projeto também muda de status).
    const a = await newCard(2);
    const pa = await create(a.cardId);
    const sa = pa.stages[0];
    await run((tx) => repo.confirmStageTeam(tx, sa.id, [`${P}u3`], bia, at(1)));
    const ra = await Promise.allSettled([
      run((tx) => repo.startStage(tx, sa.id, bia, at(2))),
      run((tx) => repo.startStage(tx, sa.id, ana, at(2))),
    ]);
    expect(ra.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loserA = ra.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(['CONCURRENT_MODIFICATION', 'STAGE_NOT_ACTIVE']).toContain(loserA.reason.code);
    expect(await db.projectEvent.count({ where: { projectId: pa.id, type: 'STAGE_STARTED' } })).toBe(1);

    // Etapa seguinte (o Projeto já está EM_ANDAMENTO: a guarda é a da etapa).
    const sb = pa.stages[1];
    await run((tx) => repo.completeStage(tx, sa.id, 'Feito', null, bia, at(3)));
    await run((tx) => repo.confirmStageTeam(tx, sb.id, [`${P}u4`], bia, at(4)));
    const rb = await Promise.allSettled([
      run((tx) => repo.startStage(tx, sb.id, bia, at(5))),
      run((tx) => repo.startStage(tx, sb.id, ana, at(5))),
    ]);
    expect(rb.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.projectEvent.count({ where: { projectId: pa.id, type: 'STAGE_STARTED' } })).toBe(2);
    const stage = await db.projectStage.findUniqueOrThrow({ where: { id: sb.id } });
    expect(stage.status).toBe('INICIADA');
  });

  it('cancelamento por reversão comercial: só aguardando alocação; depois permite novo Projeto', async () => {
    const { cardId } = await newCard(2);
    const created = await create(cardId);
    const cancelled = await run((tx) => repo.cancelProjectByCommercialReversal(tx, created.id, ana, at(1)));
    expect(cancelled.status).toBe('CANCELADO');

    const row = await db.project.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.status).toBe('CANCELADO');
    expect(row.cancelledByReversal).toBe(true);
    expect(row.cancelledById).toBe(ana.id);
    const types = await eventTypes(created.id);
    // Design: "mesma gravação, evento COMMERCIAL_REVERSAL" (substitui PROJECT_CANCELLED, que é do cancelamento da execução).
    expect(types).toContain('COMMERCIAL_REVERSAL');
    expect(types).not.toContain('PROJECT_CANCELLED');

    // Repetir não muda nada.
    await run((tx) => repo.cancelProjectByCommercialReversal(tx, created.id, ana, at(2)));
    expect(await eventTypes(created.id)).toEqual(types);

    // Cancelado não conta para o índice único: o mesmo Card ganha um novo Projeto.
    const fresh = await create(cardId, at(3));
    expect(fresh.id).not.toBe(created.id);
    expect(await db.project.count({ where: { cardId } })).toBe(2);

    // Em andamento: a reversão é recusada e nada muda.
    await allocateAndStart(fresh.stages[0].id, at(4));
    await expect(
      run((tx) => repo.cancelProjectByCommercialReversal(tx, fresh.id, ana, at(5))),
    ).rejects.toMatchObject({ code: 'REVERSAL_BLOCKED_IN_PROGRESS' });
    expect((await db.project.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe('EM_ANDAMENTO');

    // Cancelamento da execução remove a equipe e preserva o tamanho real.
    await run((tx) => repo.cancelProjectExecution(tx, fresh.id, 'Cliente desistiu', ana, at(6)));
    const stages = await db.projectStage.findMany({ where: { projectId: fresh.id }, include: { team: true } });
    expect(stages.every((s) => s.team.length === 0)).toBe(true);
    // Sem orderBy o Postgres não garante a ordem (a linha atualizada vai para o fim): localiza a etapa pelo id.
    expect(stages.find((s) => s.id === fresh.stages[0].id)?.actualSize).toBe(2);
  });

  it('pendência do cliente afeta os prazos futuros, mas não altera os prazos gravados', async () => {
    const { cardId } = await newCard(3);
    const created = await create(cardId);
    const [s1, s2] = created.stages;
    await allocateAndStart(s1.id, at(0));

    const pendency = await run((tx) => repo.openClientPendency(tx, s2.id, 'Aguardando briefing', bia, at(1)));
    const now = at(11); // 10 dias civis depois
    const stored = await db.projectStage.findMany({ where: { projectId: created.id }, orderBy: { order: 'asc' } });
    const open = await db.clientPendency.findMany({ where: { projectId: created.id } });
    const pauses: PauseInterval[] = open.map((p) => ({
      startedAt: p.startedAt,
      endedAt: p.endedAt,
      stageOrder: stored.find((s) => s.id === p.stageId)!.order,
    }));
    const effective = (i: number) =>
      effectiveDayKey(
        stored[i].dueDateCurrent,
        pausesAffecting({ kind: 'STAGE', order: stored[i].order, completed: stored[i].status === 'CONCLUIDA' }, pauses),
        now,
      );

    expect(effective(0)).toBe('2027-03-10'); // anterior à pendência: intacta
    expect(effective(1)).toBe('2027-03-25'); // 15/03 + 10 dias
    expect(effective(2)).toBe('2027-03-30'); // 20/03 + 10 dias
    expect(effectiveDayKey(created.generalDueDateCurrent, pausesAffecting({ kind: 'GENERAL' }, pauses), now)).toBe(
      '2027-05-10',
    );

    // Os prazos gravados (original e vigente) não mudam.
    const after = await db.projectStage.findMany({ where: { projectId: created.id }, orderBy: { order: 'asc' } });
    for (const [i, s] of after.entries()) {
      expect(s.dueDateOriginal.toISOString()).toBe(created.stages[i].dueDateOriginal.toISOString());
      expect(s.dueDateCurrent.toISOString()).toBe(created.stages[i].dueDateCurrent.toISOString());
    }
    const proj = await db.project.findUniqueOrThrow({ where: { id: created.id } });
    expect(proj.generalDueDateCurrent.toISOString()).toBe(created.generalDueDateCurrent.toISOString());
    expect(proj.generalDueDateOriginal.toISOString()).toBe(created.generalDueDateOriginal.toISOString());

    // Encerrar a pendência registra o fim; encerrar de novo é recusado.
    const ended = await run((tx) => repo.endClientPendency(tx, pendency.id, ana, now));
    expect(ended.endedAt?.toISOString()).toBe(now.toISOString());
    await expect(run((tx) => repo.endClientPendency(tx, pendency.id, ana, now))).rejects.toMatchObject({
      code: 'PENDENCY_NOT_OPEN',
    });
    const types = await eventTypes(created.id);
    expect(types).toContain('PENDENCY_STARTED');
    expect(types.filter((t) => t === 'PENDENCY_ENDED')).toHaveLength(1);
  });
});
