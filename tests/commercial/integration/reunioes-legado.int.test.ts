/**
 * Tarefa 10.8 (e prova de persistência da 2.16 / Property 23): reuniões, Card criado direto na RP e Card legado em Ganho.
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Usa as funções reais de `lib/commercial/repository.ts` (movimentação) e os handlers reais das rotas de Card
 * (`meetings`, `hide`, `document`, `attachment/[purpose]`, `reopen`, `cancel`, `value-adjustment`, `move`), com `@/auth`
 * simulado e `withAuth` lendo o ator do banco. Todos os ids criados começam por um prefixo único, apagado no início e no fim.
 *
 * Requisitos: 4.1, 4.3, 4.10, 4.12, 4.15, 4.16, 4.17, 5.1, 5.3, 5.10, 6.12, 9.12, 12.9, 12.16, 14.1, 15.14.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  RUN_INTEGRATION,
  callRoute,
  cleanupCommercial,
  createFixtures,
  fileForm,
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

type Routes = Record<string, any>;

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — reuniões, criado direto na RP e legado em Ganho (Postgres)', () => {
  const prefix = uniquePrefix('reu');
  let db: PrismaClient;
  let fx: Fixtures;
  let funnel: FunnelFixture;
  let pres: UserFixture;
  let repo: Awaited<ReturnType<typeof loadRepository>>;
  let r: Routes;

  const actorRef = () => ({ id: pres.id, name: pres.name });
  const stage = (key: keyof FunnelFixture['phases']) => funnel.phases[key].id;

  /** Roda a operação e devolve a recusa do repositório (código, status e mensagem); falha se ela passar. */
  async function refused(operation: Promise<unknown>): Promise<{ code?: string; status?: number; message: string }> {
    try {
      await operation;
    } catch (error) {
      const e = error as { code?: string; status?: number; message?: string };
      return { code: e.code, status: e.status, message: e.message ?? '' };
    }
    throw new Error('A operação deveria ter sido recusada.');
  }

  const phaseOf = async (cardId: string) => (await db.card.findUniqueOrThrow({ where: { id: cardId }, select: { phaseId: true } })).phaseId;
  const eventTypes = async (cardId: string) => (await db.commercialEvent.findMany({ where: { cardId }, orderBy: { occurredAt: 'asc' } })).map((e) => e.type);

  /** Tudo o que uma recusa não pode alterar. */
  async function stateOf(cardId: string) {
    return {
      card: await db.card.findUniqueOrThrow({ where: { id: cardId } }),
      events: await db.commercialEvent.findMany({ where: { cardId }, orderBy: { id: 'asc' } }),
      activities: await db.cardActivity.count({ where: { cardId } }),
      meetings: await db.cardMeeting.count({ where: { cardId } }),
      plans: await db.cardProjectPlan.findMany({ where: { cardId }, include: { units: { orderBy: { order: 'asc' } } } }),
      projects: await db.project.count({ where: { cardId } }),
    };
  }

  const dateTime = (date: string, time = '10:00') => ({ date, time });

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    repo = await loadRepository();
    r = {
      meetings: await import('@/app/api/cards/[id]/meetings/route'),
      hide: await import('@/app/api/cards/[id]/meetings/[meetingId]/hide/route'),
      document: await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route'),
      attachment: await import('@/app/api/cards/[id]/attachment/[purpose]/route'),
      reopen: await import('@/app/api/cards/[id]/reopen/route'),
      cancel: await import('@/app/api/cards/[id]/cancel/route'),
      adjust: await import('@/app/api/cards/[id]/value-adjustment/route'),
      move: await import('@/app/api/cards/[id]/move/route'),
      aggregates: await import('@/lib/dashboards/commercial-repository'),
    };
    pres = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    funnel = await fx.funnel();
  }, 300_000);

  afterAll(async () => {
    if (!db) return;
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  // ───────────────────────── Etapas e reuniões (R4.1, R4.3, R4.10) ─────────────────────────

  it('reunião só marcada não libera a saída da RD; registrada a realização, libera (R4.1, R5.1)', async () => {
    const card = await fx.card(funnel, 'RD');
    const meeting = await fx.meeting(card.id, 'RD', pres, { scheduledAt: new Date('2030-05-01T13:00:00.000Z') });
    const move = () => repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RP'), fieldValues: { [funnel.diagnosticFieldId]: 'Conclusões.' }, actor: actorRef() });

    const before = await stateOf(card.id);
    const refusal = await refused(move());
    expect(refusal).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(refusal.message).toMatch(/realização da reunião de diagnóstico/i);
    expect(await stateOf(card.id)).toEqual(before);

    await db.cardMeeting.update({ where: { id: meeting.id }, data: { heldAt: new Date('2030-05-01T14:00:00.000Z') } });
    const moved = await move();
    expect(moved.changed).toBe(true);
    expect(await phaseOf(card.id)).toBe(stage('RP'));
  });

  it('a saída de REUNIAO_MARCADA exige reunião RD com data marcada (R4.3)', async () => {
    const card = await fx.card(funnel, 'REUNIAO_MARCADA');
    const move = () => repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RD'), actor: actorRef() });
    const expectRefused = async (label: string) => {
      const before = await stateOf(card.id);
      const refusal = await refused(move());
      expect(refusal, label).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
      expect(refusal.message, label).toMatch(/agendar a reunião de diagnóstico/i);
      expect(await stateOf(card.id), label).toEqual(before);
      expect(await phaseOf(card.id), label).toBe(stage('REUNIAO_MARCADA'));
    };

    await expectRefused('sem nenhuma reunião');
    await fx.meeting(card.id, 'RD', pres, { heldAt: new Date('2030-05-02T13:00:00.000Z') }); // RD sem data marcada
    await expectRefused('RD sem scheduledAt');
    await fx.meeting(card.id, 'RP', pres, { scheduledAt: new Date('2030-05-03T13:00:00.000Z') }); // marcada, mas é RP
    await expectRefused('só RP marcada');
    const hidden = await fx.meeting(card.id, 'RD', pres, { scheduledAt: new Date('2030-05-04T13:00:00.000Z') });
    await db.cardMeeting.update({ where: { id: hidden.id }, data: { hiddenAt: new Date(), hiddenByName: 'x', hiddenReason: 'teste' } });
    await expectRefused('RD marcada, mas oculta');

    await fx.meeting(card.id, 'RD', pres, { scheduledAt: new Date('2030-05-05T13:00:00.000Z') });
    const moved = await repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('RD'), actor: actorRef() });
    expect(moved.changed).toBe(true);
    expect(await phaseOf(card.id)).toBe(stage('RD'));
  });

  it('agendar a RP com o Card na RD não muda a Etapa nem grava evento comercial (R4.10)', async () => {
    const card = await fx.card(funnel, 'RD');
    const res = await callRoute(pres.id, r.meetings.POST, { params: { id: card.id }, json: { type: 'RP', scheduled: dateTime('2030-06-10', '14:00') } });
    expect(res.status).toBe(201);
    expect(res.body.meeting).toMatchObject({ type: 'RP', heldAt: null });
    expect(res.body.meeting.scheduledAt).not.toBeNull();
    expect(await phaseOf(card.id)).toBe(stage('RD'));
    expect(await eventTypes(card.id)).toEqual([]);
    expect(await db.cardMeeting.count({ where: { cardId: card.id, type: 'RP' } })).toBe(1);
    // Marcar a RP como realizada ainda na RD é recusado (janela de Etapas), sem gravar nada.
    const held = await callRoute(pres.id, r.meetings.POST, { params: { id: card.id }, json: { type: 'RP', held: dateTime('2025-01-15') } });
    expect(held.status).toBe(422);
    expect(held.body.code).toBe('MEETING_OUT_OF_WINDOW');
    expect(await db.cardMeeting.count({ where: { cardId: card.id } })).toBe(1);
  });

  // ───────────────────────── Card criado direto na RP (R4.12, R5.10) ─────────────────────────

  it('Card criado direto na RP registra a RD e o diagnóstico sem mudar de Etapa e conclui a RP (R4.12, R5.10)', async () => {
    const card = await fx.card(funnel, 'RP', { createdDirectlyInRp: true });
    // Tudo pronto para fechar, menos a RD: o fechamento é recusado por causa dela.
    await fx.proposalAttachment(card.id, 1, pres);
    await fx.plan(card.id, pres);
    const rp = await callRoute(pres.id, r.meetings.POST, { params: { id: card.id }, json: { type: 'RP', held: dateTime('2025-01-20') } });
    expect(rp.status).toBe(201);
    const close = () => repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '8000.00', finalNegotiatedValue: '8000.00', actor: actorRef() });
    const refusal = await refused(close());
    expect(refusal).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(refusal.message).toMatch(/reunião de diagnóstico \(RD\)/i);
    expect(await eventTypes(card.id)).toEqual([]);

    // Registra a RD realizada e anexa o diagnóstico, ainda na RP.
    const rd = await callRoute(pres.id, r.meetings.POST, { params: { id: card.id }, json: { type: 'RD', held: dateTime('2025-01-10') } });
    expect(rd.status).toBe(201);
    const meetingId = rd.body.meeting.id as string;
    const bytes = pdfBytes('diagnostico-direto-rp');
    const doc = await callRoute(pres.id, r.document.POST, { params: { id: card.id, meetingId }, form: fileForm(bytes, 'diagnostico.pdf') });
    expect(doc.status).toBe(201);
    expect(await phaseOf(card.id)).toBe(stage('RP'));
    expect(await eventTypes(card.id)).toEqual([]);
    const stored = await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId } });
    expect(Buffer.from(stored.data).equals(Buffer.from(bytes))).toBe(true);

    // Conclui a RP (Fechamento).
    const moved = await close();
    expect(moved.changed).toBe(true);
    expect(await phaseOf(card.id)).toBe(stage('GANHO'));
    expect(await eventTypes(card.id)).toEqual(expect.arrayContaining(['RP_CONCLUDED', 'CLOSED_WON']));
    expect((await db.project.findFirstOrThrow({ where: { cardId: card.id } })).status).toBe('AGUARDANDO_ALOCACAO');
  });

  // ───────────────────────── Card legado em Ganho (R12.16, R15.14) ─────────────────────────

  it('Card_Legado_em_Ganho recusa Reabertura, Cancelamento, ajuste e saída de GANHO sem gravar nada, e fica fora dos indicadores (R12.16, R15.14)', async () => {
    const legacy = await fx.card(funnel, 'GANHO');
    const closed = await fx.closedWonCard(funnel, pres); // um ganho de verdade, para provar que o indicador enxerga só ele
    const before = await stateOf(legacy.id);
    expect(before.events).toEqual([]);

    const calls = [
      { label: 'reabrir', res: await callRoute(pres.id, r.reopen.POST, { params: { id: legacy.id }, json: { targetPhaseId: stage('RD'), justification: 'Teste.' } }), status: 409 },
      { label: 'cancelar', res: await callRoute(pres.id, r.cancel.POST, { params: { id: legacy.id }, json: { justification: 'Teste.' } }), status: 409 },
      { label: 'ajustar valor', res: await callRoute(pres.id, r.adjust.POST, { params: { id: legacy.id }, json: { value: '1.00', justification: 'Teste.' } }), status: 422 },
      { label: 'mover para RD', res: await callRoute(pres.id, r.move.PATCH, { method: 'PATCH', params: { id: legacy.id }, json: { targetPhaseId: stage('RD'), justification: 'Teste.' } }), status: 409 },
      { label: 'mover para PERDIDO', res: await callRoute(pres.id, r.move.PATCH, { method: 'PATCH', params: { id: legacy.id }, json: { targetPhaseId: stage('PERDIDO'), lossReason: 'Teste.' } }), status: 409 },
    ];
    for (const { label, res, status } of calls) {
      expect(res.status, `${label}: ${JSON.stringify(res.body)}`).toBe(status);
      expect(res.body.code, label).toBe('LEGACY_WON_CARD');
    }
    // Reabrir pelo repositório (mesma regra) também recusa.
    expect(await refused(repo.reverseCommercialCard({ cardId: legacy.id, action: 'REOPEN', targetPhaseId: stage('RD'), justification: 'Teste.', actor: actorRef() }))).toMatchObject({ code: 'LEGACY_WON_CARD', status: 409 });
    expect(await stateOf(legacy.id)).toEqual(before);

    const { closings } = await r.aggregates.loadCommercialAggregates(db);
    const ids = closings.map((row: { cardId: string }) => row.cardId);
    expect(ids).toContain(closed.card.id);
    expect(ids).not.toContain(legacy.id);
  });

  // ───────────────────────── Reversões (R12.9, R12.x) ─────────────────────────

  it('reabrir um ganho cancelado limpa cancelledAt e mantém o evento de cancelamento (R12.9)', async () => {
    const won = await fx.closedWonCard(funnel, pres);
    const cancel = await callRoute(pres.id, r.cancel.POST, { params: { id: won.card.id }, json: { justification: 'Cliente desistiu.' } });
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);
    expect((await db.card.findUniqueOrThrow({ where: { id: won.card.id } })).cancelledAt).not.toBeNull();
    const cancelledEvent = await db.commercialEvent.findFirstOrThrow({ where: { cardId: won.card.id, type: 'CANCELLED' } });

    const reopen = await callRoute(pres.id, r.reopen.POST, { params: { id: won.card.id }, json: { targetPhaseId: stage('RD'), justification: 'Cliente voltou.' } });
    expect(reopen.status, JSON.stringify(reopen.body)).toBe(200);
    const card = await db.card.findUniqueOrThrow({ where: { id: won.card.id } });
    expect(card.cancelledAt).toBeNull();
    expect(card.phaseId).toBe(stage('RD'));
    expect(await db.commercialEvent.findUniqueOrThrow({ where: { id: cancelledEvent.id } })).toEqual(cancelledEvent); // preservado, sem alteração
    const types = (await eventTypes(won.card.id)).filter((type) => ['CLOSED_WON', 'CANCELLED', 'REOPENED'].includes(type));
    expect(types).toEqual(['CLOSED_WON', 'CANCELLED', 'REOPENED']);
  });

  it.each(['REOPEN', 'CANCEL'] as const)('%s devolve o plano a rascunho com as unidades intactas (R12.x, D-44)', async (action) => {
    const won = await fx.closedWonCard(funnel, pres, { unitCodes: ['TEC_SOFTWARE', 'DESIGN_CONCEPCAO', 'DADOS_INTELIGENCIA'] });
    const planBefore = await db.cardProjectPlan.findUniqueOrThrow({ where: { cardId: won.card.id }, include: { units: { orderBy: { order: 'asc' } } } });
    expect(planBefore.confirmed).toBe(true);
    expect(planBefore.units).toHaveLength(3);

    const res = action === 'REOPEN'
      ? await callRoute(pres.id, r.reopen.POST, { params: { id: won.card.id }, json: { targetPhaseId: stage('RP'), justification: 'Rever proposta.' } })
      : await callRoute(pres.id, r.cancel.POST, { params: { id: won.card.id }, json: { justification: 'Cancelado.' } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const planAfter = await db.cardProjectPlan.findUniqueOrThrow({ where: { cardId: won.card.id }, include: { units: { orderBy: { order: 'asc' } } } });
    expect(planAfter).toMatchObject({ id: planBefore.id, confirmed: false, confirmedAt: null, confirmedById: null });
    expect(planAfter.generalDueDate).toEqual(planBefore.generalDueDate);
    expect(planAfter.units).toEqual(planBefore.units); // mesmas linhas (id, unidade, ordem, tamanho, prazo, origem)
    // A reversão referencia o fechamento vigente (R12.15) e o evento de fechamento não muda.
    const closing = await db.commercialEvent.findFirstOrThrow({ where: { cardId: won.card.id, type: 'CLOSED_WON' } });
    const reversal = await db.commercialEvent.findFirstOrThrow({ where: { cardId: won.card.id, type: action === 'REOPEN' ? 'REOPENED' : 'CANCELLED' } });
    expect(reversal.metadata).toMatchObject({ closingEventId: closing.id });
    expect((await db.project.findFirstOrThrow({ where: { cardId: won.card.id } })).status).toBe('CANCELADO');
  });

  // ───────────────────────── Versões do PDF da proposta (R6.12) ─────────────────────────

  it('a 21ª versão nova do PDF é recusada; o anexo legado não conta no limite (R6.12, D-47, D-59)', async () => {
    const card = await fx.card(funnel, 'RP');
    await fx.legacyAttachment(card.id, pres);
    for (let version = 1; version <= 19; version += 1) await fx.proposalAttachment(card.id, version, pres);
    const send = (seed: string) => callRoute(pres.id, r.attachment.POST, { params: { id: card.id, purpose: 'PROPOSTA' }, form: fileForm(pdfBytes(seed), `${seed}.pdf`) });

    const twentieth = await send('versao-20');
    expect(twentieth.status, JSON.stringify(twentieth.body)).toBe(201);
    expect(twentieth.body.attachment.version).toBe(20);

    const activitiesBefore = await db.cardActivity.count({ where: { cardId: card.id } });
    const refusal = await send('versao-21');
    expect(refusal.status).toBe(422);
    expect(refusal.body.code).toBe('PROPOSAL_VERSION_LIMIT');
    expect(await db.cardDocumentAttachment.count({ where: { cardId: card.id, purpose: 'PROPOSTA' } })).toBe(20);
    expect((await db.cardDocumentAttachment.aggregate({ where: { cardId: card.id, purpose: 'PROPOSTA' }, _max: { version: true } }))._max.version).toBe(20);
    expect(await db.cardActivity.count({ where: { cardId: card.id } })).toBe(activitiesBefore);
    expect(await db.cardAttachment.count({ where: { cardId: card.id } })).toBe(1); // legado intocado
  });

  // ───────────────────────── Ocultar reunião (R4.15 a R4.17, R5.1, R5.3, R14.1; Property 23) ─────────────────────────

  it('antes do Fechamento a ocultação é recusada e a reunião fica intacta (R4.15)', async () => {
    const card = await fx.card(funnel, 'RD');
    const meeting = await fx.meeting(card.id, 'RD', pres, { scheduledAt: new Date('2030-07-01T13:00:00.000Z') });
    const before = await stateOf(card.id);
    const res = await callRoute(pres.id, r.hide.POST, { params: { id: card.id, meetingId: meeting.id }, json: { justification: 'Motivo.' } });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('MEETING_HIDE_NOT_ALLOWED');
    expect(await stateOf(card.id)).toEqual(before);
    expect((await db.cardMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).hiddenAt).toBeNull();
  });

  it('justificativa vazia, só de espaços ou acima de 1.000 caracteres é recusada sem efeito (Property 23)', async () => {
    const won = await fx.closedWonCard(funnel, pres);
    const before = await stateOf(won.card.id);
    for (const justification of ['', '   \n\t ', 'x'.repeat(1_001)]) {
      const res = await callRoute(pres.id, r.hide.POST, { params: { id: won.card.id, meetingId: won.rdMeetingId }, json: { justification } });
      expect(res.status, JSON.stringify(justification.length)).toBe(400);
    }
    expect(await stateOf(won.card.id)).toEqual(before);
  });

  it.each([true, false])('ocultações simultâneas da MESMA reunião (com documento: %s): registro e bytes intactos, um único MEETING_HIDDEN e uma única atividade (R4.17, R14.1; Property 23, tarefa 2.16)', async (withDocument) => {
    const won = await fx.closedWonCard(funnel, pres, { diagnosticDocument: withDocument });
    const justification = '  Reunião registrada por engano.  ';
    const meetingBefore = await db.cardMeeting.findUniqueOrThrow({ where: { id: won.rdMeetingId } });
    expect(meetingBefore.hiddenAt).toBeNull();
    const docBefore = withDocument ? await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: won.rdMeetingId } }) : null;
    const eventsBefore = await db.commercialEvent.count({ where: { cardId: won.card.id } });
    const activitiesBefore = await db.cardActivity.count({ where: { cardId: won.card.id } });

    const results = await Promise.all(
      Array.from({ length: 10 }, () => callRoute(pres.id, r.hide.POST, { params: { id: won.card.id, meetingId: won.rdMeetingId }, json: { justification } })),
    );
    for (const res of results) {
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toEqual({ success: true });
    }

    // Reunião: tudo igual, exceto a marca de ocultação (e `updatedAt`, que o Prisma atualiza ao marcar).
    const meetingAfter = await db.cardMeeting.findUniqueOrThrow({ where: { id: won.rdMeetingId } });
    const { hiddenAt, hiddenById, hiddenByName, hiddenReason, updatedAt, ...rest } = meetingAfter;
    const { hiddenAt: _a, hiddenById: _b, hiddenByName: _c, hiddenReason: _d, updatedAt: _e, ...restBefore } = meetingBefore;
    expect(rest).toEqual(restBefore);
    expect(hiddenAt).not.toBeNull();
    expect(hiddenById).toBe(pres.id);
    expect(hiddenByName).toBe(pres.name);
    expect(hiddenReason).toBe(justification.trim());
    expect(updatedAt.getTime()).toBeGreaterThanOrEqual(meetingBefore.updatedAt.getTime());

    // Documento: mesma linha e mesmos bytes.
    if (withDocument) {
      const docAfter = await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: won.rdMeetingId } });
      expect(docAfter).toEqual(docBefore);
      expect(Buffer.from(docAfter.data).equals(Buffer.from(won.diagnosticDocumentBytes!))).toBe(true);
    } else {
      expect(await db.cardDocumentAttachment.count({ where: { meetingId: won.rdMeetingId } })).toBe(0);
    }

    // Auditoria: exatamente um MEETING_HIDDEN e uma atividade de ocultação.
    const hiddenEvents = await db.commercialEvent.findMany({ where: { cardId: won.card.id, type: 'MEETING_HIDDEN' } });
    expect(hiddenEvents).toHaveLength(1);
    expect(hiddenEvents[0]).toMatchObject({ actorId: pres.id, actorNameSnapshot: pres.name, justification: justification.trim() });
    expect(hiddenEvents[0].metadata).toMatchObject({ meetingId: won.rdMeetingId, type: 'RD', hadDocument: withDocument });
    expect(await db.commercialEvent.count({ where: { cardId: won.card.id } })).toBe(eventsBefore + 1);
    const activities = (await db.cardActivity.findMany({ where: { cardId: won.card.id } })).filter((a) => a.metadata && JSON.parse(a.metadata).hidden === true);
    expect(activities).toHaveLength(1);
    expect(JSON.parse(activities[0].metadata!)).toMatchObject({ meetingId: won.rdMeetingId, type: 'RD', hadDocument: withDocument });
    expect(await db.cardActivity.count({ where: { cardId: won.card.id } })).toBe(activitiesBefore + 1);

    // Repetir depois é idempotente: nada novo.
    const again = await callRoute(pres.id, r.hide.POST, { params: { id: won.card.id, meetingId: won.rdMeetingId }, json: { justification: 'Outra justificativa.' } });
    expect(again.status).toBe(200);
    expect(await db.commercialEvent.count({ where: { cardId: won.card.id, type: 'MEETING_HIDDEN' } })).toBe(1);
    expect(await db.cardActivity.count({ where: { cardId: won.card.id } })).toBe(activitiesBefore + 1);
    expect((await db.cardMeeting.findUniqueOrThrow({ where: { id: won.rdMeetingId } })).hiddenReason).toBe(justification.trim());
  });

  it('depois do Fechamento, a reunião oculta sai da lista e do gate, mas registro e documento ficam no banco (R5.1, R5.3, R4.16)', async () => {
    const won = await fx.closedWonCard(funnel, pres, { diagnosticDocument: true });
    const listBefore = await callRoute(pres.id, r.meetings.GET, { method: 'GET', params: { id: won.card.id } });
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.hasClosing).toBe(true);
    expect(listBefore.body.meetings.map((m: { id: string }) => m.id)).toEqual(expect.arrayContaining([won.rdMeetingId, won.rpMeetingId]));

    const hide = await callRoute(pres.id, r.hide.POST, { params: { id: won.card.id, meetingId: won.rdMeetingId }, json: { justification: 'Duplicada.' } });
    expect(hide.status).toBe(200);

    const list = await callRoute(pres.id, r.meetings.GET, { method: 'GET', params: { id: won.card.id } });
    const listedIds = list.body.meetings.map((m: { id: string }) => m.id);
    expect(listedIds).not.toContain(won.rdMeetingId);
    expect(listedIds).toContain(won.rpMeetingId);
    // O documento não é servido para uma reunião oculta, mas continua gravado.
    const served = await callRoute(pres.id, r.document.GET, { method: 'GET', params: { id: won.card.id, meetingId: won.rdMeetingId } });
    expect(served.status).toBe(404);
    expect(await db.cardMeeting.count({ where: { id: won.rdMeetingId } })).toBe(1);
    const stored = await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: won.rdMeetingId } });
    expect(Buffer.from(stored.data).equals(Buffer.from(won.diagnosticDocumentBytes!))).toBe(true);

    // Fora do gate: fatos de reunião sem a oculta, e a saída da RD volta a exigir uma RD realizada.
    const facts = await repo.loadMeetingFacts(db, won.card.id);
    expect(facts.filter((fact) => fact.type === 'RD')).toHaveLength(0);
    const reopen = await callRoute(pres.id, r.reopen.POST, { params: { id: won.card.id }, json: { targetPhaseId: stage('RD'), justification: 'Voltar ao diagnóstico.' } });
    expect(reopen.status, JSON.stringify(reopen.body)).toBe(200);
    const refusal = await refused(repo.moveCommercialCard({ cardId: won.card.id, targetPhaseId: stage('RP'), actor: actorRef() }));
    expect(refusal).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(refusal.message).toMatch(/realização da reunião de diagnóstico/i);
    expect(await db.cardMeeting.count({ where: { id: won.rdMeetingId } })).toBe(1); // a reabertura também preserva o registro
  });
});
