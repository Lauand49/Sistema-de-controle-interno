/**
 * Tarefa 10.5: anexos versionados do fluxo comercial (Postgres).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Cobre o PDF da proposta (`CardDocumentAttachment`, `purpose = PROPOSTA`), o anexo legado (`CardAttachment`, ignorado
 * pelo fluxo novo, D-59), o documento do diagnóstico ligado à reunião RD, a exclusão bloqueada e as regras de rodada
 * depois de Reabrir (D-73, D-76). Usa os handlers reais das rotas e as funções reais do repositório, com `@/auth`
 * simulado. Todos os ids criados começam por um prefixo único, apagado no início e no fim.
 *
 * Relógio: as reuniões criadas pelo fixture `closedWonCard` recebem `createdAt` do banco; o limite de rodada compara esse
 * instante com o `occurredAt` do evento gravado pelo processo. Para não depender de relógios iguais, o teste recua o
 * `createdAt` das reuniões antigas (`backdateMeetings`) e cria as reuniões novas com `createdAt` do processo, depois de uma
 * pausa curta, de modo que a ordem seja inequívoca.
 *
 * Requisitos: 6.1, 6.5, 6.7, 6.8, 6.9, 6.12, 12.16, 16.1, 16.10; decisões D-47, D-57, D-59, D-73, D-76.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  RUN_INTEGRATION,
  callRoute,
  cleanupCommercial,
  createFixtures,
  expectDbRejects,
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

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — anexos versionados e documentos de reunião (Postgres)', () => {
  const prefix = uniquePrefix('anx');
  let db: PrismaClient;
  let fx: Fixtures;
  let funnel: FunnelFixture;
  let pres: UserFixture;
  let repo: Awaited<ReturnType<typeof loadRepository>>;
  let r: Routes;

  const actorRef = () => ({ id: pres.id, name: pres.name });
  const stage = (key: keyof FunnelFixture['phases']) => funnel.phases[key].id;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const sameBytes = (a: Uint8Array | Buffer, b: Uint8Array | Buffer) => Buffer.from(a).equals(Buffer.from(b));

  async function refused(operation: Promise<unknown>): Promise<{ code?: string; status?: number; message: string }> {
    try {
      await operation;
    } catch (error) {
      const e = error as { code?: string; status?: number; message?: string };
      return { code: e.code, status: e.status, message: e.message ?? '' };
    }
    throw new Error('A operação deveria ter sido recusada.');
  }

  /** Recua o `createdAt` das reuniões já existentes para antes de qualquer evento comercial deste teste. */
  const backdateMeetings = (cardId: string) => db.cardMeeting.updateMany({ where: { cardId }, data: { createdAt: new Date(Date.now() - 120_000) } });

  const sendProposal = (cardId: string, seed: string) =>
    callRoute(pres.id, r.attachment.POST, { params: { id: cardId, purpose: 'PROPOSTA' }, form: fileForm(pdfBytes(seed), `${seed}.pdf`) });
  const sendDocument = (cardId: string, meetingId: string, bytes: Uint8Array) =>
    callRoute(pres.id, r.document.POST, { params: { id: cardId, meetingId }, form: fileForm(bytes, 'diagnostico.pdf') });
  const removeDocument = (cardId: string, meetingId: string) =>
    callRoute(pres.id, r.document.DELETE, { method: 'DELETE', params: { id: cardId, meetingId } });
  const readDocument = (cardId: string, meetingId: string) =>
    callRoute(pres.id, r.document.GET, { method: 'GET', params: { id: cardId, meetingId } });

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    repo = await loadRepository();
    r = {
      attachment: await import('@/app/api/cards/[id]/attachment/[purpose]/route'),
      document: await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route'),
      meetings: await import('@/app/api/cards/[id]/meetings/route'),
      reopen: await import('@/app/api/cards/[id]/reopen/route'),
      card: await import('@/app/api/cards/[id]/route'),
    };
    pres = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    funnel = await fx.funnel();
  }, 300_000);

  afterAll(async () => {
    if (!db) return;
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  // ───────────────────────── Anexo legado (D-59, R16.10) ─────────────────────────

  it('o anexo legado fica intacto, não é lido como versão e não satisfaz o gate do Fechamento (D-59)', async () => {
    const card = await fx.card(funnel, 'RP');
    await fx.meeting(card.id, 'RD', pres, { scheduledAt: new Date('2030-05-01T13:00:00.000Z'), heldAt: new Date('2030-05-01T14:00:00.000Z') });
    await fx.meeting(card.id, 'RP', pres, { scheduledAt: new Date('2030-05-02T13:00:00.000Z'), heldAt: new Date('2030-05-02T14:00:00.000Z') });
    await fx.plan(card.id, pres);
    const legacy = await fx.legacyAttachment(card.id, pres);
    const legacyBefore = await db.cardAttachment.findUniqueOrThrow({ where: { id: legacy.id } });
    const close = () => repo.moveCommercialCard({ cardId: card.id, targetPhaseId: stage('GANHO'), originalProposalValue: '7000.00', finalNegotiatedValue: '7000.00', actor: actorRef() });

    // Não é lido como versão: a rota de metadados não enxerga nada e nenhuma linha nova existe.
    const meta = await callRoute(pres.id, r.attachment.GET, { method: 'GET', path: '/api/cards/x/attachment/PROPOSTA?meta=1', params: { id: card.id, purpose: 'PROPOSTA' } });
    expect(meta.status).toBe(404);
    expect(await db.cardDocumentAttachment.count({ where: { cardId: card.id } })).toBe(0);

    // Não satisfaz o gate: tudo pronto, menos o PDF novo; o Fechamento é recusado e nada é gravado.
    const eventsBefore = await db.commercialEvent.count({ where: { cardId: card.id } });
    const refusal = await refused(close());
    expect(refusal.status).toBe(422);
    expect(refusal.message).toMatch(/pdf|proposta/i);
    expect((await db.card.findUniqueOrThrow({ where: { id: card.id } })).phaseId).toBe(stage('RP'));
    expect(await db.commercialEvent.count({ where: { cardId: card.id } })).toBe(eventsBefore);
    expect(await db.project.count({ where: { cardId: card.id } })).toBe(0);

    // A primeira versão nova começa em 1, ignora o legado e passa a satisfazer o gate.
    const first = await sendProposal(card.id, 'primeira');
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.attachment.version).toBe(1);
    const moved = await close();
    expect(moved.changed).toBe(true);
    expect((await db.card.findUniqueOrThrow({ where: { id: card.id } })).phaseId).toBe(stage('GANHO'));

    // O legado continua exatamente como estava (inclusive os bytes), sem versão e sem ser apagado.
    const legacyAfter = await db.cardAttachment.findUniqueOrThrow({ where: { id: legacy.id } });
    expect(legacyAfter).toEqual(legacyBefore);
    expect(await db.cardAttachment.count({ where: { cardId: card.id } })).toBe(1);
  });

  it('o anexo legado não conta no limite de 20 versões (D-47, D-59)', async () => {
    const card = await fx.card(funnel, 'RP');
    await fx.legacyAttachment(card.id, pres);
    for (let version = 1; version <= 19; version += 1) await fx.proposalAttachment(card.id, version, pres);
    const twentieth = await sendProposal(card.id, 'vigesima');
    expect(twentieth.status, JSON.stringify(twentieth.body)).toBe(201);
    expect(twentieth.body.attachment.version).toBe(20);
    expect(await db.cardDocumentAttachment.count({ where: { cardId: card.id, purpose: 'PROPOSTA' } })).toBe(20);
    expect(await db.cardAttachment.count({ where: { cardId: card.id } })).toBe(1);
  });

  // ───────────────────────── Versões do PDF da proposta (R6.7, R6.12) ─────────────────────────

  it('as versões novas começam em 1 e as anteriores continuam legíveis com o mesmo conteúdo (R6.7)', async () => {
    const card = await fx.card(funnel, 'RP');
    const sent: Uint8Array[] = [];
    for (const seed of ['alfa', 'beta', 'gama']) {
      sent.push(pdfBytes(seed));
      const res = await callRoute(pres.id, r.attachment.POST, { params: { id: card.id, purpose: 'PROPOSTA' }, form: fileForm(sent[sent.length - 1], `${seed}.pdf`) });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body.attachment.version).toBe(sent.length);
    }
    const rowsAfter = await db.cardDocumentAttachment.findMany({ where: { cardId: card.id, purpose: 'PROPOSTA' }, orderBy: { version: 'asc' } });
    expect(rowsAfter.map((row) => row.version)).toEqual([1, 2, 3]);
    rowsAfter.forEach((row, index) => expect(sameBytes(row.data, sent[index])).toBe(true));

    for (const [index, bytes] of sent.entries()) {
      const read = await callRoute(pres.id, r.attachment.GET, { method: 'GET', path: `/api/cards/x/attachment/PROPOSTA?version=${index + 1}`, params: { id: card.id, purpose: 'PROPOSTA' } });
      expect(read.status).toBe(200);
      expect(sameBytes(read.raw, bytes)).toBe(true);
    }
    const latest = await callRoute(pres.id, r.attachment.GET, { method: 'GET', params: { id: card.id, purpose: 'PROPOSTA' } });
    expect(sameBytes(latest.raw, sent[2])).toBe(true);
    const meta = await callRoute(pres.id, r.attachment.GET, { method: 'GET', path: '/api/cards/x/attachment/PROPOSTA?meta=1', params: { id: card.id, purpose: 'PROPOSTA' } });
    expect(meta.body.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
  });

  // ───────────────────────── Documento do diagnóstico por reunião RD (R6.1) ─────────────────────────

  it('o documento do diagnóstico é um por reunião RD, em CardDocumentAttachment, e o banco recusa documento sem reunião (R6.1, R16.1)', async () => {
    const card = await fx.card(funnel, 'RD');
    const rdA = await fx.meeting(card.id, 'RD', pres, { scheduledAt: new Date('2030-05-01T13:00:00.000Z'), heldAt: new Date('2030-05-01T14:00:00.000Z') });
    const rdB = await fx.meeting(card.id, 'RD', pres, { scheduledAt: new Date('2030-05-03T13:00:00.000Z'), heldAt: new Date('2030-05-03T14:00:00.000Z') });
    const bytesA1 = pdfBytes('diag-A1');
    const bytesA2 = pdfBytes('diag-A2');
    const bytesB = pdfBytes('diag-B');

    expect((await sendDocument(card.id, rdA.id, bytesA1)).status).toBe(201);
    expect((await sendDocument(card.id, rdB.id, bytesB)).status).toBe(201);
    expect((await sendDocument(card.id, rdA.id, bytesA2)).status).toBe(201); // substitui: continua um por reunião
    const docs = await db.cardDocumentAttachment.findMany({ where: { cardId: card.id, purpose: 'DIAGNOSTICO' } });
    expect(docs).toHaveLength(2);
    // version é a sequência interna por Card (design: cardId+purpose+version único); o que importa é um por reunião e todas distintas.
    expect(docs.every((doc) => doc.meetingId !== null)).toBe(true);
    expect(new Set(docs.map((doc) => doc.version)).size).toBe(2);
    const docA = docs.find((doc) => doc.meetingId === rdA.id)!;
    expect(sameBytes(docA.data, bytesA2)).toBe(true);
    expect(sameBytes(docs.find((doc) => doc.meetingId === rdB.id)!.data, bytesB)).toBe(true);
    expect(await db.cardAttachment.count({ where: { cardId: card.id } })).toBe(0); // nada vai para a tabela legada

    // O banco recusa um segundo documento para a mesma reunião (índice único) e documento sem reunião (CHECK).
    await expectDbRejects(fx.diagnosticDocument(card.id, rdA.id, pres), { sqlstate: '23505', name: 'meetingId' }, 'segundo documento da mesma reunião');
    await expectDbRejects(
      db.cardDocumentAttachment.create({ data: { cardId: card.id, purpose: 'DIAGNOSTICO', meetingId: null, version: 1, fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, data: Buffer.from([1]), uploadedById: pres.id } }),
      { sqlstate: '23514', name: 'CardDocumentAttachment_purpose_meeting' },
      'diagnóstico sem reunião',
    );
    await expectDbRejects(
      db.cardDocumentAttachment.create({ data: { cardId: card.id, purpose: 'PROPOSTA', meetingId: rdB.id, version: 9, fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, data: Buffer.from([1]), uploadedById: pres.id } }),
      { sqlstate: '23514', name: 'CardDocumentAttachment_purpose_meeting' },
      'proposta ligada a reunião',
    );
    expect(await db.cardDocumentAttachment.count({ where: { cardId: card.id } })).toBe(2);
  });

  // ───────────────────────── Exclusões bloqueadas (R6.7, R6.9, R12.16) ─────────────────────────

  it('excluir uma versão da PROPOSTA com ganho vigente responde 409 PROPOSAL_LOCKED e nada é apagado (R6.9)', async () => {
    const won = await fx.closedWonCard(funnel, pres);
    await sendProposal(won.card.id, 'correcao'); // correção como nova versão é permitida com o ganho vigente
    const rowsBefore = await db.cardDocumentAttachment.findMany({ where: { cardId: won.card.id, purpose: 'PROPOSTA' }, orderBy: { version: 'asc' } });
    expect(rowsBefore.map((row) => row.version)).toEqual([1, 2]);
    const activitiesBefore = await db.cardActivity.count({ where: { cardId: won.card.id } });

    const res = await callRoute(pres.id, r.attachment.DELETE, { method: 'DELETE', params: { id: won.card.id, purpose: 'PROPOSTA' } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PROPOSAL_LOCKED');
    expect(res.body.error ?? res.body.message).toMatch(/vigente/i);
    expect(await db.cardDocumentAttachment.findMany({ where: { cardId: won.card.id, purpose: 'PROPOSTA' }, orderBy: { version: 'asc' } })).toEqual(rowsBefore);
    expect(await db.cardActivity.count({ where: { cardId: won.card.id } })).toBe(activitiesBefore);
  });

  it('a exclusão física de um Card com fechamento é bloqueada pelo banco (Restrict) e pela rota (409 CARD_HAS_CLOSING) (R12.16)', async () => {
    const won = await fx.closedWonCard(funnel, pres, { diagnosticDocument: true });
    const counts = async () => ({
      card: await db.card.count({ where: { id: won.card.id } }),
      events: await db.commercialEvent.count({ where: { cardId: won.card.id } }),
      meetings: await db.cardMeeting.count({ where: { cardId: won.card.id } }),
      projects: await db.project.count({ where: { cardId: won.card.id } }),
      documents: await db.cardDocumentAttachment.count({ where: { cardId: won.card.id } }),
      plans: await db.cardProjectPlan.count({ where: { cardId: won.card.id } }),
    });
    const before = await counts();
    expect(before).toMatchObject({ card: 1, projects: 1, plans: 1, documents: 2 });
    expect(before.events).toBeGreaterThan(0);

    // Banco: Project, CommercialEvent e CardMeeting têm FK Restrict para o Card, então o DELETE falha e nada some (cascatas desfeitas).
    await expectDbRejects(db.card.delete({ where: { id: won.card.id } }), { sqlstate: '23001', name: 'Foreign key constraint' }, 'delete direto do Card com fechamento');
    expect(await counts()).toEqual(before);

    // Rota: responde 409 antes de tentar apagar.
    const res = await callRoute(pres.id, r.card.DELETE, { method: 'DELETE', params: { id: won.card.id } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CARD_HAS_CLOSING');
    expect(await counts()).toEqual(before);
  });

  // ───────────────────────── Documento de reunião por rodada (D-73) ─────────────────────────

  it('depois de Reabrir, o documento de reunião da rodada anterior fica travado e legível; o da rodada atual pode ser substituído e removido (D-73)', async () => {
    const won = await fx.closedWonCard(funnel, pres, { diagnosticDocument: true });
    await backdateMeetings(won.card.id);
    const oldMeetingId = won.rdMeetingId;
    const oldBytes = won.diagnosticDocumentBytes!;
    const oldRow = await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: oldMeetingId } });
    const activities = () => db.cardActivity.count({ where: { cardId: won.card.id } });

    // Card fechado: nem substituir nem remover.
    const closedActivities = await activities();
    const closedReplace = await sendDocument(won.card.id, oldMeetingId, pdfBytes('troca-fechado'));
    expect([closedReplace.status, closedReplace.body.code]).toEqual([409, 'MEETING_DOCUMENT_LOCKED']);
    const closedRemove = await removeDocument(won.card.id, oldMeetingId);
    expect([closedRemove.status, closedRemove.body.code]).toEqual([409, 'MEETING_DOCUMENT_LOCKED']);
    expect(await activities()).toBe(closedActivities);

    // Reabre para a RD.
    const reopen = await callRoute(pres.id, r.reopen.POST, { params: { id: won.card.id }, json: { targetPhaseId: stage('RD'), justification: 'Cliente quer rever o diagnóstico.' } });
    expect(reopen.status, JSON.stringify(reopen.body)).toBe(200);
    await sleep(40);

    // Reunião da rodada anterior: travada (substituir e remover), documento intacto e legível.
    const afterReopenActivities = await activities();
    const replaceOld = await sendDocument(won.card.id, oldMeetingId, pdfBytes('troca-rodada-antiga'));
    expect([replaceOld.status, replaceOld.body.code]).toEqual([409, 'MEETING_DOCUMENT_LOCKED']);
    const removeOld = await removeDocument(won.card.id, oldMeetingId);
    expect([removeOld.status, removeOld.body.code]).toEqual([409, 'MEETING_DOCUMENT_LOCKED']);
    expect(await activities()).toBe(afterReopenActivities);
    expect(await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: oldMeetingId } })).toEqual(oldRow);
    const readOld = await readDocument(won.card.id, oldMeetingId);
    expect(readOld.status).toBe(200);
    expect(sameBytes(readOld.raw, oldBytes)).toBe(true);
    const list = await callRoute(pres.id, r.meetings.GET, { method: 'GET', params: { id: won.card.id } });
    expect(list.body.meetings.find((m: { id: string }) => m.id === oldMeetingId).roundEnded).toBe(true);

    // Reunião da rodada atual (criada depois da Reabertura): pode anexar, substituir e remover.
    const current = await fx.meeting(won.card.id, 'RD', pres, { scheduledAt: new Date('2030-06-01T13:00:00.000Z'), heldAt: new Date('2030-06-01T14:00:00.000Z'), createdAt: new Date() });
    const first = pdfBytes('rodada-atual-1');
    const second = pdfBytes('rodada-atual-2');
    expect((await sendDocument(won.card.id, current.id, first)).status).toBe(201);
    expect((await sendDocument(won.card.id, current.id, second)).status).toBe(201);
    const stored = await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: current.id } });
    expect(sameBytes(stored.data, second)).toBe(true);
    expect(await db.cardDocumentAttachment.count({ where: { meetingId: current.id } })).toBe(1);
    const readCurrent = await readDocument(won.card.id, current.id);
    expect(sameBytes(readCurrent.raw, second)).toBe(true);
    expect((await removeDocument(won.card.id, current.id)).status).toBe(200);
    expect(await db.cardDocumentAttachment.count({ where: { meetingId: current.id } })).toBe(0);

    // O documento antigo segue intacto depois de tudo isso.
    expect(await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: oldMeetingId } })).toEqual(oldRow);
  });

  // ───────────────────────── Reunião da rodada anterior como evidência (D-76) ─────────────────────────

  it('a reunião realizada na rodada anterior ainda serve de evidência no gate, mas seus anexos continuam travados (D-76)', async () => {
    const won = await fx.closedWonCard(funnel, pres, { diagnosticDocument: true });
    await backdateMeetings(won.card.id);
    const oldMeetingId = won.rdMeetingId;
    const oldRow = await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: oldMeetingId } });

    const reopen = await callRoute(pres.id, r.reopen.POST, { params: { id: won.card.id }, json: { targetPhaseId: stage('RD'), justification: 'Rever a proposta.' } });
    expect(reopen.status, JSON.stringify(reopen.body)).toBe(200);
    await sleep(40);
    expect(await db.cardMeeting.count({ where: { cardId: won.card.id, type: 'RD' } })).toBe(1); // nenhuma RD nova: só a antiga

    // O gate de saída da RD aceita a RD realizada na rodada anterior (não oculta).
    const moved = await repo.moveCommercialCard({ cardId: won.card.id, targetPhaseId: stage('RP'), fieldValues: { [funnel.diagnosticFieldId]: 'Conclusões revistas.' }, actor: actorRef() });
    expect(moved.changed).toBe(true);
    expect((await db.card.findUniqueOrThrow({ where: { id: won.card.id } })).phaseId).toBe(stage('RP'));

    // Servir de evidência não libera alterar os anexos dela.
    const activitiesBefore = await db.cardActivity.count({ where: { cardId: won.card.id } });
    const replace = await sendDocument(won.card.id, oldMeetingId, pdfBytes('troca-tardia'));
    expect([replace.status, replace.body.code]).toEqual([409, 'MEETING_DOCUMENT_LOCKED']);
    const remove = await removeDocument(won.card.id, oldMeetingId);
    expect([remove.status, remove.body.code]).toEqual([409, 'MEETING_DOCUMENT_LOCKED']);
    expect(await db.cardActivity.count({ where: { cardId: won.card.id } })).toBe(activitiesBefore);
    expect(await db.cardDocumentAttachment.findUniqueOrThrow({ where: { meetingId: oldMeetingId } })).toEqual(oldRow);
    expect((await readDocument(won.card.id, oldMeetingId)).status).toBe(200);
  });
});
