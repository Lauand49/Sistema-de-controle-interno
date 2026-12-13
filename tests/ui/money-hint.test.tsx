// @vitest-environment jsdom
/** R10.14: dica de formato nos campos CURRENCY e aviso (sem conversão silenciosa) para texto ambíguo. */
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DynamicField } from '@/components/ui/DynamicField';
import { MONEY_INPUT_HINT, moneyInputWarning } from '@/lib/ui/format';

afterEach(cleanup);

const field: any = { id: 'f1', name: 'proposal_value', label: 'Valor proposto', type: 'CURRENCY', required: false };
const Host = () => {
  const [value, setValue] = useState('');
  return (<><DynamicField field={field} value={value} onChange={setValue} /><span data-testid="stored">{value}</span></>);
};

describe('moneyInputWarning', () => {
  it.each(['', '  ', '1.234,56', '1234,5', '1234.5', '1234', 'R$ 10,00'])('sem aviso para %j', (text) => {
    expect(moneyInputWarning(text)).toBeNull();
  });
  it.each(['1.234', '1,234.56', '12,345', '1,', 'abc', '1.2.3'])('avisa para %j', (text) => {
    expect(moneyInputWarning(text)).toMatch(/ambíguo/);
  });
});

describe('DynamicField CURRENCY', () => {
  it('mostra a dica de formato ligada ao campo', () => {
    render(<Host />);
    const input = screen.getByLabelText(/Valor proposto/);
    expect(screen.getByText(MONEY_INPUT_HINT)).toBeTruthy();
    expect(input.getAttribute('aria-describedby')).toContain('df-f1-hint');
  });

  it('formato inequívoco grava como antes e não avisa', () => {
    render(<Host />);
    const input = screen.getByLabelText(/Valor proposto/);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1.234,56' } });
    fireEvent.blur(input);
    expect(screen.getByTestId('stored').textContent).toBe('1234.56');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('formato ambíguo avisa ao sair do campo, sem bloquear nem mudar o que já era gravado', () => {
    render(<Host />);
    const input = screen.getByLabelText(/Valor proposto/);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1.234' } });
    expect(screen.getByTestId('stored').textContent).toBe('1.234');
    expect(screen.queryByRole('status')).toBeNull(); // sem aviso enquanto digita
    fireEvent.blur(input);
    expect(screen.getByRole('status').textContent).toMatch(/ambíguo/);
    expect(screen.getByTestId('stored').textContent).toBe('1.234');
    fireEvent.focus(input);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
