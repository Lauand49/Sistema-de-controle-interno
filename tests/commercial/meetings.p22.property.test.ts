// Feature: fluxo-comercial-funil-dashboard, Property 22: Agendar ou registrar reunião nunca muda a Etapa e respeita a janela
/**
 * Property 22: para qualquer tipo de reunião, qualquer Tipo_de_Etapa do Card, qualquer `createdDirectlyInRp` e
 * qualquer par (agendada, realizada), `meetingWindow` aceita o registro se e somente se a combinação está na
 * tabela de janelas do design; o resultado nunca contém mudança de Etapa.
 * **Validates: Requirements 4.4, 4.10, 4.12, 4.13**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { meetingWindow } from '@/lib/commercial/meetings';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { STAGE_TYPES, type StageType } from '@/lib/stage-type';
import type { MeetingType } from '@/lib/commercial/types';

/** Tabela do design (§ meetingWindow), escrita como regra e não como a tabela do código. */
function allowedStages(type: MeetingType, directInRp: boolean, mode: 'scheduled' | 'held'): StageType[] {
  if (mode === 'scheduled') {
    if (type === 'RP') return ['REUNIAO_MARCADA', 'RD', 'RP'];
    return directInRp ? ['REUNIAO_MARCADA', 'RD', 'RP'] : ['REUNIAO_MARCADA', 'RD'];
  }
  if (type === 'RP') return ['RP'];
  return directInRp ? ['RD', 'RP'] : ['RD'];
}

const arbInput = fc.record({
  type: fc.constantFrom<MeetingType>('RD', 'RP'),
  stage: fc.constantFrom<StageType>(...STAGE_TYPES),
  directInRp: fc.boolean(),
  scheduled: fc.boolean(),
  held: fc.boolean(),
});

describe('Property 22: Agendar ou registrar reunião nunca muda a Etapa e respeita a janela', () => {
  it('aceita se e somente se a combinação está na tabela de janelas', () => {
    fc.assert(
      fc.property(arbInput, ({ type, stage, directInRp, scheduled, held }) => {
        const expected =
          (!held || allowedStages(type, directInRp, 'held').includes(stage)) &&
          (!scheduled || allowedStages(type, directInRp, 'scheduled').includes(stage));
        const result = meetingWindow(stage, directInRp, type, { scheduled, held });
        expect(result.ok).toBe(expected);
      }),
      { numRuns: 100 },
    );
  });

  it('o resultado não carrega Etapa nova; a recusa traz código estável e a Etapa aceita no texto, em português', () => {
    fc.assert(
      fc.property(arbInput, ({ type, stage, directInRp, scheduled, held }) => {
        const result = meetingWindow(stage, directInRp, type, { scheduled, held });
        if (result.ok) {
          expect(result).toEqual({ ok: true });
          return;
        }
        expect(Object.keys(result).sort()).toEqual(['code', 'error', 'ok']);
        expect(result.code).toBe('MEETING_OUT_OF_WINDOW');
        // A janela citada é a da realização quando a realização falhou; senão, a do agendamento.
        const heldFailed = held && !allowedStages(type, directInRp, 'held').includes(stage);
        const accepted = allowedStages(type, directInRp, heldFailed ? 'held' : 'scheduled');
        for (const acceptedStage of accepted) expect(result.error).toContain(`"${COMMERCIAL_CONFIG.stageLabels[acceptedStage]}"`);
        expect(result.error).toContain(`A reunião ${type}`);
        expect(result.error).toMatch(/\.$/);
      }),
      { numRuns: 100 },
    );
  });

  it('sem agendar nem realizar não há o que recusar; nenhum caso aceita fora da janela', () => {
    fc.assert(
      fc.property(arbInput, ({ type, stage, directInRp }) => {
        expect(meetingWindow(stage, directInRp, type, { scheduled: false, held: false })).toEqual({ ok: true });
      }),
      { numRuns: 100 },
    );
  });

  it('realização aceita implica agendamento aceito (a janela de realizar está contida na de agendar)', () => {
    fc.assert(
      fc.property(arbInput, ({ type, stage, directInRp }) => {
        const held = meetingWindow(stage, directInRp, type, { scheduled: false, held: true }).ok;
        const scheduled = meetingWindow(stage, directInRp, type, { scheduled: true, held: false }).ok;
        if (held) expect(scheduled).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
