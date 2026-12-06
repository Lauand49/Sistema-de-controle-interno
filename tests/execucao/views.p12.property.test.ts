// Feature: execucao-projetos, Property 12: Visibilidade é estritamente decrescente
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildProjectViews, type RawProject } from '@/lib/execucao/views';
import { PROJECT_DETAIL_ONLY_KEYS } from '@/lib/execucao/types';
import type { UnitAuthority } from '@/lib/org/types';

const SECRET_EMAIL = 'segredo@scitecjr.com';
const SECRET_VALUE = 'VALOR-ORIGINAL-9999';

const date = fc.integer({ min: Date.UTC(2025, 0, 1), max: Date.UTC(2027, 11, 31) }).map((t) => new Date(t));
const id = fc.uuid();
const personArb = fc.record({ id, name: fc.string({ minLength: 1, maxLength: 12 }) });

const authorityArb: fc.Arbitrary<UnitAuthority> = fc.oneof(
  fc.record({ status: fc.constant('MANAGED' as const), managerId: id }),
  fc.record({
    status: fc.constant('VACANT' as const),
    responsibleRole: fc.constant('VICE'),
    responsibleIds: fc.array(id, { maxLength: 2 }),
    delegateIds: fc.array(id, { maxLength: 2 }),
  }),
) as fc.Arbitrary<UnitAuthority>;

const stageArb = fc.record({
  id,
  unit: fc.record({ code: fc.string({ minLength: 1, maxLength: 6 }), name: fc.string({ maxLength: 10 }) }),
  order: fc.integer({ min: 1, max: 20 }),
  status: fc.constantFrom('BLOQUEADA', 'LIBERADA', 'INICIADA', 'CONCLUIDA', 'CANCELADA') as fc.Arbitrary<never>,
  plannedSize: fc.integer({ min: 1, max: 10 }),
  actualSize: fc.option(fc.integer({ min: 1, max: 10 }), { nil: null }),
  dueDateOriginal: date,
  dueDateCurrent: date,
  deliverable: fc.option(fc.string({ maxLength: 10 }), { nil: null }),
  team: fc.array(personArb, { maxLength: 3 }),
  authority: authorityArb,
});

const rawArb: fc.Arbitrary<RawProject> = fc
  .record({
    id,
    name: fc.string({ maxLength: 15 }),
    shortDescription: fc.string({ maxLength: 20 }),
    status: fc.constantFrom('AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO', 'CONCLUIDO', 'CANCELADO') as fc.Arbitrary<never>,
    predictedValue: fc.option(fc.constant('R$ 1.000,00'), { nil: null }),
    proposalPdfHref: fc.option(fc.constant('/api/x'), { nil: null }),
    generalDueDateOriginal: date,
    generalDueDateCurrent: date,
    responsibleRole: fc.option(fc.record({ code: fc.constant('DIR'), name: fc.constant('Diretoria') }), { nil: null }),
    stages: fc.array(stageArb, { maxLength: 4 }),
    now: date,
  })
  .chain((base) =>
    fc
      .record({
        pendencies: fc.array(
          fc.record({
            id,
            stageId: base.stages.length ? fc.constantFrom(...base.stages.map((s) => s.id)) : id,
            reason: fc.string({ maxLength: 10 }),
            startedAt: date,
            startedBy: personArb,
            endedAt: fc.option(date, { nil: null }),
            endedBy: fc.option(personArb, { nil: null }),
          }),
          { maxLength: 3 },
        ),
        events: fc.array(
          fc.record({
            id,
            type: fc.constant('X'),
            description: fc.string({ maxLength: 10 }),
            createdAt: date,
            actorNameSnapshot: fc.string({ maxLength: 8 }),
            metadata: fc.constant({ capacity: 'COVERAGE', email: SECRET_EMAIL }),
          }),
          { maxLength: 3 },
        ),
      })
      .map((extra) => ({
        ...base,
        ...extra,
        peopleNames: {},
        officialTitles: {},
        // campos extras que jamais podem aparecer na saída
        originalProposalValue: SECRET_VALUE,
        email: SECRET_EMAIL,
      })) as fc.Arbitrary<RawProject>,
  );

describe('Property 12: Visibilidade é estritamente decrescente', () => {
  it('sem acesso ao detalhe, só o resumo sai; o resumo é idêntico e nunca contém campos do detalhe', () => {
    fc.assert(
      fc.property(rawArb, (raw) => {
        const denied = buildProjectViews(raw, false);
        const allowed = buildProjectViews(raw, true);

        expect(denied.detail).toBeNull();
        expect(allowed.detail).not.toBeNull();
        expect(denied.summary).toEqual(allowed.summary);

        const summaryKeys = Object.keys(denied.summary);
        for (const k of PROJECT_DETAIL_ONLY_KEYS) expect(summaryKeys).not.toContain(k);

        // campos do que o negado vê ⊆ campos do que o permitido vê, e a inclusão é estrita
        const detailKeys = Object.keys(allowed.detail!);
        for (const k of summaryKeys) expect(detailKeys).toContain(k);
        for (const k of PROJECT_DETAIL_ONLY_KEYS) expect(detailKeys).toContain(k);
        expect(detailKeys.length).toBeGreaterThan(summaryKeys.length);

        // nada do raw fora do contrato vaza em nenhuma visão
        const json = JSON.stringify(allowed);
        expect(json).not.toContain(SECRET_VALUE);
        expect(json).not.toContain(SECRET_EMAIL);
      }),
      { numRuns: 100 },
    );
  });
});
