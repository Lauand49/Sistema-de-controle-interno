// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));

import { PhaseTransitionModal } from '@/components/modals/PhaseTransitionModal';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const F = (id: string, label: string, required: boolean, type = 'TEXT') => ({ id, name: id, label, type, required, options: null, order: 0, phaseId: 'x' });
const sourcePhase: any = { id: 's', name: 'Proposta', order: 2, fields: [], cards: [] };
const targetPhase: any = { id: 't', name: 'Fechado/Ganho', order: 3, isFinal: true, fields: [], cards: [] };
const card: any = { id: 'c1', title: 'Projeto X', phaseId: 's', values: [], activities: [] };

const REQ = {
  message: 'x', ready: false, isConclusion: true,
  requiredFields: [F('final', 'Valor final fechado (R$)', true, 'CURRENCY'), F('who', 'Responsável pela decisão', true)],
  optionalFields: [F('obs', 'Observações de encerramento', false, 'TEXTAREA')],
  attachment: { required: false, present: false },
  diagnosticProgress: null,
};

function stub(moveResponse: () => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/move')) {
      const body = JSON.parse(String(init?.body));
      return body.dryRun ? new Response(JSON.stringify({ dryRun: true, ...REQ }), { status: 200 }) : moveResponse();
    }
    return new Response(JSON.stringify({ attachment: null }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const open = () => {
  const onClose = vi.fn();
  const onSuccess = vi.fn();
  render(<PhaseTransitionModal card={card} sourcePhase={sourcePhase} targetPhase={targetPhase} onClose={onClose} onSuccess={onSuccess} />);
  return { onClose, onSuccess };
};

describe('PhaseTransitionModal', () => {
  it('identifica origem e destino e separa obrigatórios e opcionais', async () => {
    stub(() => new Response('{}'));
    open();
    expect(await screen.findByRole('heading', { name: /Campos obrigatórios/ })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: /Concluir negócio/ })).toBeTruthy();
    expect(screen.getByText('Proposta')).toBeTruthy();
    expect(screen.getByText('Fechado/Ganho')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Campos opcionais' })).toBeTruthy();
    expect(screen.getByLabelText(/Observações de encerramento/)).toBeTruthy();
  });

  it('cancelar não move o card (nenhum PATCH de movimentação real)', async () => {
    const fetchMock = stub(() => new Response('{}'));
    const { onClose, onSuccess } = open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/ }));
    expect(onClose).toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    const reais = fetchMock.mock.calls.filter(([, i]) => i && !JSON.parse(String(i.body)).dryRun);
    expect(reais).toEqual([]);
  });

  it('com obrigatórios vazios não envia; mostra o que falta', async () => {
    const fetchMock = stub(() => new Response('{}'));
    open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.click(screen.getByRole('button', { name: /Salvar e fechar como ganho/ }));
    await waitFor(() => expect(screen.getAllByText('Preenchimento necessário').length).toBe(2));
    expect(fetchMock.mock.calls.filter(([, i]) => i && !JSON.parse(String(i.body)).dryRun)).toEqual([]);
  });

  it('preenchido: salva os valores e move; entrega o card atualizado', async () => {
    const fetchMock = stub(() => new Response(JSON.stringify({ id: 'c1', phaseId: 't' }), { status: 200 }));
    const { onSuccess } = open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.change(screen.getByLabelText(/Valor final/), { target: { value: '12000' } });
    fireEvent.change(screen.getByLabelText(/Responsável pela decisão/), { target: { value: 'Diretoria' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar e fechar como ganho/ }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ id: 'c1', phaseId: 't' }));
    const real = fetchMock.mock.calls.find(([, i]) => i && !JSON.parse(String(i.body)).dryRun)!;
    expect(JSON.parse(String(real[1]!.body))).toEqual({ targetPhaseId: 't', fieldValues: { final: '12000', who: 'Diretoria' } });
  });

  it('recusa do servidor (422) aparece na janela e o card não é movido', async () => {
    stub(() => new Response(JSON.stringify({ error: 'PHASE_GATE_VALIDATION_FAILED', message: 'Anexe o PDF da proposta para fechar o negócio (na fase Proposta).' }), { status: 422 }));
    const { onSuccess, onClose } = open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.change(screen.getByLabelText(/Valor final/), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Responsável pela decisão/), { target: { value: 'X' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar e fechar como ganho/ }));
    expect((await screen.findByText(/Anexe o PDF da proposta/)).getAttribute('role')).toBe('alert');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
