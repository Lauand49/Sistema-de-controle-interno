// @vitest-environment jsdom
/**
 * Tarefa 9.12: ReversalModals e ValueAdjustmentModal, foco preso, Esc e retorno do foco (R2.7, R12.2).
 * Os demais casos (justificativa, destino sem classificação, PROJECT_NOT_REVERSIBLE, LEGACY_WON_CARD, role="alert")
 * ficam em tests/ui/commercial-reversal-history.test.tsx; ValueComparison e ValueAdjustmentModal (diferença,
 * justificativa obrigatória) em tests/commercial/value-comparison.test.tsx.
 */
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
import { ReversalModals } from '@/components/commercial/ReversalModals';
import { ValueAdjustmentModal } from '@/components/commercial/ValueAdjustmentModal';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const phases: any[] = [{ id: 'rd', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false }, { id: 'w', name: 'Ganho', order: 3, stageType: 'GANHO', isFinal: true }];

function Host({ children }: { children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)}>abrir</button>{open && children(() => setOpen(false))}</>;
}

describe('ReversalModals e ValueAdjustmentModal: teclado e foco', () => {
  for (const mode of ['reopen', 'cancel'] as const) {
    it(`${mode}: foca o primeiro campo, prende o Tab nas pontas, Esc fecha e devolve o foco`, () => {
      const onClose = vi.fn();
      render(<Host>{(close) => <ReversalModals mode={mode} cardId="c1" phases={phases} stageType="GANHO" onClose={() => { onClose(); close(); }} onDone={() => {}} />}</Host>);
      const opener = screen.getByText('abrir');
      opener.focus();
      fireEvent.click(opener);
      const dialog = screen.getByRole('dialog');
      expect(dialog.contains(document.activeElement)).toBe(true);
      const confirm = screen.getByRole('button', { name: mode === 'reopen' ? 'Reabrir Card' : 'Confirmar cancelamento' });
      confirm.focus();
      fireEvent.keyDown(dialog, { key: 'Tab' });
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }));
      fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(confirm);
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
  }

  it('ajuste de valor: foco preso, Esc fecha e o campo de valor e a justificativa têm rótulo ligado', () => {
    const onClose = vi.fn();
    render(<ValueAdjustmentModal cardId="c1" onClose={onClose} onSaved={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(screen.getByLabelText(/Novo valor em reais/)).toBeTruthy();
    expect(screen.getByLabelText('Justificativa obrigatória')).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Salvar ajuste' });
    save.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a mensagem de erro do ajuste de valor usa role="alert" e o diálogo continua aberto', () => {
    render(<ValueAdjustmentModal cardId="c1" onClose={() => {}} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Novo valor em reais/), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ajuste' }));
    expect(screen.getByRole('alert').textContent).toMatch(/justificativa/i);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
