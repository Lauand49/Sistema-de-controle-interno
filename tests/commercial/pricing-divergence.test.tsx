// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { detectPricingDivergence } from '@/lib/commercial/value-divergence';
import { PricingDivergenceNotice } from '@/components/commercial/PricingDivergenceNotice';

afterEach(cleanup);

describe('detectPricingDivergence (R8.10)', () => {
  it('detecta diferença em centavos, sem float', () => {
    const d = detectPricingDivergence('10000.10', '10000.11');
    expect(d?.differenceCents).toBe(1n);
  });
  it('aceita formatos de entrada em reais', () => {
    expect(detectPricingDivergence('R$ 10.000,00', '10000.00')).toBeNull();
    expect(detectPricingDivergence('9.500,00', '10000.00')?.differenceCents).toBe(50000n);
  });
  it.each([[null, '10.00'], ['10.00', null], ['', '10.00'], ['10.00', undefined], ['abc', '10.00'], ['10.00', 'x']])('sem aviso quando falta ou é inválido (%s, %s)', (a, b) => {
    expect(detectPricingDivergence(a as any, b as any)).toBeNull();
  });
});

describe('PhaseTransitionModal + aviso R8.10', () => {
  const run = async (pricingFinalPrice: string | null) => {
    vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
    vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
    const { PhaseTransitionModal } = await import('@/components/modals/PhaseTransitionModal');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      message: 'ok', ready: true, isConclusion: false, requiredFields: [], optionalFields: [], attachment: { required: false, present: false }, diagnosticProgress: null, pricingFinalPrice,
    }), { status: 200 })));
    const phase = (id: string, name: string, stageType: string): any => ({ id, name, order: 1, stageType, fields: [], cards: [] });
    const card: any = { id: 'c1', title: 'X', phaseId: 's', values: [], activities: [], originalProposalValue: '9500.00' };
    render(<PhaseTransitionModal card={card} sourcePhase={phase('s', 'RP', 'RP')} targetPhase={phase('t', 'Fechamento', 'FECHAMENTO')} onClose={vi.fn()} onSuccess={vi.fn()} />);
  };
  it('exibe o aviso quando diverge', async () => {
    await run('10000.00');
    expect((await screen.findByTestId('pricing-divergence')).textContent).toContain('será mantido');
  });
  it('sem precificação vinculada, não exibe aviso', async () => {
    await run(null);
    await screen.findByText(/Não há nada a preencher/);
    expect(screen.queryByTestId('pricing-divergence')).toBeNull();
  });
});

describe('PricingDivergenceNotice', () => {
  it('mostra o aviso e menciona que o valor confirmado é mantido', () => {
    render(<PricingDivergenceNotice confirmedValue="9500.00" pricingFinalPrice="10000.00" />);
    const el = screen.getByTestId('pricing-divergence');
    expect(el.textContent).toContain('será mantido');
    expect(el.textContent).toContain('10.000,00');
  });
  it('não renderiza com valores iguais nem sem precificação', () => {
    const { container, rerender } = render(<PricingDivergenceNotice confirmedValue="10000.00" pricingFinalPrice="10000.00" />);
    expect(container.innerHTML).toBe('');
    rerender(<PricingDivergenceNotice confirmedValue="10000.00" pricingFinalPrice={null} />);
    expect(container.innerHTML).toBe('');
  });
});
