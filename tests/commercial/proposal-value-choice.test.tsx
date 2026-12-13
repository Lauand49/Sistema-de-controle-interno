// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProposalSuggestionItem } from '@/lib/proposal-extraction';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/components/commercial/ProjectPlanEditor', () => ({ ProjectPlanEditor: () => null }));
vi.mock('@/components/commercial/CommercialActions', () => ({ CommercialActions: () => null }));
// O leitor de PDF é simulado: o botão entrega as sugestões da vez, como a rota de extração faria.
let nextItems: ProposalSuggestionItem[] = [];
vi.mock('@/components/modals/CardAttachmentSection', () => ({
  CardAttachmentSection: ({ onSuggestions }: any) => (
    <button type="button" onClick={() => onSuggestions?.(nextItems, null, [])}>Simular leitura do PDF</button>
  ),
}));

import { detectSuggestionConflict } from '@/lib/commercial/value-divergence';
import { PhaseTransitionModal } from '@/components/modals/PhaseTransitionModal';
import { CardDetailModal } from '@/components/modals/CardDetailModal';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
beforeEach(() => { nextItems = [{ key: 'valor', fieldId: 'pv', value: '7500', status: 'FOUND' }]; });

describe('detectSuggestionConflict (R8.10, D-18)', () => {
  it.each([
    ['', '7500'], [null, '7500'], ['9500', null], ['9500', ''], ['9.500,00', '9500'], ['R$ 9.500,00', '9500.00'], ['9500,5', '9500.50'],
  ])('sem conflito: %s × %s', (typed, suggested) => {
    expect(detectSuggestionConflict(typed as any, suggested as any)).toBeNull();
  });
  it('valores diferentes em centavos geram conflito, sem float', () => {
    const c = detectSuggestionConflict('9500,01', '9500.00')!;
    expect(c.typedLabel).toBe('R$ 9.500,01');
    expect(c.suggestedLabel).toBe('R$ 9.500,00');
  });
  it('formato inválido ou ambíguo no digitado não é convertido nem substituído: vira conflito', () => {
    expect(detectSuggestionConflict('9,500.00', '9500')).not.toBeNull();
    expect(detectSuggestionConflict('abc', '9500')?.typedLabel).toBe('abc');
  });
});

describe('PhaseTransitionModal: sugestão do PDF × valor digitado', () => {
  const F = (id: string, label: string, type = 'TEXT') => ({ id, name: id, label, type, required: true, options: null, order: 0, phaseId: 'x' });
  const source: any = { id: 's', name: 'Proposta', order: 2, stageType: 'RP', fields: [{ ...F('pv', 'Valor proposto', 'CURRENCY'), name: 'proposal_value' }], cards: [] };
  const target: any = { id: 't', name: 'Fechamento', order: 3, stageType: 'FECHAMENTO', fields: [], cards: [] };
  const setup = (typed: string | null, pricingFinalPrice: string | null = null) => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => new Response(JSON.stringify({
      dryRun: true, message: 'x', ready: false, isConclusion: false, requiredFields: [F('pv', 'Valor proposto', 'CURRENCY')], optionalFields: [],
      attachment: { required: true, present: true }, diagnosticProgress: null, pricingFinalPrice,
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const card: any = { id: 'c1', title: 'X', phaseId: 's', values: typed === null ? [] : [{ fieldId: 'pv', value: typed }], activities: [] };
    render(<PhaseTransitionModal card={card} sourcePhase={source} targetPhase={target} onClose={vi.fn()} onSuccess={vi.fn()} />);
    return fetchMock;
  };
  const input = () => screen.getByLabelText(/Valor proposto/) as HTMLInputElement;
  const simulate = async () => fireEvent.click(await screen.findByRole('button', { name: 'Simular leitura do PDF' }));

  it('(a) manter o valor digitado: nada muda no formulário e o aviso some', async () => {
    setup('9500');
    await simulate();
    const alert = await screen.findByTestId('proposal-value-choice');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(screen.getByTestId('typed-value').textContent).toBe('R$ 9.500,00');
    expect(screen.getByTestId('suggested-value').textContent).toBe('R$ 7.500,00');
    expect(input().value).toBe('9.500,00');
    fireEvent.click(screen.getByRole('button', { name: 'Manter o valor digitado' }));
    expect(screen.queryByTestId('proposal-value-choice')).toBeNull();
    expect(input().value).toBe('9.500,00');
  });
  it('(b) usar o valor sugerido: o formulário só muda após o clique', async () => {
    setup('9500');
    await simulate();
    await screen.findByTestId('proposal-value-choice');
    expect(input().value).toBe('9.500,00');
    fireEvent.click(screen.getByRole('button', { name: 'Usar o valor sugerido' }));
    expect(input().value).toBe('7.500,00');
    expect(screen.queryByTestId('proposal-value-choice')).toBeNull();
    expect(screen.getByText(/Sugestão da IA a partir do PDF/)).toBeTruthy();
  });
  it('(c) campo vazio, valor igual ou sugestão ausente: sem aviso', async () => {
    setup(null);
    await simulate();
    await waitFor(() => expect(input().value).toBe('7.500,00'));
    expect(screen.queryByTestId('proposal-value-choice')).toBeNull();
    cleanup();
    setup('7.500,00');
    await simulate();
    expect(screen.queryByTestId('proposal-value-choice')).toBeNull();
    cleanup();
    nextItems = [{ key: 'valor', fieldId: 'pv', value: null, status: 'NOT_FOUND' }];
    setup('9500');
    await simulate();
    expect(screen.queryByTestId('proposal-value-choice')).toBeNull();
    expect(input().value).toBe('9.500,00');
  });
  it('(d) a sugestão não grava nem envia nada ao servidor', async () => {
    const fetchMock = setup('9500');
    await simulate();
    await screen.findByTestId('proposal-value-choice');
    fireEvent.click(screen.getByRole('button', { name: 'Usar o valor sugerido' }));
    const writes = fetchMock.mock.calls.filter(([url, init]) => String(url).includes('/move') && init?.body && JSON.parse(String(init.body)).dryRun !== true);
    expect(writes).toHaveLength(0);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method && init.method !== 'GET' && !String(init.body ?? '').includes('dryRun'))).toBe(false);
  });
  it('(e) o aviso do finalPrice da precificação continua junto da escolha', async () => {
    setup('9500', '10000.00');
    await simulate();
    expect(await screen.findByTestId('proposal-value-choice')).toBeTruthy();
    expect((await screen.findByTestId('pricing-divergence')).textContent).toContain('será mantido');
  });
});

describe('CardDetailModal: sugestão do PDF × valor digitado', () => {
  const phase: any = {
    id: 'p1', name: 'Proposta', order: 0, isFinal: false, stageType: 'RP', cards: [],
    fields: [{ id: 'pv', label: 'Valor proposto', name: 'proposal_value', type: 'CURRENCY', required: false, order: 0, phaseId: 'p1' }],
  };
  const card: any = { id: 'c1', title: 'X', description: '', phaseId: 'p1', phase, assigneeId: null, values: [{ fieldId: 'pv', value: '9500' }], activities: [] };
  const setup = () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<CardDetailModal card={card} phases={[phase]} users={[]} onClose={vi.fn()} onCardUpdated={() => { }} />);
    return fetchMock;
  };
  const input = () => screen.getByLabelText('Valor proposto') as HTMLInputElement;
  const simulate = () => fireEvent.click(screen.getByRole('button', { name: 'Simular leitura do PDF', hidden: true }));

  it('(a) manter e (d) nada é gravado pela sugestão', async () => {
    const fetchMock = setup();
    simulate();
    await screen.findByTestId('proposal-value-choice');
    expect(input().value).toBe('9.500,00');
    fireEvent.click(screen.getByRole('button', { name: 'Manter o valor digitado' }));
    expect(screen.queryByTestId('proposal-value-choice')).toBeNull();
    expect(input().value).toBe('9.500,00');
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
  });
  it('(b) usar o sugerido muda o formulário; só "Salvar Alterações" grava', async () => {
    const fetchMock = setup();
    simulate();
    await screen.findByTestId('proposal-value-choice');
    fireEvent.click(screen.getByRole('button', { name: 'Usar o valor sugerido' }));
    expect(input().value).toBe('7.500,00');
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Alterações' }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1));
    const [, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(String(init!.body)).fieldValues.pv).toBe('7500');
  });
  it('(c) igual: sem aviso', async () => {
    nextItems = [{ key: 'valor', fieldId: 'pv', value: '9500.00', status: 'FOUND' }];
    setup();
    simulate();
    expect(screen.queryByTestId('proposal-value-choice')).toBeNull();
  });
});
