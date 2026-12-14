// Feature: fluxo-comercial-funil-dashboard, Property 7: PDF obrigatório é satisfeito por qualquer versão vigente
/**
 * Property 7: a exigência do PDF da proposta é satisfeita se e somente se existir ao menos uma versão nova da
 * proposta (`CardGateFacts.hasProposalPdf`, calculado a partir de `CardDocumentAttachment`); o anexo legado
 * (`hasAttachment`, de `CardAttachment`) é ignorado em Etapa classificada (D-59).
 *
 * Este arquivo prova a parte do gate (fatos → exigência). Que `hasProposalPdf` venha só de versões novas é
 * decidido por `loadCommercialCard`/repositório (`card.documentAttachments.length > 0`) e fica com a integração.
 * **Validates: Requirements 6.1, 6.10**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { computeTransition } from '@/lib/funnel-gate';
import { arbFactsOrSatisfied, arbMoneyText, arbStandardFunnel } from './support/arb-gate';

describe('Property 7: PDF obrigatório é satisfeito por qualquer versão vigente', () => {
  it('saindo da RP para frente (≠ PERDIDO): presente ⇔ há versão nova; o anexo legado nunca conta', () => {
    fc.assert(
      fc.property(arbStandardFunnel, arbFactsOrSatisfied, fc.boolean(), fc.option(arbMoneyText, { nil: undefined }), (phases, facts, legacyAttachment, originalProposalValue) => {
        const rp = phases.findIndex((phase) => phase.stageType === 'RP');
        for (let to = rp + 1; to < phases.length; to += 1) {
          if (phases[to].stageType === 'PERDIDO') continue;
          const result = computeTransition({
            phases, source: phases[rp], target: phases[to], values: {}, hasAttachment: legacyAttachment, facts, originalProposalValue,
          });
          expect(result.attachment.required).toBe(true);
          expect(result.attachment.present).toBe(facts.hasProposalPdf);
          expect(result.missingFields.some((field) => field.name === 'proposal-pdf')).toBe(!facts.hasProposalPdf);
          if (!facts.hasProposalPdf) expect(result.ready).toBe(false);
          if (result.ready) expect(facts.hasProposalPdf).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('com a versão nova e tudo o mais atendido, a saída da RP fica pronta mesmo sem anexo legado; sem a versão, nunca', () => {
    fc.assert(
      fc.property(arbStandardFunnel, fc.boolean(), (phases, legacyAttachment) => {
        const rp = phases.findIndex((phase) => phase.stageType === 'RP');
        const ganho = phases.findIndex((phase) => phase.stageType === 'GANHO');
        const everything = {
          fieldValues: {}, confirmedPlan: true, originalProposalValue: '10.00', finalNegotiatedValue: '10.00', createdDirectlyInRp: false,
          gainCurrent: false, legacyWon: false, meetings: [{ type: 'RP' as const, scheduledAt: null, heldAt: '2026-12-01T13:00:00.000Z', hasDocument: false }],
        };
        const withPdf = computeTransition({ phases, source: phases[rp], target: phases[ganho], values: {}, hasAttachment: legacyAttachment, facts: { ...everything, hasProposalPdf: true } });
        expect(withPdf.ready).toBe(true);
        const withoutPdf = computeTransition({ phases, source: phases[rp], target: phases[ganho], values: {}, hasAttachment: legacyAttachment, facts: { ...everything, hasProposalPdf: false } });
        expect(withoutPdf.ready).toBe(false);
        expect(withoutPdf.missingFields.map((field) => field.name)).toEqual(['proposal-pdf']);
      }),
      { numRuns: 100 },
    );
  });

  it('PERDIDO e movimento para trás dispensam o PDF (R7.4)', () => {
    fc.assert(
      fc.property(arbStandardFunnel, arbFactsOrSatisfied, fc.boolean(), (phases, facts, legacyAttachment) => {
        const rp = phases.findIndex((phase) => phase.stageType === 'RP');
        const lost = phases.findIndex((phase) => phase.stageType === 'PERDIDO');
        for (const to of [lost, 0, 1]) {
          const result = computeTransition({ phases, source: phases[rp], target: phases[to], values: {}, hasAttachment: legacyAttachment, facts });
          expect(result.attachment.required).toBe(false);
          expect(result.missingFields.some((field) => field.name === 'proposal-pdf')).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });
});
