// Feature: fluxo-comercial-funil-dashboard, Property 3: Unicidade por tipo
/**
 * Property 3: nenhum funil passa `validatePipeStageTypes` com duas Etapas do mesmo tipo entre
 * REUNIAO_MARCADA/RD/RP/GANHO/PERDIDO, nem com uma Etapa GANHO/PERDIDO não final.
 * **Validates: Requirements 1.6, 1.7**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { STAGE_TYPES, validatePipeStageTypes, type StageType } from '@/lib/stage-type';

const UNIQUE: readonly StageType[] = ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO'];

const arbPhases = fc.array(
  fc.record({ id: fc.uuid(), stageType: fc.constantFrom<StageType>(...STAGE_TYPES), isFinal: fc.boolean() }),
  { maxLength: 10 },
);

/** Oráculo escrito de outro jeito: conta por tipo e olha a finalidade, sem reaproveitar o código testado. */
function violatesRules(phases: readonly { stageType: StageType; isFinal: boolean }[]): boolean {
  const counts = new Map<StageType, number>();
  for (const { stageType } of phases) counts.set(stageType, (counts.get(stageType) ?? 0) + 1);
  const repeated = UNIQUE.some((type) => (counts.get(type) ?? 0) > 1);
  const openFinalType = phases.some(({ stageType, isFinal }) => (stageType === 'GANHO' || stageType === 'PERDIDO') && !isFinal);
  return repeated || openFinalType;
}

describe('Property 3: Unicidade por tipo', () => {
  it('um funil só é aceito se não repete tipo único e se GANHO/PERDIDO são finais (e a recusa traz mensagem em português)', () => {
    fc.assert(
      fc.property(arbPhases, (phases) => {
        const result = validatePipeStageTypes(phases);
        expect(result.ok).toBe(!violatesRules(phases));
        if (!result.ok) expect(result.error).toMatch(/^(Só pode haver uma etapa|Etapas do tipo)/);
      }),
      { numRuns: 100 },
    );
  });

  it('qualquer funil com duas Etapas de um tipo único é recusado, qualquer que seja o resto', () => {
    fc.assert(
      fc.property(
        arbPhases,
        fc.constantFrom<StageType>(...UNIQUE),
        (others, repeatedType) => {
          const isFinal = repeatedType === 'GANHO' || repeatedType === 'PERDIDO';
          const phases = [
            ...others,
            { id: 'dup-1', stageType: repeatedType, isFinal },
            { id: 'dup-2', stageType: repeatedType, isFinal },
          ];
          expect(validatePipeStageTypes(phases).ok).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('GANHO ou PERDIDO não final é sempre recusado', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ id: fc.uuid(), stageType: fc.constantFrom<StageType>('OUTRA', 'NAO_CLASSIFICADA', 'RD', 'RP'), isFinal: fc.boolean() }), { maxLength: 6 }),
        fc.constantFrom<StageType>('GANHO', 'PERDIDO'),
        (others, type) => {
          expect(validatePipeStageTypes([...others, { id: 'x', stageType: type, isFinal: false }]).ok).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});
