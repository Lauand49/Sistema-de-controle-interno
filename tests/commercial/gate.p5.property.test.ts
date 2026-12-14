// Feature: fluxo-comercial-funil-dashboard, Property 5: Diagnóstico exigido uma vez, no lugar certo
/**
 * Property 5: para um Card com `createdDirectlyInRp = true`, o requisito de diagnóstico (registro, ou documento de
 * uma reunião RD não oculta) e de ao menos uma reunião RD realizada se aplica à saída da RP; para os demais,
 * aplica-se só à saída da RD (a saída da RP não pede diagnóstico nem a reunião RD de novo). Registrar a reunião RD,
 * o documento e o diagnóstico com o Card na RP não muda a Etapa: o gate só lê fatos e não tem como mover o Card
 * (a janela de registro está na Property 22).
 * **Validates: Requirements 4.3, 4.10, 5.10, 5.11**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { computeTransition, type TransitionRequirements } from '@/lib/funnel-gate';
import type { CardGateFacts } from '@/lib/commercial/types';
import { arbFacts, arbMoneyText, arbStandardFunnel, buildPhases, type GateMeeting } from './support/arb-gate';

const visible = (meetings: readonly GateMeeting[]) => meetings.filter((m) => !m.hiddenAt);
const heldRd = (meetings: readonly GateMeeting[]) => visible(meetings).some((m) => m.type === 'RD' && m.heldAt);
const heldRp = (meetings: readonly GateMeeting[]) => visible(meetings).some((m) => m.type === 'RP' && m.heldAt);
const diagnosticSatisfied = (f: CardGateFacts & { meetings: GateMeeting[] }) => {
  const text = f.fieldValues.diagnostic_conclusions;
  return (typeof text === 'string' && text.trim() !== '') || visible(f.meetings).some((m) => m.type === 'RD' && m.hasDocument);
};
const pendencies = (result: TransitionRequirements) => result.missingFields.map((field) => field.name);

const arbCard = arbFacts.map((f) => f as CardGateFacts & { meetings: GateMeeting[] });

/** Saídas "para frente" não perdidas a partir da Etapa de índice `from` (a Etapa de destino não importa para o diagnóstico). */
function forwardTargets(phases: { stageType?: string }[], from: number): number[] {
  return phases.map((_, index) => index).filter((index) => index > from && phases[index].stageType !== 'PERDIDO');
}

describe('Property 5: Diagnóstico exigido uma vez, no lugar certo', () => {
  it('Card criado direto na RP: a saída da RP exige a RD realizada e o diagnóstico (registro ou documento visível)', () => {
    fc.assert(
      fc.property(arbStandardFunnel, arbCard, fc.option(arbMoneyText, { nil: undefined }), (phases, randomFacts, originalProposalValue) => {
        const card = { ...randomFacts, createdDirectlyInRp: true };
        const rp = phases.findIndex((phase) => phase.stageType === 'RP');
        for (const to of forwardTargets(phases, rp)) {
          const result = computeTransition({ phases, source: phases[rp], target: phases[to], values: {}, hasAttachment: false, facts: card, originalProposalValue });
          expect(result.diagnostic.applies).toBe(true);
          expect(result.diagnostic.satisfied).toBe(diagnosticSatisfied(card));
          expect(pendencies(result).includes('rd-held')).toBe(!heldRd(card.meetings));
          if (!diagnosticSatisfied(card) || !heldRd(card.meetings)) expect(result.ready).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('Card que passou pela RD: o diagnóstico e a RD realizada são exigidos só na saída da RD', () => {
    fc.assert(
      fc.property(arbStandardFunnel, arbCard, (phases, randomFacts) => {
        const card = { ...randomFacts, createdDirectlyInRp: false };
        const rd = phases.findIndex((phase) => phase.stageType === 'RD');
        const rp = phases.findIndex((phase) => phase.stageType === 'RP');

        for (const to of forwardTargets(phases, rd).filter((index) => index <= rp)) {
          const result = computeTransition({ phases, source: phases[rd], target: phases[to], values: {}, hasAttachment: false, facts: card });
          expect(result.diagnostic.applies).toBe(true);
          expect(result.diagnostic.satisfied).toBe(diagnosticSatisfied(card));
          expect(pendencies(result).includes('rd-held')).toBe(!heldRd(card.meetings));
          if (!diagnosticSatisfied(card) || !heldRd(card.meetings)) expect(result.ready).toBe(false);
        }

        // Na saída da RP o diagnóstico e a RD não são pedidos de novo, só a RP realizada.
        for (const to of forwardTargets(phases, rp)) {
          const result = computeTransition({ phases, source: phases[rp], target: phases[to], values: {}, hasAttachment: false, facts: card });
          expect(result.diagnostic.applies).toBe(false);
          expect(pendencies(result)).not.toContain('rd-held');
          expect(pendencies(result).includes('rp-held')).toBe(!heldRp(card.meetings));
        }
      }),
      { numRuns: 100 },
    );
  });

  it('PERDIDO e movimento para trás nunca exigem o diagnóstico, nem de Card criado direto na RP', () => {
    fc.assert(
      fc.property(arbStandardFunnel, arbCard, (phases, randomFacts) => {
        const rp = phases.findIndex((phase) => phase.stageType === 'RP');
        const lost = phases.findIndex((phase) => phase.stageType === 'PERDIDO');
        for (const direct of [true, false]) {
          const card = { ...randomFacts, createdDirectlyInRp: direct };
          for (const [from, to] of [[rp, lost], [rp, 0], [rp, 1]]) {
            const result = computeTransition({ phases, source: phases[from], target: phases[to], values: {}, hasAttachment: false, facts: card });
            expect(result.diagnostic.applies).toBe(false);
            expect(pendencies(result)).not.toContain('rd-held');
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it('exemplo: com a RD realizada e o documento já registrados na RP, o Card criado direto sai da RP sem outra pendência de diagnóstico', () => {
    const phases = buildPhases(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
    const card: CardGateFacts = {
      fieldValues: {}, hasProposalPdf: true, confirmedPlan: true, originalProposalValue: '10.00', finalNegotiatedValue: '10.00',
      createdDirectlyInRp: true, gainCurrent: false, legacyWon: false,
      meetings: [
        { type: 'RP', scheduledAt: '2026-12-01T13:00:00.000Z', heldAt: '2026-12-01T13:00:00.000Z', hasDocument: false },
        { type: 'RD', scheduledAt: '2026-12-01T12:00:00.000Z', heldAt: '2026-12-01T12:00:00.000Z', hasDocument: true },
      ],
    };
    const result = computeTransition({ phases, source: phases[2], target: phases[3], values: {}, hasAttachment: false, facts: card });
    expect(result.diagnostic).toMatchObject({ applies: true, satisfied: true });
    expect(result.ready).toBe(true);
  });
});
