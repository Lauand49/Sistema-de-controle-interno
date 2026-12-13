/** Tarefa 2.14: lib/commercial/meetings.ts (R4.1 a R4.5, R4.9, R4.10, R4.12, R4.13, R4.15 a R4.17). */
import { describe, expect, it } from 'vitest';
import {
  decideHideMeeting,
  hasDiagnosticDocument,
  hasHeldMeeting,
  hasScheduledMeeting,
  instantToLocalMeetingDateTime,
  localMeetingDateTimeToInstant,
  meetingWindow,
  type MeetingFact,
} from '@/lib/commercial/meetings';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import type { MeetingType } from '@/lib/commercial/types';

const when = '2026-12-01T13:00:00.000Z';
const meeting = (o: Partial<MeetingFact> = {}): MeetingFact => ({ type: 'RD', scheduledAt: null, heldAt: null, hasDocument: false, hiddenAt: null, ...o });

describe('hasHeldMeeting / hasScheduledMeeting / hasDiagnosticDocument', () => {
  it('reunião só marcada não atende a saída (exige realizada)', () => {
    expect(hasHeldMeeting([meeting({ scheduledAt: when })], 'RD')).toBe(false);
    expect(hasScheduledMeeting([meeting({ scheduledAt: when })], 'RD')).toBe(true);
  });

  it('uma reunião realizada de tipo RD atende RD e não atende RP, e vice-versa', () => {
    const rd = meeting({ type: 'RD', heldAt: when });
    const rp = meeting({ type: 'RP', heldAt: when });
    expect(hasHeldMeeting([rd], 'RD')).toBe(true);
    expect(hasHeldMeeting([rd], 'RP')).toBe(false);
    expect(hasHeldMeeting([rp], 'RP')).toBe(true);
    expect(hasHeldMeeting([rp], 'RD')).toBe(false);
  });

  it('várias reuniões: basta uma realizada do tipo (as outras podem estar só marcadas)', () => {
    const list = [meeting({ scheduledAt: when }), meeting({ scheduledAt: when, heldAt: when }), meeting({ type: 'RP', scheduledAt: when })];
    expect(hasHeldMeeting(list, 'RD')).toBe(true);
    expect(hasHeldMeeting(list, 'RP')).toBe(false);
    expect(hasScheduledMeeting(list, 'RP')).toBe(true);
  });

  it('sem reuniões nada é atendido', () => {
    expect(hasHeldMeeting([], 'RD')).toBe(false);
    expect(hasScheduledMeeting([], 'RD')).toBe(false);
    expect(hasDiagnosticDocument([])).toBe(false);
  });

  it('reunião oculta é ignorada nas três verificações (R4.15)', () => {
    const hidden = meeting({ scheduledAt: when, heldAt: when, hasDocument: true, hiddenAt: when });
    expect(hasHeldMeeting([hidden], 'RD')).toBe(false);
    expect(hasScheduledMeeting([hidden], 'RD')).toBe(false);
    expect(hasDiagnosticDocument([hidden])).toBe(false);
    expect(hasDiagnosticDocument([hidden, meeting({ hasDocument: true })])).toBe(true);
  });

  it('o documento do diagnóstico só conta em reunião do tipo RD', () => {
    expect(hasDiagnosticDocument([meeting({ type: 'RP', hasDocument: true })])).toBe(false);
    expect(hasDiagnosticDocument([meeting({ type: 'RD', hasDocument: true })])).toBe(true);
    expect(hasDiagnosticDocument([meeting({ type: 'RD', hasDocument: false })])).toBe(false);
  });

  it('aceita datas como texto ISO ou como Date', () => {
    expect(hasHeldMeeting([meeting({ heldAt: new Date(when) })], 'RD')).toBe(true);
  });
});

describe('data e horário locais (America/Sao_Paulo)', () => {
  it('converte para instante UTC (UTC−3, sem horário de verão desde 2019)', () => {
    expect(localMeetingDateTimeToInstant('2026-12-01', '10:00')?.toISOString()).toBe('2026-12-01T13:00:00.000Z');
    expect(localMeetingDateTimeToInstant('2026-07-15', '23:59')?.toISOString()).toBe('2026-07-16T02:59:00.000Z');
    expect(localMeetingDateTimeToInstant('2028-02-29', '00:00')?.toISOString()).toBe('2028-02-29T03:00:00.000Z');
  });

  it('data inexistente e horário inválido são recusados (null)', () => {
    expect(localMeetingDateTimeToInstant('2027-02-29', '10:00')).toBeNull();
    expect(localMeetingDateTimeToInstant('2027-04-31', '10:00')).toBeNull();
    expect(localMeetingDateTimeToInstant('2026-12-01', '24:00')).toBeNull();
    expect(localMeetingDateTimeToInstant('2026-12-01', '9:5')).toBeNull();
    expect(localMeetingDateTimeToInstant('01/12/2026', '10:00')).toBeNull();
    expect(localMeetingDateTimeToInstant('', '')).toBeNull();
  });

  it('round-trip data/hora local → instante → data/hora local', () => {
    const samples: [string, string][] = [
      ['2026-12-01', '10:00'], ['2026-12-31', '23:59'], ['2027-01-01', '00:00'], ['2028-02-29', '12:30'],
      ['2026-06-15', '03:00'], ['2030-03-10', '00:01'], ['2026-12-01', '21:00'], ['2026-12-01', '02:59'],
    ];
    for (const [date, time] of samples) {
      const instant = localMeetingDateTimeToInstant(date, time);
      expect(instant, `${date} ${time}`).not.toBeNull();
      expect(instantToLocalMeetingDateTime(instant!)).toEqual({ date, time });
    }
  });

  it('o dia local muda corretamente na virada do dia UTC (22h local já é o dia seguinte em UTC)', () => {
    const instant = localMeetingDateTimeToInstant('2026-12-01', '22:30')!;
    expect(instant.toISOString()).toBe('2026-12-02T01:30:00.000Z');
    expect(instantToLocalMeetingDateTime(instant)).toEqual({ date: '2026-12-01', time: '22:30' });
  });

  it('horário que não existiu (início do horário de verão de 2018) é recusado em vez de deslocado', () => {
    expect(localMeetingDateTimeToInstant('2018-11-04', '00:30')).toBeNull();
  });

  it('horário repetido (fim do horário de verão de 2019) ainda faz round-trip', () => {
    const instant = localMeetingDateTimeToInstant('2019-02-16', '23:30');
    expect(instant).not.toBeNull();
    expect(instantToLocalMeetingDateTime(instant!)).toEqual({ date: '2019-02-16', time: '23:30' });
  });
});

describe('meetingWindow (janelas de registro; nunca muda a Etapa)', () => {
  const scheduled = { scheduled: true, held: false };
  const held = { scheduled: false, held: true };

  it('agendar a RD com o Card em REUNIAO_MARCADA ou RD é aceito, sem mudar a Etapa', () => {
    expect(meetingWindow('REUNIAO_MARCADA', false, 'RD', scheduled)).toEqual({ ok: true });
    expect(meetingWindow('RD', false, 'RD', scheduled)).toEqual({ ok: true });
  });

  it('agendar a RP com o Card em REUNIAO_MARCADA, RD ou RP é aceito', () => {
    for (const stage of ['REUNIAO_MARCADA', 'RD', 'RP'] as const) expect(meetingWindow(stage, false, 'RP', scheduled)).toEqual({ ok: true });
  });

  it('tipo RD realizado: aceito com o Card em RD e em RP criado direto; recusado com o Card em RP não criado direto', () => {
    expect(meetingWindow('RD', false, 'RD', held)).toEqual({ ok: true });
    expect(meetingWindow('RP', true, 'RD', held)).toEqual({ ok: true });
    const refused = meetingWindow('RP', false, 'RD', held);
    expect(refused.ok).toBe(false);
  });

  it('tipo RP realizado: aceito só na RP; recusado com o Card em RD', () => {
    expect(meetingWindow('RP', false, 'RP', held)).toEqual({ ok: true });
    expect(meetingWindow('RP', true, 'RP', held)).toEqual({ ok: true });
    expect(meetingWindow('RD', false, 'RP', held).ok).toBe(false);
    expect(meetingWindow('REUNIAO_MARCADA', false, 'RP', held).ok).toBe(false);
  });

  it('agendar a RD em RP só é aceito se o Card foi criado direto na RP', () => {
    expect(meetingWindow('RP', true, 'RD', scheduled)).toEqual({ ok: true });
    expect(meetingWindow('RP', false, 'RD', scheduled).ok).toBe(false);
  });

  it('Etapa posterior, final, OUTRA ou NAO_CLASSIFICADA é recusada com a Etapa aceita no texto', () => {
    for (const stage of ['GANHO', 'PERDIDO', 'OUTRA', 'NAO_CLASSIFICADA'] as const) {
      for (const type of ['RD', 'RP'] as const) {
        for (const state of [scheduled, held]) {
          const result = meetingWindow(stage, false, type, state);
          expect(result.ok, `${stage} ${type}`).toBe(false);
          if (!result.ok) {
            expect(result.code).toBe('MEETING_OUT_OF_WINDOW');
            expect(result.error).toContain('"');
            expect(result.error).toMatch(/etapas?:/);
          }
        }
      }
    }
  });

  it('a mensagem cita as Etapas aceitas pelos rótulos da configuração (em português)', () => {
    const rdHeld = meetingWindow('REUNIAO_MARCADA', false, 'RD', held);
    expect(rdHeld.ok).toBe(false);
    if (!rdHeld.ok) expect(rdHeld.error).toBe(`A reunião RD só pode ser marcada como realizada na etapa: "${COMMERCIAL_CONFIG.stageLabels.RD}".`);

    const rdHeldDirect = meetingWindow('GANHO', true, 'RD', held);
    expect(rdHeldDirect.ok).toBe(false);
    if (!rdHeldDirect.ok) expect(rdHeldDirect.error).toBe(`A reunião RD só pode ser marcada como realizada na etapa: "${COMMERCIAL_CONFIG.stageLabels.RD}", "${COMMERCIAL_CONFIG.stageLabels.RP}".`);

    const rpScheduled = meetingWindow('GANHO', false, 'RP', scheduled);
    expect(rpScheduled.ok).toBe(false);
    if (!rpScheduled.ok) {
      expect(rpScheduled.error).toBe(`A reunião RP só pode ser agendada nas etapas: "${COMMERCIAL_CONFIG.stageLabels.REUNIAO_MARCADA}", "${COMMERCIAL_CONFIG.stageLabels.RD}", "${COMMERCIAL_CONFIG.stageLabels.RP}".`);
    }
  });

  it('o resultado nunca carrega mudança de Etapa', () => {
    const accepted = meetingWindow('RD', false, 'RD', held);
    expect(Object.keys(accepted)).toEqual(['ok']);
    const refused = meetingWindow('GANHO', false, 'RD', scheduled);
    expect(Object.keys(refused).sort()).toEqual(['code', 'error', 'ok']);
  });
});

describe('decideHideMeeting (ocultar sem apagar; D-58)', () => {
  const base = { id: 'm1', type: 'RD' as MeetingType, scheduledAt: when, heldAt: when, hasDocument: true, hiddenAt: null };

  it('recusa sem fechamento, com mensagem que orienta excluir', () => {
    const result = decideHideMeeting(base, false, 'Motivo válido');
    expect(result).toMatchObject({ ok: false, status: 422, code: 'MEETING_HIDE_NOT_ALLOWED' });
    if (!result.ok) expect(result.error).toMatch(/fechamento/);
  });

  it.each([
    ['vazia', ''],
    ['só de espaços', '    '],
    ['só de tabulação e quebra de linha', '\t\n\r '],
  ])('recusa justificativa %s (400, BLANK_REQUIRED_TEXT)', (_name, justification) => {
    expect(decideHideMeeting(base, true, justification)).toMatchObject({ ok: false, status: 400, code: 'BLANK_REQUIRED_TEXT' });
  });

  it('recusa justificativa acima de 1.000 caracteres e aceita exatamente 1.000', () => {
    const tooLong = decideHideMeeting(base, true, 'a'.repeat(1001));
    expect(tooLong).toMatchObject({ ok: false, status: 400 });
    expect(decideHideMeeting(base, true, 'a'.repeat(1000)).ok).toBe(true);
  });

  it('aceita com fechamento: devolve a justificativa e o resumo da reunião, sem alterar a reunião', () => {
    const meetingInput = Object.freeze({ ...base });
    const result = decideHideMeeting(meetingInput, true, '  Reunião registrada por engano  ');
    expect(result).toEqual({
      ok: true,
      alreadyHidden: false,
      hiddenReason: 'Reunião registrada por engano',
      snapshot: { meetingId: 'm1', type: 'RD', scheduledAt: when, heldAt: when, hadDocument: true },
    });
    expect(meetingInput).toEqual(base);
  });

  it('converte datas Date do banco em ISO no resumo e preserva nulos', () => {
    const result = decideHideMeeting({ ...base, scheduledAt: new Date(when), heldAt: null, hasDocument: false }, true, 'ok');
    expect(result).toMatchObject({ ok: true, alreadyHidden: false, snapshot: { scheduledAt: when, heldAt: null, hadDocument: false } });
  });

  it('é idempotente: reunião já oculta responde sucesso sem novo evento (mesmo com justificativa nova)', () => {
    expect(decideHideMeeting({ ...base, hiddenAt: when }, true, 'outra justificativa')).toEqual({ ok: true, alreadyHidden: true });
    expect(decideHideMeeting({ ...base, hiddenAt: new Date(when) }, true, '')).toEqual({ ok: true, alreadyHidden: true });
  });

  it('a reunião oculta deixa de contar para as exigências de Etapa', () => {
    const result = decideHideMeeting(base, true, 'Motivo');
    expect(result.ok && !result.alreadyHidden).toBe(true);
    const hidden = { ...base, hiddenAt: when };
    expect(hasHeldMeeting([base], 'RD')).toBe(true);
    expect(hasHeldMeeting([hidden], 'RD')).toBe(false);
    expect(hasDiagnosticDocument([hidden])).toBe(false);
  });
});
