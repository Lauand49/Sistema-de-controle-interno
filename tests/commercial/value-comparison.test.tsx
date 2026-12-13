// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ValueComparison } from '@/components/commercial/ValueComparison';
import { ValueAdjustmentModal } from '@/components/commercial/ValueAdjustmentModal';
import { describeValueDifference } from '@/lib/commercial/value-divergence';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ValueComparison (R10.5, R10.6)', () => {
  it('mostra original e final, diferença absoluta e percentual, e exige justificativa', () => {
    const onChange = vi.fn();
    render(<ValueComparison original="10000.00" final="9500.00" onJustificationChange={onChange} />);
    expect(screen.getByTestId('value-original').textContent).toBe('R$ 10.000,00');
    expect(screen.getByTestId('value-final').textContent).toBe('R$ 9.500,00');
    expect(screen.getByTestId('value-difference').textContent).toContain('-R$ 500,00');
    expect(screen.getByTestId('value-difference').textContent).toContain('-5,00%');
    fireEvent.change(screen.getByLabelText(/Justificativa para a diferença/), { target: { value: 'desconto' } });
    expect(onChange).toHaveBeenCalledWith('desconto');
  });
  it('valores iguais: sem diferença e sem justificativa', () => {
    render(<ValueComparison original="10000.00" final="10000,00" onJustificationChange={vi.fn()} />);
    expect(screen.queryByTestId('value-difference')).toBeNull();
    expect(screen.queryByLabelText(/Justificativa/)).toBeNull();
  });
  it('sem onJustificationChange (detalhe do card fechado) mostra a diferença sem campo', () => {
    render(<ValueComparison original="10000.00" final="10500.00" />);
    expect(screen.getByTestId('value-difference').textContent).toContain('+R$ 500,00');
    expect(screen.queryByLabelText(/Justificativa/)).toBeNull();
  });
  it('percentual em inteiros arredonda sem float', () => {
    expect(describeValueDifference('3.00', '4.00')?.percentLabel).toBe('+33,33%');
    expect(describeValueDifference('0.00', '4.00')?.percentLabel).toBeNull();
  });
});

describe('ValueAdjustmentModal (R10.6, R10.11)', () => {
  const fill = (value: string, justification: string) => {
    fireEvent.change(screen.getByLabelText(/Novo valor em reais/), { target: { value } });
    if (justification) fireEvent.change(screen.getByLabelText(/Justificativa obrigatória/), { target: { value: justification } });
  };
  it('justificativa obrigatória: sem ela não chama o servidor', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ValueAdjustmentModal cardId="c1" onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByText(/vírgula para os centavos/)).toBeTruthy();
    fill('1.234,56', '');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ajuste' }));
    expect(screen.getByRole('alert').textContent).toMatch(/justificativa/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('mostra o erro do servidor com role="alert"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Card cancelado não aceita ajuste.' }), { status: 409 })));
    const onSaved = vi.fn();
    render(<ValueAdjustmentModal cardId="c1" onClose={vi.fn()} onSaved={onSaved} />);
    fill('1.234,56', 'acordo');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ajuste' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Card cancelado não aceita ajuste.');
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('sucesso envia valor normalizado e justificativa e recarrega', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    render(<ValueAdjustmentModal cardId="c1" onClose={vi.fn()} onSaved={onSaved} />);
    fill('1.234,56', ' acordo ');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ajuste' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/cards/c1/value-adjustment');
    expect(JSON.parse(String(init.body))).toEqual({ value: '1234.56', justification: 'acordo' });
  });
});
