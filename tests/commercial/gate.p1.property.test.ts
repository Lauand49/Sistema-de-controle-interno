// Feature: fluxo-comercial-funil-dashboard, Property 1: Compatibilidade de NAO_CLASSIFICADA
/**
 * Property 1: para toda Etapa NAO_CLASSIFICADA, o `computeTransition` atual produz exatamente o mesmo resultado
 * que a versão anterior baseada em `phaseKind()` (oráculo `tests/funnel/support/legacy-funnel-gate.ts`, cópia
 * autônoma do commit a42c144), para qualquer combinação de origem/destino/valores/anexo. Os fatos comerciais
 * (`facts`, `originalProposalValue`) são gerados à vontade e nunca podem mudar o resultado de Etapas sem tipo.
 * **Validates: Requirements 1.3**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { computeTransition, transitionMessage, type FlowPhase } from '@/lib/funnel-gate';
import * as legacy from '../funnel/support/legacy-funnel-gate';
import type { StageType } from '@/lib/stage-type';
import { arbFacts, arbMoneyText, arbPhaseName } from './support/arb-gate';

const FIELD_IDS = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5'];
const FIELD_NAMES = ['meeting_date', 'meeting_time', 'proposal_value', 'final_value', 'diagnostic_conclusions', 'client_need', 'loss_reason'];

const arbField = fc.record({
  id: fc.constantFrom(...FIELD_IDS),
  name: fc.constantFrom(...FIELD_NAMES),
  label: fc.string({ maxLength: 12 }),
  type: fc.constantFrom('TEXT', 'CURRENCY', 'DATE', 'TEXTAREA'),
  options: fc.constant(null),
  required: fc.boolean(),
});

/** Sem tipo (Etapa de chamador antigo) ou NAO_CLASSIFICADA explícita: os dois contam como "sem classificação". */
const arbUnclassifiedMarker = fc.constantFrom<StageType | undefined>(undefined, 'NAO_CLASSIFICADA');

const arbValue = fc.oneof(fc.constant(undefined), fc.constant(null), fc.constant(''), fc.constant('   '), fc.string({ minLength: 1, maxLength: 6 }));
const arbValues = fc.dictionary(fc.constantFrom(...FIELD_IDS), arbValue);

function arbInput(names: fc.Arbitrary<string[]>) {
  return fc
    .tuple(
      fc.uniqueArray(fc.integer({ min: 0, max: 30 }), { minLength: 2, maxLength: 6 }),
      names,
      fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
      fc.array(fc.array(arbField, { maxLength: 3 }), { minLength: 6, maxLength: 6 }),
      fc.array(arbUnclassifiedMarker, { minLength: 6, maxLength: 6 }),
      fc.nat(), fc.nat(),
      arbValues, fc.boolean(), fc.boolean(),
      fc.option(arbFacts, { nil: undefined }), fc.option(arbMoneyText, { nil: undefined }),
    )
    .map(([orders, phaseNames, finals, fieldLists, markers, sourceIndex, targetIndex, values, hasAttachment, asMap, facts, originalProposalValue]) => {
      const phases: FlowPhase[] = orders.map((order, index) => ({
        id: `p${index}`,
        name: phaseNames[index % phaseNames.length],
        order,
        isFinal: finals[index],
        fields: fieldLists[index],
        ...(markers[index] ? { stageType: markers[index] } : {}),
      }));
      const source = phases[sourceIndex % phases.length];
      const target = phases[targetIndex % phases.length];
      const valueInput: Map<string, string | null | undefined> | Record<string, unknown> = asMap
        ? new Map(Object.entries(values) as [string, string | null | undefined][])
        : values;
      return { phases, source, target, values: valueInput, hasAttachment, facts, originalProposalValue };
    });
}

const CLASSIC_NAMES = ['Reunião marcada', 'Diagnóstico', 'Proposta', 'Fechado/Ganho', 'Perdido', 'Outra'];

function expectSameAsLegacy(input: ReturnType<typeof arbInput> extends fc.Arbitrary<infer T> ? T : never) {
  const current = computeTransition(input);
  const previous = legacy.computeTransition({
    phases: input.phases, source: input.source, target: input.target, values: input.values, hasAttachment: input.hasAttachment,
  });
  expect(current).toEqual(previous);
  const targetName = input.target.name;
  expect(transitionMessage(current, targetName)).toBe(legacy.transitionMessage(previous, targetName));
}

describe('Property 1: Compatibilidade de NAO_CLASSIFICADA', () => {
  it('nomes quaisquer (inclusive os reconhecidos pelo código antigo): resultado idêntico ao do oráculo', () => {
    fc.assert(fc.property(arbInput(fc.array(arbPhaseName, { minLength: 1, maxLength: 6 })), expectSameAsLegacy), { numRuns: 100 });
  });

  it('funil clássico (Reunião, Diagnóstico, Proposta, Ganho, Perdido): resultado idêntico ao do oráculo, com diagnóstico, PDF e campos', () => {
    fc.assert(fc.property(arbInput(fc.shuffledSubarray(CLASSIC_NAMES, { minLength: 4, maxLength: 6 })), expectSameAsLegacy), { numRuns: 100 });
  });

  it('o oráculo é autônomo: não importa código de produção', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(join(__dirname, '../funnel/support/legacy-funnel-gate.ts'), 'utf8');
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/from\s+['"]/);
  });
});
