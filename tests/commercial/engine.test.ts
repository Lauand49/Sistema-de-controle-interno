import { describe, expect, it } from 'vitest';
import {
  buildValueHistory, canDeleteProposalVersion, currentProposalVersion, decideCommercialMove, decideCommercialReversal,
  decideValueAdjustment, nextAttachmentVersion, type CommercialSnapshot,
} from '@/lib/commercial/engine';
import { isGainCurrent } from '@/lib/commercial/gain';
import { calculateCommercialMetrics } from '@/lib/dashboards/commercial-metrics';
import { closedSim, newSim, step, type Action, type Sim } from './support/arb-commercial';

const actor = { id: 'user-1', name: 'João' };
const now = new Date('2026-12-06T12:00:00Z');
function snapshot(overrides: Partial<CommercialSnapshot> = {}): CommercialSnapshot {
  return {
    cardId: 'card-1', phaseId: 'rp', phaseOrder: 2, stageType: 'RP', createdDirectlyInRp: false,
    originalProposalValue: null, finalNegotiatedValue: null, cancelledAt: null, planConfirmed: false,
    projectStatus: null, events: [], ...overrides,
  };
}

describe('commercial decision engine', () => {
  it('is idempotent when the requested phase is already current', () => {
    const result = decideCommercialMove({ snapshot: snapshot(), target: { id: 'rp', order: 2, stageType: 'RP', isFinal: false }, actor, now });
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ changed: false, events: [] }) });
  });

  it('freezes the original proposal value on the first RP conclusion only', () => {
    const result = decideCommercialMove({ snapshot: snapshot(), target: { id: 'next', order: 3, stageType: 'OUTRA', isFinal: false }, actor, now, originalProposalValue: '1500.00' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.nextOriginalProposalValue).toBe('1500.00');
      expect(result.value.events.map((item) => item.type)).toEqual(['RP_CONCLUDED']);
    }
    const repeated = decideCommercialMove({
      snapshot: snapshot({ originalProposalValue: '1500.00', events: [{ type: 'RP_CONCLUDED', occurredAt: now }] }),
      target: { id: 'next', order: 3, stageType: 'OUTRA', isFinal: false }, actor, now,
      originalProposalValue: '1700.00',
    });
    expect(repeated.ok && repeated.value.nextOriginalProposalValue).toBe('1500.00');
  });

  it('requires a confirmed plan and positive final value to close', () => {
    const blocked = decideCommercialMove({ snapshot: snapshot(), target: { id: 'won', order: 4, stageType: 'GANHO', isFinal: true }, actor, now, originalProposalValue: '100.00', finalNegotiatedValue: '100.00' });
    expect(blocked).toMatchObject({ ok: false, code: 'PLAN_NOT_CONFIRMED' });
    const ready = decideCommercialMove({ snapshot: snapshot({ planConfirmed: true, originalProposalValue: '100.00' }), target: { id: 'won', order: 4, stageType: 'GANHO', isFinal: true }, actor, now, originalProposalValue: '100.00', finalNegotiatedValue: '90.00', justification: 'Desconto negociado com o cliente' });
    expect(ready.ok && ready.value.events.map((item) => item.type)).toEqual(['RP_CONCLUDED', 'CLOSED_WON']);
  });

  it('does not allow legacy Ganho cards to be reversed', () => {
    const result = decideCommercialReversal({ snapshot: snapshot({ stageType: 'GANHO' }), action: 'REOPEN', targetPhase: { id: 'rp', order: 2, stageType: 'RP' }, justification: 'Revisão', actor, now });
    expect(result).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
  });

  it('reversal cancels only an unallocated project and returns the plan to draft', () => {
    const result = decideCommercialReversal({
      snapshot: snapshot({ phaseId: 'won', phaseOrder: 3, stageType: 'GANHO', planConfirmed: true, projectStatus: 'AGUARDANDO_ALOCACAO', events: [{ type: 'CLOSED_WON', occurredAt: now }] }),
      action: 'REOPEN', targetPhase: { id: 'rp', order: 2, stageType: 'RP' }, justification: 'Ajustar escopo', actor, now,
    });
    expect(result).toMatchObject({ ok: true, value: { changed: true, nextPhaseId: 'rp', cancelProject: true, resetPlanToDraft: true, clearCancelledAt: true } });
  });

  it('records value changes with before, after and justification', () => {
    const result = decideValueAdjustment({ snapshot: snapshot({ phaseId: 'won', stageType: 'GANHO', finalNegotiatedValue: '100.00', events: [{ type: 'CLOSED_WON', occurredAt: now }] }), value: '90.00', justification: 'Desconto autorizado', actor, now });
    expect(result.ok && result.value.event).toMatchObject({ type: 'VALUE_ADJUSTED', valueBefore: '100.00', valueAfter: '90.00', justification: 'Desconto autorizado' });
  });
  describe('value adjustment guards', () => {
    const won = (o: Partial<CommercialSnapshot> = {}) => snapshot({ phaseId: 'won', stageType: 'GANHO', finalNegotiatedValue: '100.00', events: [{ type: 'CLOSED_WON', occurredAt: now }], ...o });
    const adjust = (s: CommercialSnapshot, justification = 'Motivo') => decideValueAdjustment({ snapshot: s, value: '90.00', justification, actor, now });
    it('rejects adjustment outside Ganho', () => {
      expect(adjust(snapshot({ finalNegotiatedValue: '100.00', events: [{ type: 'CLOSED_WON', occurredAt: now }] }))).toMatchObject({ ok: false, code: 'CARD_NOT_WON' });
    });
    it('rejects adjustment when the Project is already completed', () => {
      expect(adjust(won({ projectStatus: 'CONCLUIDO' }))).toMatchObject({ ok: false, code: 'PROJECT_ALREADY_COMPLETED' });
    });
    it('requires a non-blank justification', () => {
      expect(adjust(won(), '   ')).toMatchObject({ ok: false, code: 'JUSTIFICATION_REQUIRED' });
    });
    it('rejects legacy Ganho cards without a CLOSED_WON event', () => {
      expect(adjust(won({ events: [{ type: 'RP_CONCLUDED', occurredAt: now }] }))).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
    });
  });
});


// ---------------------------------------------------------------------------------------------------------------------
// Tarefa 3.14: regras do motor por cenário (Req. 3.6, 6.7, 6.9, 6.10, 6.12, 7.9, 9.12, 10.1, 10.2, 10.5 a 10.7, 10.9, 11.2,
// 11.5, 11.12, 12.3, 12.6, 12.9, 12.10, 12.16). O simulador está em `tests/commercial/support/arb-commercial.ts`.
// ---------------------------------------------------------------------------------------------------------------------
const move = (to: string, over: Partial<Extract<Action, { kind: 'move' }>> = {}): Action => ({ kind: 'move', to, original: '1000.00', final: '1000.00', justification: '', lossReason: '', ...over });
const types = (events: { type: string }[]) => events.map((item) => item.type);
const rpDone = [{ type: 'RP_CONCLUDED' as const, occurredAt: new Date('2027-01-01T00:00:00Z') }];

describe('Conclusão da RP e valor original (R7.9, R10.1)', () => {
  it('a primeira saída da RP sem valor original válido é recusada e nada muda', () => {
    for (const original of ['', '0.00', '12', 'abc']) {
      const refused = step(newSim('rp', { planConfirmed: true }), move('ganho', { original }));
      expect(refused).toMatchObject({ ok: false, code: 'ORIGINAL_VALUE_REQUIRED', events: [] });
      expect(refused.sim.snapshot.originalProposalValue).toBeNull();
      expect(refused.sim.snapshot.phaseId).toBe('rp');
    }
  });

  it('a saída da RP para PERDIDO não pede nem congela o valor e não grava RP_CONCLUDED; só o LOST', () => {
    const r = step(newSim('rp'), move('perdido', { original: '', lossReason: 'Sem orçamento' }));
    expect(r.ok).toBe(true);
    expect(types(r.events)).toEqual(['LOST']);
    expect(r.sim.snapshot.originalProposalValue).toBeNull();
  });

  it('o valor informado congela na primeira conclusão, com RP_CONCLUDED de autor e data do servidor', () => {
    const r = step(newSim('rp'), move('ganho', { original: '1500.00', final: '1500.00' }));
    expect(r).toMatchObject({ ok: false, code: 'PLAN_NOT_CONFIRMED' }); // sem plano, nada é congelado
    expect(r.sim.snapshot.originalProposalValue).toBeNull();
    const ok = step(newSim('rp', { planConfirmed: true }), move('ganho', { original: '1500.00', final: '1500.00' }));
    expect(types(ok.events)).toEqual(['RP_CONCLUDED', 'CLOSED_WON']);
    expect(ok.events[0]).toMatchObject({ type: 'RP_CONCLUDED', valueAfter: '1500.00', actorId: 'user-1', actorNameSnapshot: 'Ana' });
    expect(ok.sim.snapshot.originalProposalValue).toBe('1500.00');
  });

  it('a segunda conclusão da RP (volta e nova saída) não pede nem altera o valor congelado', () => {
    const frozen = (stage: string, over: Partial<CommercialSnapshot> = {}): Sim => newSim(stage, { originalProposalValue: '1500.00', events: rpDone, ...over });
    const forward = step(frozen('rp', { planConfirmed: true }), move('ganho', { original: '', final: '1500.00' }));
    expect(forward.ok).toBe(true);
    expect(types(forward.events)).toEqual(['CLOSED_WON']);
    expect(forward.sim.snapshot.originalProposalValue).toBe('1500.00');
    const withOtherInput = step(frozen('rp', { planConfirmed: true }), move('ganho', { original: '9999.00', final: '1500.00' }));
    expect(withOtherInput.sim.snapshot.originalProposalValue).toBe('1500.00');
    expect(step(frozen('rp'), move('rd')).sim.snapshot.originalProposalValue).toBe('1500.00');
  });

  it('um valor já gravado sem o evento correspondente nunca é substituído por valor novo', () => {
    const result = decideCommercialMove({
      snapshot: snapshot({ originalProposalValue: '800.00' }),
      target: { id: 'next', order: 3, stageType: 'OUTRA', isFinal: false }, actor, now, originalProposalValue: '9999.00',
    });
    expect(result.ok && result.value.nextOriginalProposalValue).toBe('800.00');
    expect(result.ok && result.value.events).toEqual([expect.objectContaining({ type: 'RP_CONCLUDED', valueAfter: '800.00' })]);
    // E não exige o valor de novo: já está congelado.
    expect(decideCommercialMove({ snapshot: snapshot({ originalProposalValue: '800.00' }), target: { id: 'n', order: 3, stageType: 'OUTRA', isFinal: false }, actor, now }).ok).toBe(true);
  });
});

describe('Fechamento (R10.2, R10.5, R11.2, R11.12)', () => {
  const ready = () => newSim('rp', { planConfirmed: true, originalProposalValue: '1000.00', events: rpDone });

  it('sem valor final, com zero, negativo ou sem duas casas → FINAL_VALUE_REQUIRED', () => {
    for (const final of ['', '0.00', '-5.00', '100', '1,00']) {
      expect(step(ready(), move('ganho', { final }))).toMatchObject({ ok: false, code: 'FINAL_VALUE_REQUIRED', events: [] });
    }
  });

  it('valor final diferente do original sem justificativa (vazia, só espaços, acima de 1.000) → JUSTIFICATION_REQUIRED', () => {
    for (const justification of ['', '   ', '\t', 'x'.repeat(1_001)]) {
      expect(step(ready(), move('ganho', { final: '900.00', justification }))).toMatchObject({ ok: false, code: 'JUSTIFICATION_REQUIRED', events: [] });
    }
  });

  it('valor igual ao original dispensa justificativa; diferente aceita justificativa de até 1.000 caracteres', () => {
    expect(step(ready(), move('ganho', { final: '1000.00' })).ok).toBe(true);
    const r = step(ready(), move('ganho', { final: '900.00', justification: 'x'.repeat(1_000) }));
    expect(r.ok).toBe(true);
    expect(r.events[0]).toMatchObject({ type: 'CLOSED_WON', valueBefore: '1000.00', valueAfter: '900.00', actorId: 'user-1', actorNameSnapshot: 'Ana' });
  });

  it('sem plano confirmado → PLAN_NOT_CONFIRMED, mesmo com os valores corretos', () => {
    expect(step(newSim('rp', { originalProposalValue: '1000.00', events: rpDone }), move('ganho'))).toMatchObject({ ok: false, code: 'PLAN_NOT_CONFIRMED' });
  });

  it('repetir o Fechamento (mesmo destino) não cria novo evento nem novo Projeto (R11.2)', () => {
    const first = step(ready(), move('ganho'));
    expect(types(first.events)).toEqual(['CLOSED_WON']);
    expect(first.sim.snapshot.projectStatus).toBe('AGUARDANDO_ALOCACAO');
    const again = step(first.sim, move('ganho'));
    expect(again).toMatchObject({ ok: true, changed: false, events: [] });
    expect(again.sim.log).toHaveLength(1);
  });

  it('entrar em GANHO vindo de PERDIDO (ordem maior) também é Fechamento: exige plano e valor e grava CLOSED_WON', () => {
    const lost = step({ ...ready(), snapshot: { ...ready().snapshot, planConfirmed: false } }, move('perdido', { lossReason: 'Sem orçamento' })).sim;
    expect(step(lost, move('ganho'))).toMatchObject({ ok: false, code: 'PLAN_NOT_CONFIRMED' });
    const won = step({ ...lost, snapshot: { ...lost.snapshot, planConfirmed: true } }, move('ganho', { final: '1000.00' }));
    expect(won.ok).toBe(true);
    expect(types(won.events)).toEqual(['CLOSED_WON']);
    expect(won.sim.snapshot.projectStatus).toBe('AGUARDANDO_ALOCACAO');
  });

  it('fechar de novo depois de reabrir mantém o Primeiro_Fechamento: o Card conta uma vez, pela data do primeiro (R11.12, R12.10)', () => {
    let sim = closedSim();
    sim = step(sim, { kind: 'reopen', to: 'rp', justification: 'Revisar escopo.' }).sim;
    sim = step(sim, { kind: 'plan', confirmed: true }).sim;
    const second = step(sim, move('ganho', { final: '950.00', justification: 'Novo desconto.' }));
    expect(second.ok).toBe(true);
    expect(types(second.sim.log)).toEqual(['RP_CONCLUDED', 'CLOSED_WON', 'REOPENED', 'CLOSED_WON']);
    const closings = second.sim.log.filter((item) => item.type === 'CLOSED_WON').map((item) => ({ cardId: 'card-1', occurredAt: item.occurredAt }));
    const count = (start: Date, end: Date) => calculateCommercialMetrics({ rows: { closings, losses: [], proposals: [], reversals: [], proposalsOpenNow: 0 }, period: { key: '7d', from: start, to: end } }).wins;
    const [first, last] = [closings[0].occurredAt, closings[1].occurredAt];
    expect(count(new Date(first.getTime() - 1_000), new Date(last.getTime() + 1_000))).toBe(1);
    expect(count(new Date(first.getTime() - 1_000), new Date(first.getTime() + 1_000))).toBe(1);
    expect(count(new Date(last.getTime() - 1_000), new Date(last.getTime() + 1_000))).toBe(0);
  });
});

describe('PERDIDO (R11.5)', () => {
  it('exige o motivo e grava um LOST a cada entrada, também ao perder de novo depois de voltar', () => {
    expect(step(newSim('rd'), move('perdido', { lossReason: '  ' }))).toMatchObject({ ok: false, code: 'LOSS_REASON_REQUIRED' });
    let sim = step(newSim('rd'), move('perdido', { lossReason: 'Sem orçamento' })).sim;
    sim = step(sim, move('rd')).sim; // para trás: sem exigência nem evento
    expect(types(sim.log)).toEqual(['LOST']);
    expect(step(sim, move('perdido', { lossReason: '' }))).toMatchObject({ ok: false, code: 'LOSS_REASON_REQUIRED' });
    const again = step(sim, move('perdido', { lossReason: 'Desistiu depois' }));
    expect(again.ok).toBe(true);
    expect(types(again.sim.log)).toEqual(['LOST', 'LOST']);
    expect(again.events[0].justification).toBe('Desistiu depois');
  });
});

describe('Ajuste de valor (R10.6 a R10.9)', () => {
  const adjust = (sim: Sim, value = '950.00', justification = 'Motivo.') => step(sim, { kind: 'adjust', value, justification });

  it('aceito em Ganho_Vigente: grava valor anterior e novo e não toca o valor original', () => {
    const r = adjust(closedSim(), '950.00', 'Escopo ampliado.');
    expect(r.ok).toBe(true);
    expect(r.events[0]).toMatchObject({ type: 'VALUE_ADJUSTED', valueBefore: '900.00', valueAfter: '950.00', justification: 'Escopo ampliado.', actorId: 'user-1' });
    expect(r.sim.snapshot).toMatchObject({ originalProposalValue: '1000.00', finalNegotiatedValue: '950.00' });
  });

  it('recusa valor igual, valor inválido e justificativa vazia ou acima de 1.000 caracteres', () => {
    const closed = closedSim();
    expect(adjust(closed, '900.00')).toMatchObject({ ok: false, code: 'VALUE_UNCHANGED' });
    expect(adjust(closed, '0.00')).toMatchObject({ ok: false, code: 'FINAL_VALUE_REQUIRED' });
    for (const justification of ['', '  ', 'x'.repeat(1_001)]) expect(adjust(closed, '950.00', justification)).toMatchObject({ ok: false, code: 'JUSTIFICATION_REQUIRED' });
  });

  it('Projeto CONCLUIDO recusa; Projeto EM_ANDAMENTO e aguardando alocação aceitam', () => {
    const closed = closedSim();
    const withProject = (projectStatus: Sim['snapshot']['projectStatus']): Sim => ({ ...closed, snapshot: { ...closed.snapshot, projectStatus } });
    expect(adjust(withProject('CONCLUIDO'))).toMatchObject({ ok: false, code: 'PROJECT_ALREADY_COMPLETED' });
    expect(adjust(withProject('EM_ANDAMENTO')).ok).toBe(true);
    expect(adjust(withProject('AGUARDANDO_ALOCACAO')).ok).toBe(true);
  });

  it('Card cancelado, Card fora de GANHO e Card legado sem nenhum evento recebem o código certo', () => {
    const cancelled = step(closedSim(), { kind: 'cancel', justification: 'Cliente desistiu.' }).sim;
    expect(adjust(cancelled)).toMatchObject({ ok: false, code: 'CARD_CANCELLED' });
    expect(adjust(newSim('rd'))).toMatchObject({ ok: false, code: 'CARD_NOT_WON' });
    expect(adjust(newSim('ganho'))).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
  });
});

describe('Reabertura e Cancelamento (R12.3, R12.6, R12.9, R9.12)', () => {
  const closedWith = (projectStatus: Sim['snapshot']['projectStatus']): Sim => ({ ...closedSim(), snapshot: { ...closedSim().snapshot, projectStatus } });
  const reverse = (sim: Sim, kind: 'reopen' | 'cancel', justification = 'Motivo.') =>
    step(sim, kind === 'reopen' ? { kind, to: 'rp', justification } : { kind, justification });
  const plan = (r: ReturnType<typeof step>) => (r.decision as { value: { cancelProject: boolean; resetPlanToDraft: boolean } }).value;

  it.each(['reopen', 'cancel'] as const)('%s por estado do Projeto: sem Projeto e aguardando alocação passam; em andamento e concluído recusam', (kind) => {
    const none = reverse(closedWith(null), kind);
    expect(none).toMatchObject({ ok: true, changed: true });
    expect(plan(none).cancelProject).toBe(false);
    const waiting = reverse(closedWith('AGUARDANDO_ALOCACAO'), kind);
    expect(waiting.ok).toBe(true);
    expect(plan(waiting).cancelProject).toBe(true);
    for (const status of ['EM_ANDAMENTO', 'CONCLUIDO'] as const) {
      const blocked = reverse(closedWith(status), kind);
      expect(blocked).toMatchObject({ ok: false, code: 'PROJECT_NOT_REVERSIBLE', events: [] });
      expect(blocked.sim.snapshot.stageType).toBe('GANHO');
    }
  });

  it.each(['reopen', 'cancel'] as const)('%s exige justificativa não vazia de até 1.000 caracteres', (kind) => {
    for (const justification of ['', '   ', 'x'.repeat(1_001)]) {
      expect(reverse(closedSim(), kind, justification)).toMatchObject({ ok: false, code: 'JUSTIFICATION_REQUIRED', events: [] });
    }
  });

  it('Cancelamento mantém o Card em GANHO com cancelledAt e o tira de Ganho_Vigente; repetir é idempotente', () => {
    const gain = (sim: Sim) => isGainCurrent({ stageType: sim.snapshot.stageType, cancelledAt: sim.snapshot.cancelledAt, eventTypes: sim.snapshot.events.map((e) => e.type) });
    const before = closedSim();
    expect(gain(before)).toBe(true);
    const r = reverse(before, 'cancel', 'Cliente desistiu.');
    expect(r.sim.snapshot).toMatchObject({ phaseId: 'ganho', stageType: 'GANHO', cancelledAt: expect.any(Date) });
    expect(gain(r.sim)).toBe(false);
    expect(r.events[0]).toMatchObject({ type: 'CANCELLED', fromPhaseId: 'ganho', toPhaseId: 'ganho', justification: 'Cliente desistiu.' });
    expect(reverse(r.sim, 'cancel', 'De novo.')).toMatchObject({ ok: true, changed: false, events: [] });
  });

  it('reabrir um Card cancelado limpa cancelledAt e preserva o evento de cancelamento (D-48)', () => {
    const cancelled = reverse(closedSim(), 'cancel', 'Cliente desistiu.').sim;
    const reopened = step(cancelled, { kind: 'reopen', to: 'rd', justification: 'Cliente voltou.' });
    expect(reopened.ok).toBe(true);
    expect(reopened.sim.snapshot).toMatchObject({ cancelledAt: null, phaseId: 'rd', stageType: 'RD' });
    expect(types(reopened.sim.log)).toEqual(['RP_CONCLUDED', 'CLOSED_WON', 'CANCELLED', 'REOPENED']);
  });

  it.each(['reopen', 'cancel'] as const)('%s devolve o plano a rascunho; o Fechamento seguinte exige nova confirmação (D-44)', (kind) => {
    const r = reverse(closedSim(), kind);
    expect(plan(r).resetPlanToDraft).toBe(true);
    expect(r.sim.snapshot.planConfirmed).toBe(false);
    if (kind === 'reopen') {
      expect(step(r.sim, move('ganho', { final: '900.00', justification: 'Desconto.' }))).toMatchObject({ ok: false, code: 'PLAN_NOT_CONFIRMED' });
      const confirmed = step(step(r.sim, { kind: 'plan', confirmed: true }).sim, move('ganho', { final: '900.00', justification: 'Desconto.' }));
      expect(confirmed.ok).toBe(true);
    }
  });

  it('um Card fora de GANHO recebe CARD_NOT_WON, não a mensagem de legado', () => {
    expect(step(newSim('rd'), { kind: 'cancel', justification: 'Motivo.' })).toMatchObject({ ok: false, code: 'CARD_NOT_WON' });
    expect(step(newSim('rd'), { kind: 'reopen', to: 'reu', justification: 'Motivo.' })).toMatchObject({ ok: false });
  });
});

describe('Card legado em Ganho: recusado em todas as ações (R12.16)', () => {
  it('saída de GANHO, ajuste, reabertura e cancelamento → LEGACY_WON_CARD, sem evento', () => {
    for (const to of ['rd', 'rp', 'perdido']) expect(step(newSim('ganho'), move(to, { lossReason: 'x' }))).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD', events: [] });
    expect(step(newSim('ganho'), { kind: 'adjust', value: '1.00', justification: 'Motivo.' })).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
    expect(step(newSim('ganho'), { kind: 'reopen', to: 'rd', justification: 'Motivo.' })).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
    expect(step(newSim('ganho'), { kind: 'cancel', justification: 'Motivo.' })).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
  });

  it('com eventos que não são de fechamento (RP_CONCLUDED, PLAN_CONFIRMED) continua legado', () => {
    const sim = newSim('ganho', { events: [{ type: 'RP_CONCLUDED', occurredAt: now }, { type: 'PLAN_CONFIRMED', occurredAt: now }] });
    expect(step(sim, move('rd'))).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
    expect(step(sim, { kind: 'adjust', value: '1.00', justification: 'Motivo.' })).toMatchObject({ ok: false, code: 'LEGACY_WON_CARD' });
  });
});

describe('Versões do PDF da proposta (R6.7, R6.9, R6.10, R6.12)', () => {
  const versions = (n: number) => Array.from({ length: n }, (_, index) => ({ version: index + 1 }));

  it('numera a partir de 1; a 20ª versão nova é aceita e a 21ª é recusada com PROPOSAL_VERSION_LIMIT', () => {
    expect(nextAttachmentVersion([])).toEqual({ ok: true, version: 1 });
    expect(nextAttachmentVersion(versions(19))).toEqual({ ok: true, version: 20 });
    const full = nextAttachmentVersion(versions(20));
    expect(full).toMatchObject({ ok: false, code: 'PROPOSAL_VERSION_LIMIT' });
    expect(!full.ok && full.message).toMatch(/20 versões/);
  });

  it('anexos legados não contam no limite, não recebem número e não viram a versão atual', () => {
    const legacy = [{ legacy: true }, { version: null }, { version: undefined, legacy: true }];
    expect(nextAttachmentVersion(legacy)).toEqual({ ok: true, version: 1 });
    expect(nextAttachmentVersion([...legacy, ...versions(20)])).toMatchObject({ ok: false, code: 'PROPOSAL_VERSION_LIMIT' });
    expect(nextAttachmentVersion([...legacy, ...versions(3)])).toEqual({ ok: true, version: 4 });
    expect(currentProposalVersion(legacy)).toBeNull();
    expect(currentProposalVersion([])).toBeNull();
    expect(currentProposalVersion([...legacy, ...versions(3)])).toEqual({ version: 3 });
  });

  it('a versão atual é a de maior número, qualquer que seja a ordem recebida', () => {
    expect(currentProposalVersion([{ version: 2 }, { version: 5 }, { version: 3 }])).toEqual({ version: 5 });
  });

  it('nenhuma versão é excluída; com ganho vigente a orientação é anexar a correção como nova versão (R6.9)', () => {
    for (const card of [{ stageType: 'GANHO', cancelledAt: null, eventTypes: ['CLOSED_WON'] }, { stageType: 'RP', cancelledAt: null, eventTypes: [] }]) {
      const decision = canDeleteProposalVersion(card);
      expect(decision).toMatchObject({ allowed: false, code: 'PROPOSAL_LOCKED' });
      expect(decision.message).toMatch(/nova versão/);
    }
  });
});

describe('Histórico de valores (R10.5 a R10.7, R10.11)', () => {
  const at = (day: number) => new Date(Date.UTC(2027, 0, day));
  const ev = (type: 'RP_CONCLUDED' | 'CLOSED_WON' | 'VALUE_ADJUSTED' | 'REOPENED', day: number, before: string | null, after: string | null, justification: string | null = null) =>
    ({ type, occurredAt: at(day), actorName: 'Ana', valueBefore: before, valueAfter: after, justification });

  it('devolve o original congelado, o valor vigente e um registro por mudança em ordem cronológica', () => {
    const events = [ev('VALUE_ADJUSTED', 5, '900.00', '950.00', 'Escopo.'), ev('RP_CONCLUDED', 1, null, '1000.00'), ev('REOPENED', 3, null, null, 'x'), ev('CLOSED_WON', 2, '1000.00', '900.00', 'Desconto.')];
    const history = buildValueHistory(events, '950.00');
    expect(history.original).toEqual({ value: '1000.00', confirmedAt: at(1), confirmedBy: 'Ana' });
    expect(history.current).toBe('950.00');
    expect(history.entries.map((item) => [item.type, item.valueBefore, item.valueAfter])).toEqual([
      ['RP_CONCLUDED', null, '1000.00'], ['CLOSED_WON', '1000.00', '900.00'], ['VALUE_ADJUSTED', '900.00', '950.00'],
    ]);
  });

  it('Card sem eventos: sem original e sem registros', () => {
    expect(buildValueHistory([], null)).toEqual({ original: null, current: null, entries: [] });
  });
});
