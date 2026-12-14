// Feature: fluxo-comercial-funil-dashboard, Property 23: Ocultar reunião preserva o registro e deixa auditoria
/**
 * Property 23: para qualquer reunião (com ou sem documento) de um Card com fechamento e qualquer justificativa
 * válida, a decisão de ocultação mantém inalterados os campos originais, devolve exatamente um resumo para o
 * evento MEETING_HIDDEN e a reunião deixa de contar para as exigências; repetir não produz novo evento; sem
 * fechamento ou com justificativa vazia, só de espaços ou maior que 1.000 caracteres, é recusada sem efeito.
 * **Validates: Requirements 4.15, 4.16, 4.17, 5.1, 5.3, 14.1**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decideHideMeeting, hasDiagnosticDocument, hasHeldMeeting, hasScheduledMeeting } from '@/lib/commercial/meetings';

const arbInstant = fc.date({ min: new Date('2020-01-01T00:00:00Z'), max: new Date('2040-01-01T00:00:00Z'), noInvalidDate: true });
const arbMoment = fc.oneof(fc.constant(null), arbInstant.map((date) => date.toISOString()), arbInstant);

const arbMeeting = fc.record({
  id: fc.uuid(),
  type: fc.constantFrom<'RD' | 'RP'>('RD', 'RP'),
  scheduledAt: arbMoment,
  heldAt: arbMoment,
  hasDocument: fc.boolean(),
  hiddenAt: fc.constant(null),
});

const iso = (value: string | Date | null) => (value instanceof Date ? value.toISOString() : value);

/** Justificativa válida: tem algum caractere que não é espaço em branco e até 1.000 caracteres. */
const arbValidJustification = fc.string({ minLength: 1, maxLength: 1000 }).filter((text) => text.trim().length > 0);
const arbBlankJustification = fc.stringOf(fc.constantFrom(' ', '\t', '\n', '\r'), { maxLength: 30 });
const arbTooLongJustification = fc.integer({ min: 1001, max: 1500 }).map((length) => 'x'.repeat(length));

describe('Property 23: Ocultar reunião preserva o registro e deixa auditoria', () => {
  it('com fechamento e justificativa válida: um único resumo de evento, reunião intacta, e deixa de contar nas exigências', () => {
    fc.assert(
      fc.property(arbMeeting, arbValidJustification, (meeting, justification) => {
        const original = structuredClone(meeting);
        const frozen = Object.freeze({ ...meeting }); // qualquer escrita nos campos originais lançaria erro
        const decision = decideHideMeeting(frozen, true, justification);

        expect(decision.ok).toBe(true);
        if (!decision.ok || decision.alreadyHidden) throw new Error('esperava ocultação nova');
        expect(decision.hiddenReason).toBe(justification.trim());
        expect(decision.snapshot).toEqual({
          meetingId: meeting.id,
          type: meeting.type,
          scheduledAt: iso(meeting.scheduledAt),
          heldAt: iso(meeting.heldAt),
          hadDocument: meeting.hasDocument,
        });
        // Campos originais (inclusive o indicador de documento) permanecem como estavam.
        expect(frozen).toEqual(original);

        // Depois de aplicada a marca de ocultação, a reunião não conta para nenhuma exigência de Etapa.
        const hidden = { ...frozen, hiddenAt: new Date('2026-12-10T12:00:00Z') };
        expect(hasHeldMeeting([hidden], hidden.type)).toBe(false);
        expect(hasScheduledMeeting([hidden], hidden.type)).toBe(false);
        expect(hasDiagnosticDocument([hidden])).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it('repetir a ocultação responde sucesso sem novo evento, qualquer que seja a justificativa', () => {
    fc.assert(
      fc.property(arbMeeting, fc.string({ maxLength: 1500 }), fc.boolean(), (meeting, justification, closing) => {
        const hidden = { ...meeting, hiddenAt: '2026-12-10T12:00:00.000Z' };
        expect(decideHideMeeting(hidden, closing, justification)).toEqual({ ok: true, alreadyHidden: true });
      }),
      { numRuns: 100 },
    );
  });

  it('sem fechamento é recusada (422) mesmo com justificativa válida', () => {
    fc.assert(
      fc.property(arbMeeting, arbValidJustification, (meeting, justification) => {
        const decision = decideHideMeeting(meeting, false, justification);
        expect(decision).toMatchObject({ ok: false, status: 422, code: 'MEETING_HIDE_NOT_ALLOWED' });
      }),
      { numRuns: 100 },
    );
  });

  it('com fechamento, justificativa vazia, só de espaços ou acima de 1.000 caracteres é recusada (400) sem efeito', () => {
    fc.assert(
      fc.property(arbMeeting, fc.oneof(arbBlankJustification, arbTooLongJustification), (meeting, justification) => {
        const original = structuredClone(meeting);
        const decision = decideHideMeeting(meeting, true, justification);
        expect(decision.ok).toBe(false);
        if (!decision.ok) {
          expect(decision.status).toBe(400);
          expect(decision.error).toMatch(/justificativa/i);
          if (justification.trim().length === 0) expect(decision.code).toBe('BLANK_REQUIRED_TEXT');
        }
        expect(meeting).toEqual(original);
      }),
      { numRuns: 100 },
    );
  });
});
