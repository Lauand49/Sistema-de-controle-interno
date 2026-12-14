/**
 * Tarefa 10.7: plano do projeto e valores do Card com Postgres real.
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Usa as funções reais de `lib/commercial/repository.ts` (movimentação) e os handlers reais das rotas `project-plan`,
 * `value-adjustment` e `commercial`, com `@/auth` simulado e `withAuth` lendo o ator do banco. O plano é editado e
 * confirmado pela Diretoria de Projetos (D-28); valores e leitura do histórico, pela Presidência. Todos os ids criados
 * começam por um prefixo único, apagado no início e no fim.
 *
 * Cobre: plano alterado depois de confirmado volta a rascunho e bloqueia o Fechamento (R9.6, R9.8); Property 14 (o ajuste
 * nunca altera o valor original) e Property 17 (histórico completo e ordenado, último valueAfter = valor final) contra o
 * banco; ajuste bloqueado com Projeto CONCLUIDO; justificativa obrigatória; origem `IA_SUGERIDO` sem prova rebaixada a
 * `MANUAL` com `downgraded` (D-72).
 *
 * Requisitos: 9.6, 9.8, 10.6, 10.7, 10.9, 10.10, 10.11.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import type { PrismaClient } from '@prisma/client';
import { buildExtractionMetadata } from '@/lib/commercial/plan-suggestion-proof';
import {
  RUN_INTEGRATION,
  at,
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
type PlanUnit = { unitCode: string; order: number; plannedSize?: number; dueDate?: string; source?: 'MANUAL' | 'IA_SUGERIDO' };

const TEC = 'TEC_SOFTWARE';
const DESIGN = 'DESIGN_CONCEPCAO';
const baseUnits = (): PlanUnit[] => [
  { unitCode: TEC, order: 1, plannedSize: 3, dueDate: '2030-04-10' },
  { unitCode: DESIGN, order: 2, plannedSize: 2, dueDate: '2030-04-20' },
];

describe.skipIf(!RUN_INTEGRATION)('fluxo comercial — plano e valores (Postgres)', () => {
  const prefix = uniquePrefix('plv');
  let db: PrismaClient;
  let fx: Fixtures;
  let funnel: FunnelFixture;
  let pres: UserFixture;
  let director: UserFixture;
  let repo: Awaited<ReturnType<typeof loadRepository>>;
  let r: Routes;

  const actorRef = () => ({ id: pres.id, name: pres.name });

  async function refused(operation: Promise<unknown>): Promise<{ code?: string; status?: number; message: string }> {
    try {
      await operation;
    } catch (error) {
      const e = error as { code?: string; status?: number; message?: string };
      return { code: e.code, status: e.status, message: e.message ?? '' };
    }
    throw new Error('A operação deveria ter sido recusada.');
  }

  /** Card na RP pronto para fechar, exceto pelo plano: RP realizada e PDF da proposta (sem plano). */
  async function rpCard() {
    const card = await fx.card(funnel, 'RP');
    await fx.meeting(card.id, 'RP', pres, { scheduledAt: at(1), heldAt: at(2) });
    await fx.proposalAttachment(card.id, 1, pres);
    return card;
  }

  const savePlan = (cardId: string, body: { generalDueDate?: string | null; units: PlanUnit[]; confirm?: boolean; suggestionRef?: string | null }) =>
    callRoute(director.id, r.plan.PATCH, { method: 'PATCH', params: { id: cardId }, json: body });
  const closeCard = (cardId: string) =>
    repo.moveCommercialCard({ cardId, targetPhaseId: funnel.phases.GANHO.id, originalProposalValue: '8000.00', finalNegotiatedValue: '8000.00', actor: actorRef() });
  const adjust = (cardId: string, value: string, justification = 'Renegociação com o cliente.') =>
    callRoute(pres.id, r.adjust.POST, { params: { id: cardId }, json: { value, justification } });
  const commercial = (cardId: string) => callRoute(pres.id, r.commercial.GET, { method: 'GET', params: { id: cardId } });
  const planRow = (cardId: string) => db.cardProjectPlan.findUniqueOrThrow({ where: { cardId }, include: { units: { include: { unit: true }, orderBy: { order: 'asc' } } } });
  const cardRow = (cardId: string) => db.card.findUniqueOrThrow({ where: { id: cardId } });
  const events = (cardId: string, type?: string) => db.commercialEvent.findMany({ where: { cardId, ...(type ? { type } : {}) }, orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }] });

  /** Tudo o que uma recusa não pode alterar. */
  async function stateOf(cardId: string) {
    return { card: await cardRow(cardId), events: await events(cardId), projects: await db.project.count({ where: { cardId } }), activities: await db.cardActivity.count({ where: { cardId } }) };
  }

  beforeAll(async () => {
    ({ db } = await openCommercialDb());
    fx = createFixtures(db, prefix);
    await cleanupCommercial(db, prefix);
    repo = await loadRepository();
    r = {
      plan: await import('@/app/api/cards/[id]/project-plan/route'),
      adjust: await import('@/app/api/cards/[id]/value-adjustment/route'),
      commercial: await import('@/app/api/cards/[id]/commercial/route'),
    };
    pres = await fx.user('PRESIDENTE', { name: 'Presidente de teste' });
    director = await fx.user('DIRETORIA_PROJETOS', { name: 'Diretora de Projetos' });
    funnel = await fx.funnel();
  }, 300_000);

  afterAll(async () => {
    if (!db) return;
    await cleanupCommercial(db, prefix);
    await db.$disconnect();
  }, 60_000);

  // ───────────────────────── Plano: alterar depois de confirmar (R9.6, R9.8) ─────────────────────────

  const edits: { label: string; body: () => { generalDueDate: string; units: PlanUnit[] } }[] = [
    { label: 'prazo de uma unidade', body: () => ({ generalDueDate: '2030-04-30', units: [{ ...baseUnits()[0], dueDate: '2030-04-12' }, baseUnits()[1]] }) },
    { label: 'tamanho da equipe de uma unidade', body: () => ({ generalDueDate: '2030-04-30', units: [{ ...baseUnits()[0], plannedSize: 5 }, baseUnits()[1]] }) },
    { label: 'prazo geral', body: () => ({ generalDueDate: '2030-05-15', units: baseUnits() }) },
    { label: 'remoção de uma unidade', body: () => ({ generalDueDate: '2030-04-30', units: [baseUnits()[0]] }) },
  ];

  it.each(edits)('plano alterado depois de confirmado ($label) volta a não confirmado e bloqueia o Fechamento (R9.6, R9.8)', async ({ body }) => {
    const card = await rpCard();
    const confirmed = await savePlan(card.id, { generalDueDate: '2030-04-30', units: baseUnits(), confirm: true });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(confirmed.body).toEqual({ confirmed: true, units: 2 });
    expect((await planRow(card.id)).confirmed).toBe(true);
    expect(await events(card.id, 'PLAN_CONFIRMED')).toHaveLength(1);

    // Edição sem confirmar: o plano volta a rascunho (quem confirmou e quando também saem).
    const edit = body();
    const edited = await savePlan(card.id, { ...edit, confirm: false });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body).toMatchObject({ confirmed: false, units: edit.units.length });
    const draft = await planRow(card.id);
    expect(draft).toMatchObject({ confirmed: false, confirmedAt: null, confirmedById: null });
    expect(draft.units).toHaveLength(edit.units.length);
    expect(await events(card.id, 'PLAN_CONFIRMED')).toHaveLength(1); // nenhuma nova confirmação gravada

    // O Fechamento é recusado por causa do plano e não grava nada.
    const before = await stateOf(card.id);
    const refusal = await refused(closeCard(card.id));
    expect(refusal).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(refusal.message).toMatch(/plano do projeto/i);
    expect(await stateOf(card.id)).toEqual(before);
    expect((await cardRow(card.id)).phaseId).toBe(funnel.phases.RP.id);
    expect(await events(card.id, 'CLOSED_WON')).toHaveLength(0);
    expect(await events(card.id, 'RP_CONCLUDED')).toHaveLength(0);
    expect(await db.project.count({ where: { cardId: card.id } })).toBe(0);

    // Confirmar de novo libera o Fechamento e cria o Projeto a partir do plano confirmado.
    const reconfirmed = await savePlan(card.id, { ...edit, confirm: true });
    expect(reconfirmed.status, JSON.stringify(reconfirmed.body)).toBe(200);
    expect(reconfirmed.body).toMatchObject({ confirmed: true });
    expect((await closeCard(card.id)).changed).toBe(true);
    expect((await cardRow(card.id)).phaseId).toBe(funnel.phases.GANHO.id);
    const project = await db.project.findFirstOrThrow({ where: { cardId: card.id }, include: { stages: true } });
    expect(project.status).toBe('AGUARDANDO_ALOCACAO');
    expect(project.stages).toHaveLength(edit.units.length);
  });

  it('Card sem plano também não fecha (R9.6)', async () => {
    const card = await rpCard();
    const before = await stateOf(card.id);
    expect(await refused(closeCard(card.id))).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED', status: 422 });
    expect(await stateOf(card.id)).toEqual(before);
  });

  // ───────────────────────── Valor: Property 14 e Property 17 com banco ─────────────────────────

  /** Confere o histórico devolvido pela rota contra o que foi aceito (Property 17) e o valor original (Property 14). */
  async function expectCompleteHistory(cardId: string, accepted: { before: string; after: string; justification: string }[], original: string, current: string) {
    const res = await commercial(cardId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { valueHistory } = res.body;
    // Um registro por mudança: conclusão da RP, Fechamento e cada Ajuste aceito, nesta ordem.
    expect(valueHistory.entries.map((entry: { type: string }) => entry.type)).toEqual(['RP_CONCLUDED', 'CLOSED_WON', ...accepted.map(() => 'VALUE_ADJUSTED')]);
    const times = valueHistory.entries.map((entry: { occurredAt: string }) => new Date(entry.occurredAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    const [rp, closing, ...adjusts] = valueHistory.entries;
    expect(rp).toMatchObject({ valueBefore: null, valueAfter: original, actorName: pres.name });
    expect(closing).toMatchObject({ valueBefore: original, valueAfter: original, actorName: pres.name, justification: null }); // sem diferença, sem justificativa
    adjusts.forEach((entry: Record<string, unknown>, index: number) => {
      expect(entry, `ajuste ${index + 1}`).toMatchObject({ valueBefore: accepted[index].before, valueAfter: accepted[index].after, actorName: pres.name, justification: accepted[index].justification });
      expect(typeof entry.occurredAt).toBe('string');
    });
    expect(valueHistory.entries[valueHistory.entries.length - 1].valueAfter).toBe(current);
    expect(valueHistory.current).toBe(current);
    expect(valueHistory.original).toMatchObject({ value: original, confirmedBy: pres.name });
    const card = await cardRow(cardId);
    expect(card.finalNegotiatedValue?.toFixed(2)).toBe(current);
    expect(card.originalProposalValue?.toFixed(2)).toBe(original); // Property 14
  }

  it('ajustes de valor mantêm o valor original e geram histórico completo e ordenado (Property 14 e 17)', async () => {
    const won = await fx.closedWonCard(funnel, pres, { value: '5000.00' });
    const accepted: { before: string; after: string; justification: string }[] = [];
    let current = '5000.00';
    for (const [index, value] of ['6000.00', '4500.50', '7200.00'].entries()) {
      const justification = `Ajuste número ${index + 1}.`;
      const res = await adjust(won.card.id, value, `  ${justification}  `); // a justificativa gravada é a aparada
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      accepted.push({ before: current, after: value, justification });
      current = value;
      const card = await cardRow(won.card.id);
      expect(card.originalProposalValue?.toFixed(2)).toBe('5000.00');
      expect(card.finalNegotiatedValue?.toFixed(2)).toBe(value);
    }
    // Mesmo valor que o vigente: recusado e nada novo no histórico.
    const eventsBefore = (await events(won.card.id)).length;
    const same = await adjust(won.card.id, current);
    expect(same.status).toBe(422);
    expect(same.body.code).toBe('VALUE_UNCHANGED');
    expect(await events(won.card.id)).toHaveLength(eventsBefore);
    await expectCompleteHistory(won.card.id, accepted, '5000.00', current);
  });

  it('Property 14 e 17 para qualquer sequência de ajustes, com recusa do valor repetido', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.integer({ min: 100, max: 99_999_999 }), { minLength: 1, maxLength: 5 }), async (cents) => {
        const won = await fx.closedWonCard(funnel, pres, { value: '5000.00' });
        const accepted: { before: string; after: string; justification: string }[] = [];
        let current = '5000.00';
        for (const [index, amount] of cents.entries()) {
          const value = (amount / 100).toFixed(2);
          const justification = `Ajuste ${index + 1}.`;
          const res = await adjust(won.card.id, value, justification);
          if (value === current) {
            expect(res.status).toBe(422);
            expect(res.body.code).toBe('VALUE_UNCHANGED');
          } else {
            expect(res.status, JSON.stringify(res.body)).toBe(200);
            accepted.push({ before: current, after: value, justification });
            current = value;
          }
          expect((await cardRow(won.card.id)).originalProposalValue?.toFixed(2)).toBe('5000.00');
        }
        await expectCompleteHistory(won.card.id, accepted, '5000.00', current);
      }),
      { numRuns: 4 },
    );
  }, 300_000);

  it('com o Projeto CONCLUIDO o ajuste é recusado com 422 PROJECT_ALREADY_COMPLETED e nada é gravado (R10.9)', async () => {
    const won = await fx.closedWonCard(funnel, pres, { value: '5000.00' });
    expect((await adjust(won.card.id, '5500.00')).status).toBe(200); // ainda aguardando alocação: permitido
    await db.project.updateMany({ where: { cardId: won.card.id }, data: { status: 'CONCLUIDO', completedAt: new Date(), completedById: pres.id, completedValue: '5500.00' } });
    const before = await stateOf(won.card.id);
    const res = await adjust(won.card.id, '9000.00');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('PROJECT_ALREADY_COMPLETED');
    expect(await stateOf(won.card.id)).toEqual(before);
    const card = await cardRow(won.card.id);
    expect(card.finalNegotiatedValue?.toFixed(2)).toBe('5500.00');
    expect(card.originalProposalValue?.toFixed(2)).toBe('5000.00');
    expect((await events(won.card.id, 'VALUE_ADJUSTED'))).toHaveLength(1);
  });

  it('o ajuste exige justificativa: vazia, só de espaços ou acima de 1.000 caracteres é recusada sem efeito (R10.6)', async () => {
    const won = await fx.closedWonCard(funnel, pres, { value: '5000.00' });
    const before = await stateOf(won.card.id);
    for (const justification of ['', '   \n\t ']) {
      const res = await adjust(won.card.id, '5100.00', justification);
      expect(res.status, JSON.stringify(justification)).toBe(400);
      expect(res.body.code).toBe('BLANK_REQUIRED_TEXT');
    }
    expect((await adjust(won.card.id, '5100.00', 'x'.repeat(1_001))).status).toBe(400);
    const missing = await callRoute(pres.id, r.adjust.POST, { params: { id: won.card.id }, json: { value: '5100.00' } });
    expect(missing.status).toBe(400);
    expect(await stateOf(won.card.id)).toEqual(before);

    // O limite de 1.000 caracteres é aceito.
    const limit = 'y'.repeat(1_000);
    expect((await adjust(won.card.id, '5100.00', limit)).status).toBe(200);
    const [adjusted] = await events(won.card.id, 'VALUE_ADJUSTED');
    expect(adjusted).toMatchObject({ justification: limit, actorId: pres.id, actorNameSnapshot: pres.name });
    expect(adjusted.valueBefore?.toFixed(2)).toBe('5000.00');
    expect(adjusted.valueAfter?.toFixed(2)).toBe('5100.00');
  });

  // ───────────────────────── Origem IA_SUGERIDO sem prova (D-72) ─────────────────────────

  const sources = async (cardId: string) => Object.fromEntries((await planRow(cardId)).units.map((unit) => [unit.unit.code, unit.source]));
  const suggestion = (cardId: string, planSuggestions: { unitCode: string; order: number }[]) =>
    db.cardActivity.create({ data: { cardId, userId: director.id, type: 'COMMENT', description: 'Extração da proposta solicitada.', metadata: buildExtractionMetadata(1, planSuggestions) } });
  const aiUnits = (): PlanUnit[] => baseUnits().map((unit) => ({ ...unit, source: 'IA_SUGERIDO' as const }));

  it('IA_SUGERIDO sem prova é gravado como MANUAL e a resposta lista `downgraded` (D-72)', async () => {
    const card = await fx.card(funnel, 'RP');
    const res = await savePlan(card.id, { generalDueDate: '2030-04-30', units: aiUnits() });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ confirmed: false, units: 2, downgraded: [TEC, DESIGN] });
    expect(await sources(card.id)).toEqual({ [TEC]: 'MANUAL', [DESIGN]: 'MANUAL' });
  });

  it('com prova da extração do próprio Card só a unidade sugerida mantém IA_SUGERIDO; as demais caem para MANUAL (D-72)', async () => {
    const card = await fx.card(funnel, 'RP');
    const proof = await suggestion(card.id, [{ unitCode: TEC, order: 1 }]);
    const res = await savePlan(card.id, { generalDueDate: '2030-04-30', units: aiUnits(), suggestionRef: proof.id });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ confirmed: false, units: 2, downgraded: [DESIGN] });
    expect(await sources(card.id)).toEqual({ [TEC]: 'IA_SUGERIDO', [DESIGN]: 'MANUAL' });

    // Unidade já gravada como IA_SUGERIDO neste Card continua comprovada ao reeditar o rascunho, sem a referência.
    const again = await savePlan(card.id, { generalDueDate: '2030-04-30', units: [{ ...aiUnits()[0], dueDate: '2030-04-11' }, baseUnits()[1]] });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toEqual({ confirmed: false, units: 2 }); // sem `downgraded`
    expect(await sources(card.id)).toEqual({ [TEC]: 'IA_SUGERIDO', [DESIGN]: 'MANUAL' });
  });

  it('a prova de OUTRO Card ou um identificador inexistente não vale (D-72)', async () => {
    const owner = await fx.card(funnel, 'RP');
    const other = await fx.card(funnel, 'RP');
    const proof = await suggestion(owner.id, [{ unitCode: TEC, order: 1 }, { unitCode: DESIGN, order: 2 }]);
    for (const suggestionRef of [proof.id, `${prefix}inexistente`]) {
      const res = await savePlan(other.id, { generalDueDate: '2030-04-30', units: aiUnits(), suggestionRef });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.downgraded).toEqual([TEC, DESIGN]);
      expect(await sources(other.id)).toEqual({ [TEC]: 'MANUAL', [DESIGN]: 'MANUAL' });
    }
  });
});
