/**
 * Tarefa 4.4: integração da migração `20261206034814_fluxo_comercial` (spec fluxo-comercial-funil-dashboard).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Fluxo: cria um banco descartável `cmmig_*_test` no mesmo servidor de `TEST_DATABASE_URL`, aplica todas as migrações
 * ANTERIORES à comercial (inclusive `20261205160857_execucao_projetos`), grava por SQL dados legados (Cards, Etapas, campos
 * com valores em texto, `CardAttachment`), aplica a migração comercial com `prisma migrate deploy` e verifica o resultado.
 * O banco descartável é apagado no fim; nenhum outro banco é lido ou alterado.
 *
 * Requisitos: 1.6, 1.7, 10.4, 12.11, 16.1, 16.2, 16.5, 16.6, 16.8, 16.12, 16.13.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  COMMERCIAL_MIGRATION,
  EXECUCAO_MIGRATION,
  ROOT,
  RUN_INTEGRATION,
  assertTestDatabase,
  createScratchDatabase,
  expectDbRejects,
  type ScratchDatabase,
} from './support';

type Json = Record<string, unknown>;

const PDF_A = '\\x255044462d312e340a6c6567616c6f41';
const PDF_B = '\\x255044462d312e340a6c6567616c6f42';
const NEW_CARD_COLUMNS = ['originalProposalValue', 'finalNegotiatedValue', 'cancelledAt', 'createdDirectlyInRp'];

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — migração aditiva (Postgres)', () => {
  let scratch: ScratchDatabase;
  const sql = (query: string) => scratch.db.$executeRawUnsafe(query);
  const rows = <T = Json>(query: string) => scratch.db.$queryRawUnsafe<T[]>(query);

  let attachmentsBefore: Json[] = [];
  let attachmentsAfter: Json[] = [];
  let fieldValuesBefore: Json[] = [];
  let fieldValuesAfter: Json[] = [];
  let cardsBefore: Json[] = [];
  let cardsAfter: Json[] = [];
  let phasesBefore: Json[] = [];
  let phasesAfter: Json[] = [];
  let phaseCountBefore = 0;
  let counts: Record<string, number> = {};

  const json = (table: string) => rows<{ j: Json }>(`SELECT to_jsonb(t) AS j FROM "${table}" t ORDER BY t."id"`).then((list) => list.map((row) => row.j));

  async function seedLegacyData(): Promise<void> {
    const [negocios] = await rows<{ id: string }>(`SELECT id FROM "Unit" WHERE code = 'NEGOCIOS'`);
    expect(negocios, 'unidade NEGOCIOS criada pelas migrações anteriores').toBeTruthy();
    await sql(`INSERT INTO "User" (id, name, email, status, "updatedAt") VALUES ('mig_u1', 'Pessoa legada', 'mig.u1@scitecjr.com', 'ATIVO', now())`);
    for (const pipe of ['mig_p1', 'mig_p2']) {
      await sql(`INSERT INTO "Pipe" (id, name, "unitId", "updatedAt") VALUES ('${pipe}', 'Funil ${pipe}', '${negocios.id}', now())`);
    }
    const phases: [string, string, number, boolean][] = [
      ['mig_ph1', 'Reunião marcada', 0, false],
      ['mig_ph2', 'Diagnóstico', 1, false],
      ['mig_ph3', 'Proposta', 2, false],
      ['mig_ph4', 'Ganho', 3, true],
      ['mig_ph5', 'Perdido', 4, true],
    ];
    for (const [id, name, order, isFinal] of phases) {
      await sql(`INSERT INTO "Phase" (id, name, "order", "pipeId", "isFinal", "updatedAt") VALUES ('${id}', '${name}', ${order}, 'mig_p1', ${isFinal}, now())`);
    }
    // Segundo funil com uma etapa "Proposta" e uma "Ganho" (usado depois para provar que o índice parcial é por funil).
    await sql(`INSERT INTO "Phase" (id, name, "order", "pipeId", "isFinal", "updatedAt") VALUES ('mig_ph6', 'Proposta', 0, 'mig_p2', false, now()), ('mig_ph7', 'Ganho', 1, 'mig_p2', true, now())`);
    await sql(`INSERT INTO "Field" (id, name, label, type, "phaseId", "updatedAt") VALUES
      ('mig_f1', 'meeting_date', 'Data da reunião', 'DATE', 'mig_ph1', now()),
      ('mig_f2', 'proposal_value', 'Valor da proposta', 'CURRENCY', 'mig_ph3', now()),
      ('mig_f3', 'final_value', 'Valor final', 'CURRENCY', 'mig_ph4', now())`);
    await sql(`INSERT INTO "Card" (id, title, description, "order", "phaseId", "assigneeId", "updatedAt") VALUES
      ('mig_c1', 'Cliente A', 'Proposta em curso', 0, 'mig_ph3', 'mig_u1', now()),
      ('mig_c2', 'Cliente B', NULL, 1, 'mig_ph4', NULL, now()),
      ('mig_c3', 'Cliente C', 'Sem anexo', 2, 'mig_ph1', NULL, now())`);
    // Valores textuais exatamente como o sistema antigo os gravava (formatos mistos, vazio e nulo).
    await sql(`INSERT INTO "CardFieldValue" (id, "cardId", "fieldId", value, "updatedAt") VALUES
      ('mig_v1', 'mig_c3', 'mig_f1', '2026-10-05', now()),
      ('mig_v2', 'mig_c1', 'mig_f2', 'R$ 12.500,00', now()),
      ('mig_v3', 'mig_c2', 'mig_f2', '12500.00', now()),
      ('mig_v4', 'mig_c2', 'mig_f3', '', now()),
      ('mig_v5', 'mig_c1', 'mig_f3', NULL, now())`);
    await sql(`INSERT INTO "CardAttachment" (id, "cardId", kind, "fileName", "mimeType", "sizeBytes", data, "uploadedById", "updatedAt") VALUES
      ('mig_a1', 'mig_c1', 'PROPOSTA', 'proposta-a.pdf', 'application/pdf', 16, '${PDF_A}'::bytea, 'mig_u1', now()),
      ('mig_a2', 'mig_c2', 'PROPOSTA', 'proposta-b.pdf', 'application/pdf', 16, '${PDF_B}'::bytea, NULL, now())`);
  }

  beforeAll(async () => {
    scratch = await createScratchDatabase('cmmig', COMMERCIAL_MIGRATION);
    assertTestDatabase(scratch.url, 'migração comercial (banco descartável)');
    scratch.deploy(); // tudo até `20261205160857_execucao_projetos`
    await seedLegacyData();
    attachmentsBefore = await json('CardAttachment');
    fieldValuesBefore = await json('CardFieldValue');
    cardsBefore = await json('Card');
    phasesBefore = await json('Phase');
    phaseCountBefore = phasesBefore.length;
    await scratch.addMigration(COMMERCIAL_MIGRATION);
    scratch.deploy(); // aplica só a migração comercial
    attachmentsAfter = await json('CardAttachment');
    fieldValuesAfter = await json('CardFieldValue');
    cardsAfter = await json('Card');
    phasesAfter = await json('Phase');
    for (const table of ['CommercialEvent', 'CardMeeting', 'CardDocumentAttachment', 'CardProjectPlan', 'CardProjectPlanUnit', 'Project']) {
      counts[table] = Number((await rows<{ n: bigint }>(`SELECT count(*) AS n FROM "${table}"`))[0].n);
    }
  }, 300_000);

  afterAll(async () => {
    await scratch?.dispose();
  }, 60_000);

  it('aplica a migração comercial depois de 20261205160857_execucao_projetos (R16.1)', async () => {
    const directories = fs.readdirSync(path.join(ROOT, 'prisma/migrations')).filter((name) => /^\d{14}_/.test(name)).sort();
    expect(directories.indexOf(EXECUCAO_MIGRATION)).toBeGreaterThanOrEqual(0);
    expect(directories.indexOf(COMMERCIAL_MIGRATION)).toBeGreaterThan(directories.indexOf(EXECUCAO_MIGRATION));
    const applied = await rows<{ migration_name: string; started_at: Date; finished_at: Date | null; rolled_back_at: Date | null }>(
      `SELECT migration_name, started_at, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at, migration_name`,
    );
    const names = applied.map((row) => row.migration_name);
    expect(names).toContain(EXECUCAO_MIGRATION);
    expect(names).toContain(COMMERCIAL_MIGRATION);
    expect(names.indexOf(COMMERCIAL_MIGRATION)).toBeGreaterThan(names.indexOf(EXECUCAO_MIGRATION));
    const commercial = applied.find((row) => row.migration_name === COMMERCIAL_MIGRATION)!;
    const execucao = applied.find((row) => row.migration_name === EXECUCAO_MIGRATION)!;
    expect(commercial.finished_at).not.toBeNull();
    expect(commercial.rolled_back_at).toBeNull();
    expect(commercial.started_at.getTime()).toBeGreaterThanOrEqual(execucao.finished_at!.getTime());
  });

  it('nenhuma linha de CardAttachment muda, nem os bytes (R16.2, R16.5)', () => {
    expect(attachmentsBefore).toHaveLength(2);
    expect(attachmentsAfter).toEqual(attachmentsBefore);
  });

  it('valores textuais de CardFieldValue ficam idênticos (R10.4, R16.6)', () => {
    expect(fieldValuesBefore.map((row) => row.value)).toEqual(expect.arrayContaining(['2026-10-05', 'R$ 12.500,00', '12500.00', '', null]));
    expect(fieldValuesAfter).toEqual(fieldValuesBefore);
  });

  it('colunas numéricas novas nascem nulas e o resto do Card não muda (R10.4, R16.6, R16.12)', () => {
    expect(cardsAfter).toHaveLength(cardsBefore.length);
    for (const card of cardsAfter) {
      expect(card.originalProposalValue).toBeNull();
      expect(card.finalNegotiatedValue).toBeNull();
      expect(card.cancelledAt).toBeNull();
      expect(card.createdDirectlyInRp).toBe(false);
      for (const column of NEW_CARD_COLUMNS) expect(column in card).toBe(true);
    }
    const stripped = cardsAfter.map((card) => Object.fromEntries(Object.entries(card).filter(([key]) => !NEW_CARD_COLUMNS.includes(key))));
    expect(stripped).toEqual(cardsBefore);
  });

  it('todas as Phase ficam NAO_CLASSIFICADA e o resto da Etapa não muda (R1.6, R1.7)', () => {
    expect(phasesAfter).toHaveLength(phaseCountBefore);
    expect(phasesAfter.every((phase) => phase.stageType === 'NAO_CLASSIFICADA')).toBe(true);
    const stripped = phasesAfter.map((phase) => Object.fromEntries(Object.entries(phase).filter(([key]) => key !== 'stageType')));
    expect(stripped).toEqual(phasesBefore);
  });

  it('nada foi criado retroativamente: eventos, reuniões, documentos, planos e Projetos (R16.8, R16.12)', () => {
    expect(counts).toEqual({ CommercialEvent: 0, CardMeeting: 0, CardDocumentAttachment: 0, CardProjectPlan: 0, CardProjectPlanUnit: 0, Project: 0 });
  });

  it('consultas das funcionalidades existentes (colunas anteriores) seguem funcionando (R16.5, R16.13)', async () => {
    const cards = await scratch.db.card.findMany({
      where: { id: { startsWith: 'mig_' } },
      orderBy: { order: 'asc' },
      include: { values: { orderBy: { id: 'asc' } }, attachment: true, phase: { include: { fields: true } } },
    });
    expect(cards.map((card) => card.title)).toEqual(['Cliente A', 'Cliente B', 'Cliente C']);
    expect(cards[0].attachment?.fileName).toBe('proposta-a.pdf');
    expect(Buffer.from(cards[0].attachment!.data).toString('hex')).toBe(PDF_A.slice(2));
    expect(cards[1].values.map((v) => v.value)).toEqual(['12500.00', '']);
    expect(cards[2].phase.name).toBe('Reunião marcada');
    expect(cards[2].phase.fields.map((field) => field.name)).toEqual(['meeting_date']);
    const legacyRows = await rows<{ title: string; name: string }>(
      `SELECT c.title, p.name FROM "Card" c JOIN "Phase" p ON p.id = c."phaseId" WHERE c.id LIKE 'mig\\_%' ORDER BY c."order"`,
    );
    expect(legacyRows.map((row) => row.name)).toEqual(['Proposta', 'Ganho', 'Reunião marcada']);
  });

  it('índice parcial: no máximo uma Etapa de cada tipo oficial por funil, só no mesmo funil (R1.7)', async () => {
    // Fora do índice (NAO_CLASSIFICADA e OUTRA): repetir é permitido.
    await sql(`INSERT INTO "Phase" (id, name, "order", "pipeId", "stageType", "updatedAt") VALUES ('mig_o1', 'Outra 1', 10, 'mig_p1', 'OUTRA', now()), ('mig_o2', 'Outra 2', 11, 'mig_p1', 'OUTRA', now())`);
    await sql(`INSERT INTO "Phase" (id, name, "order", "pipeId", "stageType", "updatedAt") VALUES ('mig_n1', 'Livre', 12, 'mig_p1', 'NAO_CLASSIFICADA', now())`);
    // Cada tipo oficial: a primeira passa, a segunda no mesmo funil falha, em outro funil passa.
    for (const stage of ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']) {
      const final = stage === 'GANHO' || stage === 'PERDIDO';
      const pipeA = `mig_pa_${stage}`;
      const pipeB = `mig_pb_${stage}`;
      for (const pipe of [pipeA, pipeB]) {
        await sql(`INSERT INTO "Pipe" (id, name, "unitId", "updatedAt") SELECT '${pipe}', 'Funil ${pipe}', id, now() FROM "Unit" WHERE code = 'NEGOCIOS'`);
      }
      const insert = (id: string, pipe: string) =>
        sql(`INSERT INTO "Phase" (id, name, "order", "pipeId", "isFinal", "stageType", "updatedAt") VALUES ('${id}', '${stage}', 0, '${pipe}', ${final}, '${stage}', now())`);
      await insert(`mig_${stage}_1`, pipeA);
      await expectDbRejects(insert(`mig_${stage}_2`, pipeA), { sqlstate: '23505', name: 'Phase_unique_stage_type_per_pipe' }, `segunda etapa ${stage} no mesmo funil`);
      await insert(`mig_${stage}_3`, pipeB);
    }
    // Duas etapas RP também são recusadas ao reclassificar (UPDATE), não só ao inserir.
    await sql(`UPDATE "Phase" SET "stageType" = 'RP' WHERE id = 'mig_ph3'`);
    await expectDbRejects(sql(`UPDATE "Phase" SET "stageType" = 'RP' WHERE id = 'mig_ph2'`), { sqlstate: '23505', name: 'Phase_unique_stage_type_per_pipe' }, 'reclassificar uma segunda RP');
    await sql(`UPDATE "Phase" SET "stageType" = 'NAO_CLASSIFICADA' WHERE id = 'mig_ph3'`);
  });

  it('CHECK: GANHO e PERDIDO precisam ser etapas finais (R1.7)', async () => {
    await sql(`INSERT INTO "Pipe" (id, name, "unitId", "updatedAt") SELECT 'mig_pc', 'Funil check', id, now() FROM "Unit" WHERE code = 'NEGOCIOS'`);
    for (const stage of ['GANHO', 'PERDIDO']) {
      await expectDbRejects(
        sql(`INSERT INTO "Phase" (id, name, "order", "pipeId", "isFinal", "stageType", "updatedAt") VALUES ('mig_c_${stage}', '${stage}', 0, 'mig_pc', false, '${stage}', now())`),
        { sqlstate: '23514', name: 'Phase_won_lost_must_be_final' },
        `${stage} não final`,
      );
    }
    // Tornar final uma etapa GANHO existente é permitido; desmarcar a final dela não é.
    await expectDbRejects(sql(`UPDATE "Phase" SET "isFinal" = false WHERE id = 'mig_GANHO_1'`), { sqlstate: '23514', name: 'Phase_won_lost_must_be_final' }, 'desmarcar final de GANHO');
    // Tipos sem a regra aceitam etapa não final.
    await sql(`INSERT INTO "Phase" (id, name, "order", "pipeId", "isFinal", "stageType", "updatedAt") VALUES ('mig_c_ok1', 'Outra', 0, 'mig_pc', false, 'OUTRA', now()), ('mig_c_ok2', 'Sem tipo', 1, 'mig_pc', false, 'NAO_CLASSIFICADA', now())`);
  });

  it('CHECK de finalidade do documento e unicidade de meetingId (R4.x, R5.3, R6.1)', async () => {
    await sql(`INSERT INTO "CardMeeting" (id, "cardId", type, "createdByName", "updatedAt") VALUES ('mig_m1', 'mig_c3', 'RD', 'Pessoa legada', now())`);
    const doc = (id: string, purpose: string, meetingId: string | null, version: number) =>
      sql(`INSERT INTO "CardDocumentAttachment" (id, "cardId", purpose, "meetingId", version, "fileName", "mimeType", "sizeBytes", data) VALUES ('${id}', 'mig_c3', '${purpose}', ${meetingId ? `'${meetingId}'` : 'NULL'}, ${version}, 'x.pdf', 'application/pdf', 4, '\\x25504446'::bytea)`);
    const check = { sqlstate: '23514', name: 'CardDocumentAttachment_purpose_meeting' };
    await expectDbRejects(doc('mig_d_bad1', 'DIAGNOSTICO', null, 1), check, 'DIAGNOSTICO sem meetingId');
    await expectDbRejects(doc('mig_d_bad2', 'PROPOSTA', 'mig_m1', 1), check, 'PROPOSTA com meetingId');
    await expectDbRejects(doc('mig_d_bad3', 'OUTRO', null, 1), check, 'finalidade desconhecida');
    await doc('mig_d_ok1', 'DIAGNOSTICO', 'mig_m1', 1);
    await doc('mig_d_ok2', 'PROPOSTA', null, 1);
    await expectDbRejects(doc('mig_d_dup1', 'DIAGNOSTICO', 'mig_m1', 2), { sqlstate: '23505', name: 'CardDocumentAttachment_meetingId_key' }, 'segundo documento na mesma reunião');
    await expectDbRejects(doc('mig_d_dup2', 'PROPOSTA', null, 1), { sqlstate: '23505', name: 'CardDocumentAttachment_cardId_purpose_version_key' }, 'mesma versão da proposta');
    await doc('mig_d_ok3', 'PROPOSTA', null, 2);
  });

  it('Restrict: Card com CommercialEvent ou CardMeeting não pode ser excluído (R16.8)', async () => {
    // mig_c3 já tem a reunião mig_m1 (com documento) do teste anterior.
    await expectDbRejects(sql(`DELETE FROM "Card" WHERE id = 'mig_c3'`), { sqlstate: '23503', name: 'CardMeeting_cardId_fkey' }, 'Card com reunião');
    await sql(`INSERT INTO "CommercialEvent" (id, "cardId", type, "actorNameSnapshot") VALUES ('mig_e1', 'mig_c1', 'CLOSED_WON', 'Pessoa legada')`);
    await expectDbRejects(sql(`DELETE FROM "Card" WHERE id = 'mig_c1'`), { sqlstate: '23503', name: 'CommercialEvent_cardId_fkey' }, 'Card com evento comercial');
    expect(Number((await rows<{ n: bigint }>(`SELECT count(*) AS n FROM "Card" WHERE id IN ('mig_c1', 'mig_c3')`))[0].n)).toBe(2);
    // Sem a trava, a exclusão funciona (o Restrict era o único impedimento) e o anexo legado cai em cascata.
    await sql(`DELETE FROM "CommercialEvent" WHERE id = 'mig_e1'`);
    await sql(`DELETE FROM "Card" WHERE id = 'mig_c1'`);
    expect(Number((await rows<{ n: bigint }>(`SELECT count(*) AS n FROM "CardAttachment" WHERE id = 'mig_a1'`))[0].n)).toBe(0);
    // A reunião só sai explicitamente; o documento dela vai junto (cascata) e depois o Card pode sair.
    await sql(`DELETE FROM "CardMeeting" WHERE id = 'mig_m1'`);
    expect(Number((await rows<{ n: bigint }>(`SELECT count(*) AS n FROM "CardDocumentAttachment" WHERE id = 'mig_d_ok1'`))[0].n)).toBe(0);
    await sql(`DELETE FROM "Card" WHERE id = 'mig_c3'`);
  });
});
