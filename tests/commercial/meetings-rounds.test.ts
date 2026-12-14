/**
 * Rodadas de negociação das reuniões (D-71, tarefa 7.24): funções puras de `lib/commercial/meetings.ts`.
 * Reuniões de fechamentos anteriores ficam preservadas; depois de reabrir, a negociação atual pode criar,
 * alterar e excluir; Card fechado (ganho vigente ou cancelado) bloqueia tudo; na dúvida, bloqueia.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  canEditMeeting, hasMeetingClosing, isCardClosedForMeetings, meetingCardLock, meetingCardState, meetingRound,
  type MeetingCardState, type MeetingRoundEvent,
} from '@/lib/commercial/meetings';

const at = (iso: string) => new Date(`2027-03-${iso}:00Z`);
const T1 = at('01T10:00'); // 1º fechamento
const T2 = at('02T10:00'); // reabertura
const T3 = at('03T10:00'); // reunião da nova negociação
const T4 = at('04T10:00'); // 2º fechamento
const T5 = at('05T10:00'); // 2ª reabertura
const T6 = at('06T10:00'); // reunião depois da 2ª reabertura

const closed = (occurredAt: Date): MeetingRoundEvent => ({ type: 'CLOSED_WON', occurredAt });
const reopened = (occurredAt: Date): MeetingRoundEvent => ({ type: 'REOPENED', occurredAt });
const cancelled = (occurredAt: Date): MeetingRoundEvent => ({ type: 'CANCELLED', occurredAt });
const state = (stageType: string, events: MeetingRoundEvent[], cancelledAt: Date | null = null): MeetingCardState => ({ stageType, cancelledAt, events });
const BEFORE_FIRST_CLOSING = at('01T09:00');

describe('meetingRound: rodada da reunião', () => {
  it('Card que nunca fechou: toda reunião é da rodada atual', () => {
    expect(meetingRound(T1, [])).toBe('CURRENT');
    expect(meetingRound(T1, [{ type: 'RP_CONCLUDED', occurredAt: T2 }, { type: 'MEETING_HIDDEN', occurredAt: T2 }])).toBe('CURRENT');
  });

  it('reunião anterior ao fechamento é da rodada encerrada, inclusive depois de reabrir', () => {
    expect(meetingRound(BEFORE_FIRST_CLOSING, [closed(T1)])).toBe('ENDED');
    expect(meetingRound(BEFORE_FIRST_CLOSING, [closed(T1), reopened(T2)])).toBe('ENDED');
  });

  it('reunião criada depois da reabertura é da rodada atual', () => {
    expect(meetingRound(T3, [closed(T1), reopened(T2)])).toBe('CURRENT');
  });

  it('Card reaberto sem novas reuniões: as antigas continuam encerradas', () => {
    const events = [closed(T1), reopened(T2)];
    const antigas = [BEFORE_FIRST_CLOSING, new Date(T1.getTime() - 1), T1, new Date(T2.getTime() - 1), T2];
    expect(antigas.map((createdAt) => meetingRound(createdAt, events))).toEqual(['ENDED', 'ENDED', 'ENDED', 'ENDED', 'ENDED']);
  });

  it('refechado e reaberto de novo: a reunião da 2ª negociação passa a encerrada e a nova é atual', () => {
    const events = [closed(T1), reopened(T2), closed(T4), reopened(T5)];
    expect(meetingRound(BEFORE_FIRST_CLOSING, events)).toBe('ENDED');
    expect(meetingRound(T3, events)).toBe('ENDED');
    expect(meetingRound(T6, events)).toBe('CURRENT');
  });

  it('cancelado e reaberto: a reabertura é a fronteira', () => {
    const events = [closed(T1), cancelled(T2), reopened(T3)];
    expect(meetingRound(BEFORE_FIRST_CLOSING, events)).toBe('ENDED');
    expect(meetingRound(T4, events)).toBe('CURRENT');
  });

  it('empate de horário com a fronteira conta como encerrada (na dúvida, preserva)', () => {
    expect(meetingRound(T1, [closed(T1)])).toBe('ENDED');
    expect(meetingRound(T2, [closed(T1), reopened(T2)])).toBe('ENDED');
  });

  it('reunião gravada durante o próprio fechamento (depois do `occurredAt` do fechamento, antes da reabertura) continua encerrada', () => {
    const duranteFechamento = new Date(T1.getTime() + 200);
    expect(meetingRound(duranteFechamento, [closed(T1), reopened(T2)])).toBe('ENDED');
  });

  it('relógio atrasado na reunião criada logo depois de reabrir: fica encerrada (lado seguro)', () => {
    const atrasada = new Date(T2.getTime() - 1);
    expect(meetingRound(atrasada, [closed(T1), reopened(T2)])).toBe('ENDED');
  });

  it('reabertura sem fechamento registrado (dado incoerente) ainda separa as rodadas', () => {
    expect(meetingRound(BEFORE_FIRST_CLOSING, [reopened(T2)])).toBe('ENDED');
    expect(meetingRound(T3, [reopened(T2)])).toBe('CURRENT');
  });

  it('aceita datas em texto ISO e trata data inválida como encerrada', () => {
    expect(meetingRound(T3.toISOString(), [{ type: 'REOPENED', occurredAt: T2.toISOString() }])).toBe('CURRENT');
    expect(meetingRound('lixo', [closed(T1)])).toBe('ENDED');
    expect(meetingRound(T3, [{ type: 'CLOSED_WON', occurredAt: 'lixo' }])).toBe('ENDED');
  });

  it('a ordem dos eventos na lista não importa', () => {
    expect(meetingRound(T3, [reopened(T2), closed(T1)])).toBe('CURRENT');
    expect(meetingRound(T6, [reopened(T5), closed(T4), reopened(T2), closed(T1)])).toBe('CURRENT');
  });
});

describe('isCardClosedForMeetings: Card fechado', () => {
  it('ganho vigente (Etapa GANHO com CLOSED_WON) está fechado', () => {
    expect(isCardClosedForMeetings(state('GANHO', [closed(T1)]))).toBe(true);
  });

  it('cancelado está fechado, com ou sem reabertura anterior', () => {
    expect(isCardClosedForMeetings(state('GANHO', [closed(T1), cancelled(T2)], T2))).toBe(true);
    expect(isCardClosedForMeetings(state('GANHO', [closed(T1), reopened(T2), closed(T4), cancelled(T5)], T5))).toBe(true);
  });

  it('Card legado em GANHO, sem CLOSED_WON, está fechado (não dá para provar a rodada)', () => {
    expect(isCardClosedForMeetings(state('GANHO', []))).toBe(true);
  });

  it('reaberto (REOPENED posterior ao fechamento, Etapa aberta) não está fechado', () => {
    expect(isCardClosedForMeetings(state('RD', [closed(T1), reopened(T2)]))).toBe(false);
    expect(isCardClosedForMeetings(state('REUNIAO_MARCADA', [closed(T1), cancelled(T2), reopened(T3)]))).toBe(false);
  });

  it('refechado depois de reabrir está fechado; reaberto de novo, não', () => {
    expect(isCardClosedForMeetings(state('GANHO', [closed(T1), reopened(T2), closed(T4)]))).toBe(true);
    expect(isCardClosedForMeetings(state('RD', [closed(T1), reopened(T2), closed(T4), reopened(T5)]))).toBe(false);
  });

  it('dúvida bloqueia: empate fechamento/reabertura, fechamento sem reabertura em Etapa aberta, data inválida', () => {
    expect(isCardClosedForMeetings(state('RD', [closed(T1), reopened(T1)]))).toBe(true);
    expect(isCardClosedForMeetings(state('RD', [closed(T1)]))).toBe(true);
    expect(isCardClosedForMeetings(state('RD', [cancelled(T1)]))).toBe(true);
    expect(isCardClosedForMeetings(state('RD', [closed(T1), { type: 'REOPENED', occurredAt: 'lixo' }]))).toBe(true);
  });

  it('Card que nunca fechou, ou perdido, não está fechado', () => {
    expect(isCardClosedForMeetings(state('RD', []))).toBe(false);
    expect(isCardClosedForMeetings(state('PERDIDO', [{ type: 'LOST', occurredAt: T1 }]))).toBe(false);
  });

  it('hasMeetingClosing só olha o fechamento, mesmo depois de reabrir', () => {
    expect(hasMeetingClosing([])).toBe(false);
    expect(hasMeetingClosing([closed(T1), reopened(T2)])).toBe(true);
    expect(hasMeetingClosing([cancelled(T1)])).toBe(false);
  });

  it('meetingCardState lê a linha do Card', () => {
    const card = { cancelledAt: null, phase: { stageType: 'RD' }, commercialEvents: [closed(T1), reopened(T2)] };
    expect(meetingCardState(card)).toEqual({ stageType: 'RD', cancelledAt: null, events: card.commercialEvents });
  });
});

describe('canEditMeeting e meetingCardLock', () => {
  const reaberto = state('RD', [closed(T1), reopened(T2)]);

  it('reunião da rodada encerrada: PATCH → MEETING_CLOSED_ROUND, DELETE → MEETING_USE_HIDE, ambos 409 orientando ocultar', () => {
    const patch = canEditMeeting('UPDATE', reaberto, BEFORE_FIRST_CLOSING);
    const del = canEditMeeting('DELETE', reaberto, BEFORE_FIRST_CLOSING);
    expect(patch).toMatchObject({ ok: false, status: 409, reason: 'ROUND_ENDED', code: 'MEETING_CLOSED_ROUND' });
    expect(del).toMatchObject({ ok: false, status: 409, reason: 'ROUND_ENDED', code: 'MEETING_USE_HIDE' });
    for (const decision of [patch, del]) expect(decision.ok ? '' : decision.error).toMatch(/ocult.*justificativa/i);
  });

  it('reunião criada depois de reabrir pode ser alterada e excluída', () => {
    expect(canEditMeeting('UPDATE', reaberto, T3)).toEqual({ ok: true });
    expect(canEditMeeting('DELETE', reaberto, T3)).toEqual({ ok: true });
  });

  it('Card fechado bloqueia tudo, inclusive reunião "atual", com as mensagens de antes', () => {
    const fechado = state('GANHO', [closed(T1)]);
    expect(canEditMeeting('UPDATE', fechado, T3)).toMatchObject({ ok: false, reason: 'CARD_CLOSED', error: 'Reuniões não podem ser alteradas depois do Fechamento; registre uma correção no histórico.' });
    expect(canEditMeeting('UPDATE', fechado, T3)).not.toHaveProperty('code');
    expect(canEditMeeting('DELETE', fechado, T3)).toMatchObject({ ok: false, reason: 'CARD_CLOSED', code: 'MEETING_USE_HIDE' });
  });

  it('Card cancelado bloqueia tudo', () => {
    const cancelado = state('GANHO', [closed(T1), cancelled(T2)], T2);
    expect(canEditMeeting('UPDATE', cancelado, BEFORE_FIRST_CLOSING).ok).toBe(false);
    expect(canEditMeeting('DELETE', cancelado, T3).ok).toBe(false);
    expect(meetingCardLock('CREATE', cancelado)).toMatchObject({ ok: false, code: 'MEETING_CARD_CLOSED' });
  });

  it('Card legado em GANHO bloqueia', () => {
    expect(canEditMeeting('UPDATE', state('GANHO', []), T1).ok).toBe(false);
  });

  it('Card que nunca fechou: tudo permitido dentro das regras de Etapa', () => {
    const aberto = state('RD', []);
    expect(canEditMeeting('UPDATE', aberto, T1)).toEqual({ ok: true });
    expect(canEditMeeting('DELETE', aberto, T1)).toEqual({ ok: true });
    expect(meetingCardLock('CREATE', aberto)).toEqual({ ok: true });
  });

  it('meetingCardLock não depende da reunião: Card reaberto passa; Card fechado recusa', () => {
    expect(meetingCardLock('UPDATE', reaberto)).toEqual({ ok: true });
    expect(meetingCardLock('DELETE', reaberto)).toEqual({ ok: true });
    expect(meetingCardLock('UPDATE', state('GANHO', [closed(T1)])).ok).toBe(false);
  });
});

describe('propriedades (D-71)', () => {
  const instant = fc.integer({ min: 0, max: 1_000_000 }).map((n) => new Date(1_800_000_000_000 + n * 1000));
  const eventArb = fc.record({ type: fc.constantFrom('CLOSED_WON', 'CANCELLED', 'REOPENED', 'RP_CONCLUDED', 'LOST'), occurredAt: instant });
  const stageArb = fc.constantFrom('REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO', 'OUTRA', 'NAO_CLASSIFICADA');

  it('**Validates: Requirements 4.11, D-58, D-71** Card fechado nunca permite alterar nem excluir, em qualquer rodada', () => {
    fc.assert(fc.property(stageArb, fc.array(eventArb, { maxLength: 8 }), instant, (stageType, events, createdAt) => {
      const s: MeetingCardState = { stageType, cancelledAt: null, events };
      if (!isCardClosedForMeetings(s)) return;
      expect(canEditMeeting('UPDATE', s, createdAt).ok).toBe(false);
      expect(canEditMeeting('DELETE', s, createdAt).ok).toBe(false);
    }));
  });

  it('**Validates: Requirements 4.11, D-71** reunião criada até a última fronteira nunca é editável; depois dela, só se o Card está aberto', () => {
    fc.assert(fc.property(stageArb, fc.array(eventArb, { maxLength: 8 }), instant, (stageType, events, createdAt) => {
      const s: MeetingCardState = { stageType, cancelledAt: null, events };
      const fronteiras = events.filter((e) => ['CLOSED_WON', 'CANCELLED', 'REOPENED'].includes(e.type)).map((e) => (e.occurredAt as Date).getTime());
      const ultima = fronteiras.length ? Math.max(...fronteiras) : null;
      const editavel = canEditMeeting('UPDATE', s, createdAt).ok;
      if (ultima !== null && createdAt.getTime() <= ultima) expect(editavel).toBe(false);
      if (editavel) expect(isCardClosedForMeetings(s)).toBe(false);
    }));
  });

  it('a rodada não depende da ordem dos eventos', () => {
    fc.assert(fc.property(fc.array(eventArb, { maxLength: 8 }), instant, (events, createdAt) => {
      expect(meetingRound(createdAt, [...events].reverse())).toBe(meetingRound(createdAt, events));
    }));
  });
});
