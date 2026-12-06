import { describe, expect, it } from 'vitest';
import { makeFakePorts } from './support/fake-ports';

describe('dublês das portas de execução', () => {
  it('devolve null quando não há plano, valor ou PDF', async () => {
    const p = makeFakePorts();
    expect(await p.plans.readConfirmedPlan('c1')).toBeNull();
    expect(await p.values.readFinalNegotiatedValue('c1')).toBeNull();
    expect(await p.proposalPdfs.readCurrentProposalPdf('c1')).toBeNull();
  });

  it('devolve o que foi configurado e registra as leituras do plano', async () => {
    const p = makeFakePorts();
    const plan = {
      cardId: 'c1',
      generalDueDate: new Date('2026-12-01T00:00:00Z'),
      units: [{ unitCode: 'TEC', plannedSize: 2, dueDate: new Date('2026-11-01T00:00:00Z') }],
    };
    p.plans.set('c1', plan);
    p.values.set('c1', '1500.00');
    p.proposalPdfs.set('c1', { href: '/api/cards/c1/attachment', fileName: 'p.pdf' });
    expect(await p.plans.readConfirmedPlan('c1')).toEqual(plan);
    expect(p.plans.calls).toEqual(['c1']);
    expect(await p.values.readFinalNegotiatedValue('c1')).toBe('1500.00');
    expect((await p.proposalPdfs.readCurrentProposalPdf('c1'))?.fileName).toBe('p.pdf');
  });
});
