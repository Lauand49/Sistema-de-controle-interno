/** D-72: a origem `IA_SUGERIDO` só sobrevive quando a unidade está entre as comprovadas; o resto vira `MANUAL`. */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildExtractionMetadata, resolvePlanSources, suggestedUnitsFromActivity } from '@/lib/commercial/plan-suggestion-proof';

const unitCode = fc.constantFrom('DESIGN', 'DADOS', 'TECNOLOGIA', 'ENGENHARIA', 'CIENCIA');
const source = fc.constantFrom<'MANUAL' | 'IA_SUGERIDO' | undefined>('MANUAL', 'IA_SUGERIDO', undefined);

describe('resolvePlanSources', () => {
  it('propriedade: IA_SUGERIDO só fica para unidade comprovada; o resto é MANUAL e downgraded lista os rebaixados', () => {
    // **Validates: Requirements 8.13, 8.14, 9.1**
    fc.assert(fc.property(
      fc.uniqueArray(fc.record({ unitCode, source }), { selector: (item) => item.unitCode, maxLength: 5 }),
      fc.uniqueArray(unitCode),
      (units, trustedCodes) => {
        const trusted = new Set(trustedCodes);
        const result = resolvePlanSources(units, trusted);
        expect(result.units).toHaveLength(units.length);
        for (const [index, unit] of result.units.entries()) {
          const input = units[index];
          expect(unit.unitCode).toBe(input.unitCode);
          expect(unit.source).toBe(input.source === 'IA_SUGERIDO' && trusted.has(input.unitCode) ? 'IA_SUGERIDO' : 'MANUAL');
        }
        const expected = units.filter((item) => item.source === 'IA_SUGERIDO' && !trusted.has(item.unitCode)).map((item) => item.unitCode);
        expect(result.downgraded).toEqual(expected);
      },
    ));
  });
});

describe('suggestedUnitsFromActivity', () => {
  const ok = { cardId: 'c1', type: 'COMMENT', metadata: buildExtractionMetadata(2, [{ unitCode: 'DESIGN', order: 1 }, { unitCode: 'DADOS', order: 2 }]) };

  it('lê as unidades da extração do mesmo Card', () => {
    expect([...suggestedUnitsFromActivity(ok, 'c1')].sort()).toEqual(['DADOS', 'DESIGN']);
  });
  it('não comprova nada para outro Card, atividade ausente, outro tipo, outra ação ou metadata inválida', () => {
    expect(suggestedUnitsFromActivity(ok, 'outro').size).toBe(0);
    expect(suggestedUnitsFromActivity(null, 'c1').size).toBe(0);
    expect(suggestedUnitsFromActivity({ ...ok, type: 'PHASE_CHANGE' }, 'c1').size).toBe(0);
    expect(suggestedUnitsFromActivity({ ...ok, metadata: JSON.stringify({ action: 'X', planSuggestions: [{ unitCode: 'DESIGN' }] }) }, 'c1').size).toBe(0);
    expect(suggestedUnitsFromActivity({ ...ok, metadata: 'não é json' }, 'c1').size).toBe(0);
    expect(suggestedUnitsFromActivity({ ...ok, metadata: JSON.stringify(['DESIGN']) }, 'c1').size).toBe(0);
    expect(suggestedUnitsFromActivity({ ...ok, metadata: buildExtractionMetadata(2) }, 'c1').size).toBe(0); // solicitada, ainda sem lista
  });
  it('a metadata gravada não carrega o conteúdo do PDF nem a evidência (R8.11)', () => {
    const metadata = buildExtractionMetadata(2, [{ unitCode: 'DESIGN', order: 1, evidence: 'trecho do PDF' } as any]);
    expect(metadata).not.toMatch(/trecho do PDF|evidence/);
  });
});
