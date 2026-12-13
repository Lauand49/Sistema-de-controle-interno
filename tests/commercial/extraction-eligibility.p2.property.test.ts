// Feature: fluxo-comercial-funil-dashboard, Property 2: stageType nunca é lido por nome fora da compatibilidade
/**
 * Property 2, parte da extração por IA (D-70): a elegibilidade depende só do `stageType`. Renomear uma Etapa classificada
 * (qualquer string) não a altera, e uma Etapa NAO_CLASSIFICADA, mesmo chamada "Proposta", nunca é elegível.
 * A decisão pura é `canExtractProposal`; a rota a aplica sem ler o nome (ver `tests/funnel/proposal-extract-route.test.ts`).
 * **Validates: Requirements 1.5, 1.9, 8.2**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canExtractProposal } from '@/lib/card-attachment';
import { STAGE_TYPES } from '@/lib/stage-type';
import { CLASSIFIED_TYPES, arbPhaseName } from './support/arb-gate';

describe('Property 2 (extração): elegibilidade decidida só pelo tipo da Etapa', () => {
  it('Etapa classificada: o resultado é o mesmo para qualquer nome e só RP é elegível', () => {
    fc.assert(
      fc.property(fc.constantFrom(...CLASSIFIED_TYPES), (stageType) => {
        const decision = canExtractProposal(stageType);
        expect(decision).toEqual(stageType === 'RP' ? { ok: true } : { ok: false, code: 'STAGE_NOT_RP', status: 400 });
      }),
      { numRuns: 100 },
    );
  });

  it('o nome não é entrada da decisão: a função ignora qualquer argumento além do tipo', () => {
    fc.assert(
      fc.property(fc.constantFrom(...STAGE_TYPES), arbPhaseName, arbPhaseName, (stageType, nameA, nameB) => {
        const decide = canExtractProposal as unknown as (type: string, name: string) => unknown;
        expect(decide(stageType, nameA)).toEqual(decide(stageType, nameB));
        expect(decide(stageType, nameA)).toEqual(canExtractProposal(stageType));
      }),
      { numRuns: 100 },
    );
  });

  it('NAO_CLASSIFICADA (ou sem tipo), inclusive chamada "Proposta", nunca é elegível: 422 STAGE_NOT_CLASSIFIED_RP', () => {
    fc.assert(
      fc.property(fc.constantFrom('Proposta', 'proposta comercial', 'PROPOSTA', 'Reunião de Proposta'), fc.constantFrom('NAO_CLASSIFICADA', null, undefined, ''), (_name, stageType) => {
        expect(canExtractProposal(stageType)).toEqual({ ok: false, code: 'STAGE_NOT_CLASSIFIED_RP', status: 422 });
      }),
      { numRuns: 100 },
    );
  });

  it('compatibilidade: o anexo segue o nome em NAO_CLASSIFICADA, a extração não (exceção D-70)', async () => {
    const { canAttachProposal } = await import('@/lib/card-attachment');
    expect(canAttachProposal('NAO_CLASSIFICADA', 'Proposta')).toBe(true);
    expect(canExtractProposal('NAO_CLASSIFICADA').ok).toBe(false);
  });
});
