/** L-6: em etapa classificada a reunião (CardMeeting.scheduledAt) é a fonte; meeting_date/meeting_time não são exigidos. */
import { describe, expect, it } from 'vitest';
import { computeTransition, type FlowPhase } from '@/lib/funnel-gate';
import type { StageType } from '@/lib/stage-type';
import { isUnclassifiedTargetBlocked } from '@/lib/stage-type';

const field = (id: string, name: string, required = true) => ({ id, name, label: name, type: 'TEXT', required, options: null });
const phase = (id: string, order: number, stageType: StageType, fields: ReturnType<typeof field>[] = []): FlowPhase => ({
  id, name: id, order, stageType, isFinal: false, fields: fields as FlowPhase['fields'],
});
const meetingFields = () => [field('f-date', 'meeting_date'), field('f-time', 'meeting_time'), field('f-obj', 'meeting_objective')];
const rdScheduled = [{ type: 'RD' as const, scheduledAt: '2026-12-01T13:00:00.000Z', heldAt: null, hasDocument: false }];
const facts = (meetings: typeof rdScheduled | []) => ({ fieldValues: {}, hasProposalPdf: false, confirmedPlan: false, originalProposalValue: null, finalNegotiatedValue: null, createdDirectlyInRp: false, meetings: [...meetings] });

function run(types: [StageType, StageType], meetings: typeof rdScheduled | [], values: Record<string, string> = {}) {
  const reuniao = phase('reu', 0, types[0], meetingFields());
  const rd = phase('rd', 1, types[1]);
  return computeTransition({ phases: [reuniao, rd], source: reuniao, target: rd, values, hasAttachment: false, facts: facts(meetings) });
}

describe('gate: campos antigos de data/hora da reunião (L-6)', () => {
  it('etapa classificada: não exige nem lista meeting_date/meeting_time; a reunião agendada basta', () => {
    const r = run(['REUNIAO_MARCADA', 'RD'], rdScheduled, { 'f-obj': 'Apresentar' });
    const names = [...r.fields, ...r.missingFields].map((f) => f.name);
    expect(names).not.toContain('meeting_date');
    expect(names).not.toContain('meeting_time');
    expect(r.ready).toBe(true);
  });

  it('etapa classificada sem reunião agendada: bloqueia pela reunião, não pelos campos antigos', () => {
    const r = run(['REUNIAO_MARCADA', 'RD'], [], { 'f-obj': 'Apresentar' });
    expect(r.ready).toBe(false);
    expect(r.missingFields.map((f) => f.name)).toEqual(['rd-scheduled']);
  });

  it('os outros obrigatórios da etapa classificada continuam exigidos', () => {
    const r = run(['REUNIAO_MARCADA', 'RD'], rdScheduled);
    expect(r.missingFields.map((f) => f.name)).toEqual(['meeting_objective']);
  });

  it('funil legado (NAO_CLASSIFICADA): mantém meeting_date/meeting_time obrigatórios', () => {
    const r = run(['NAO_CLASSIFICADA', 'NAO_CLASSIFICADA'], rdScheduled);
    expect(r.missingFields.map((f) => f.name)).toEqual(['meeting_date', 'meeting_time', 'meeting_objective']);
  });
});

describe('isUnclassifiedTargetBlocked', () => {
  it('só bloqueia de etapa classificada para NAO_CLASSIFICADA (ou sem tipo)', () => {
    expect(isUnclassifiedTargetBlocked({ stageType: 'RD' }, { stageType: 'NAO_CLASSIFICADA' }, 'NEGOCIOS')).toBe(true);
    expect(isUnclassifiedTargetBlocked({ stageType: 'OUTRA' }, { stageType: null }, 'NEGOCIOS')).toBe(true);
    expect(isUnclassifiedTargetBlocked({ stageType: 'RD' }, { stageType: 'OUTRA' }, 'NEGOCIOS')).toBe(false);
    expect(isUnclassifiedTargetBlocked({ stageType: 'NAO_CLASSIFICADA' }, { stageType: 'NAO_CLASSIFICADA' }, 'NEGOCIOS')).toBe(false);
    expect(isUnclassifiedTargetBlocked({ stageType: 'NAO_CLASSIFICADA' }, { stageType: 'RD' }, 'NEGOCIOS')).toBe(false);
  });

  it('fora do fluxo comercial nunca bloqueia, inclusive OUTRA → NAO_CLASSIFICADA (D-66)', () => {
    expect(isUnclassifiedTargetBlocked({ stageType: 'OUTRA' }, { stageType: 'NAO_CLASSIFICADA' }, 'GENTE')).toBe(false);
    expect(isUnclassifiedTargetBlocked({ stageType: 'RD' }, { stageType: 'NAO_CLASSIFICADA' }, 'MIDIAS')).toBe(false);
    expect(isUnclassifiedTargetBlocked({ stageType: 'OUTRA' }, { stageType: 'NAO_CLASSIFICADA' }, null)).toBe(false);
  });
});
