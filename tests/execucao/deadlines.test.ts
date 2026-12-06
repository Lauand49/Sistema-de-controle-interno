import { describe, expect, it } from 'vitest';
import {
  effectiveDayKey,
  isLate,
  pausedDays,
  pausesAffecting,
  type PauseInterval,
} from '@/lib/execucao/deadlines';

const d = (iso: string) => new Date(iso);
const pause = (start: string, end: string | null, stageOrder = 1): PauseInterval => ({
  startedAt: d(start),
  endedAt: end === null ? null : d(end),
  stageOrder,
});

describe('pausedDays', () => {
  it('sem pausas conta zero', () => {
    expect(pausedDays([], d('2026-03-10T12:00:00Z'))).toBe(0);
  });

  it('pausa aberta usa now como fim', () => {
    const now = d('2026-03-10T15:00:00Z');
    expect(pausedDays([pause('2026-03-05T15:00:00Z', null)], now)).toBe(5);
  });

  it('soma pausas não sobrepostas', () => {
    const now = d('2026-06-01T12:00:00Z');
    const ps = [
      pause('2026-03-01T12:00:00Z', '2026-03-04T12:00:00Z'),
      pause('2026-03-10T12:00:00Z', '2026-03-12T12:00:00Z'),
    ];
    expect(pausedDays(ps, now)).toBe(5);
  });

  it('pausas sobrepostas contam a união dos dias', () => {
    const now = d('2026-06-01T12:00:00Z');
    const ps = [
      pause('2026-03-01T12:00:00Z', '2026-03-08T12:00:00Z'),
      pause('2026-03-05T12:00:00Z', '2026-03-10T12:00:00Z'),
      pause('2026-03-02T12:00:00Z', '2026-03-03T12:00:00Z'), // contida
    ];
    expect(pausedDays(ps, now)).toBe(9);
  });

  it('pausas encostadas (fim = início) não duplicam nem perdem dia', () => {
    const now = d('2026-06-01T12:00:00Z');
    const ps = [
      pause('2026-03-01T12:00:00Z', '2026-03-04T12:00:00Z'),
      pause('2026-03-04T12:00:00Z', '2026-03-06T12:00:00Z'),
    ];
    expect(pausedDays(ps, now)).toBe(5);
  });

  it('virada de dia em São Paulo: 02:30 UTC ainda é o dia anterior', () => {
    const now = d('2026-06-01T12:00:00Z');
    // 02:30Z de 04/03 = 23:30 de 03/03 em SP; 12:00Z de 05/03 = 05/03.
    // Dias SP: 03/03 → 05/03 = 2 (em UTC seriam 1).
    expect(pausedDays([pause('2026-03-04T02:30:00Z', '2026-03-05T12:00:00Z')], now)).toBe(2);
  });

  it('pausa dentro do mesmo dia civil conta zero (limitação P-10)', () => {
    const now = d('2026-06-01T12:00:00Z');
    expect(pausedDays([pause('2026-03-04T13:00:00Z', '2026-03-04T20:00:00Z')], now)).toBe(0);
    // 02:30Z e 14:00Z de 04/03: SP = 03/03 23:30 e 04/03 11:00 → dias diferentes.
    expect(pausedDays([pause('2026-03-04T02:30:00Z', '2026-03-04T14:00:00Z')], now)).toBe(1);
    // 00:00Z e 02:30Z de 04/03: ambos 03/03 em SP → zero.
    expect(pausedDays([pause('2026-03-04T00:00:00Z', '2026-03-04T02:30:00Z')], now)).toBe(0);
  });
});

describe('pausesAffecting', () => {
  const ps = [pause('2026-03-01T12:00:00Z', null, 1), pause('2026-03-02T12:00:00Z', null, 3)];

  it('o prazo geral é afetado por todas', () => {
    expect(pausesAffecting({ kind: 'GENERAL' }, ps)).toHaveLength(2);
  });

  it('etapa não concluída é afetada só por pendências de ordem menor ou igual', () => {
    expect(pausesAffecting({ kind: 'STAGE', order: 1, completed: false }, ps)).toEqual([ps[0]]);
    expect(pausesAffecting({ kind: 'STAGE', order: 2, completed: false }, ps)).toEqual([ps[0]]);
    expect(pausesAffecting({ kind: 'STAGE', order: 3, completed: false }, ps)).toEqual(ps);
  });

  it('pendência em etapa futura não afeta etapa anterior', () => {
    const future = [pause('2026-03-01T12:00:00Z', null, 4)];
    expect(pausesAffecting({ kind: 'STAGE', order: 2, completed: false }, future)).toEqual([]);
  });

  it('etapa concluída não é afetada por nenhuma', () => {
    expect(pausesAffecting({ kind: 'STAGE', order: 5, completed: true }, ps)).toEqual([]);
  });
});

describe('effectiveDayKey', () => {
  const now = d('2026-06-01T12:00:00Z');

  it('sem pausas devolve o prazo vigente', () => {
    expect(effectiveDayKey(d('2026-04-10T00:00:00Z'), [], now)).toBe('2026-04-10');
  });

  it('soma os dias pausados e cruza fim de mês', () => {
    const ps = [pause('2026-03-01T12:00:00Z', '2026-03-06T12:00:00Z')];
    expect(effectiveDayKey(d('2026-04-28T00:00:00Z'), ps, now)).toBe('2026-05-03');
  });

  it('não altera o prazo gravado', () => {
    const due = d('2026-04-10T00:00:00Z');
    effectiveDayKey(due, [pause('2026-03-01T12:00:00Z', null)], now);
    expect(due.toISOString()).toBe('2026-04-10T00:00:00.000Z');
  });

  it('pausa aberta estende o prazo conforme now avança', () => {
    const open = [pause('2026-03-01T12:00:00Z', null)];
    expect(effectiveDayKey(d('2026-04-10T00:00:00Z'), open, d('2026-03-04T12:00:00Z'))).toBe('2026-04-13');
    expect(effectiveDayKey(d('2026-04-10T00:00:00Z'), open, d('2026-03-06T12:00:00Z'))).toBe('2026-04-15');
  });
});

describe('isLate', () => {
  it('é falso com pausa aberta, mesmo vencido', () => {
    expect(isLate('2026-01-01', true, '2026-03-10')).toBe(false);
  });

  it('é verdadeiro quando o prazo efetivo é anterior a hoje', () => {
    expect(isLate('2026-03-09', false, '2026-03-10')).toBe(true);
  });

  it('é falso quando vence hoje ou depois', () => {
    expect(isLate('2026-03-10', false, '2026-03-10')).toBe(false);
    expect(isLate('2026-03-11', false, '2026-03-10')).toBe(false);
  });
});
