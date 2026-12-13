// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));

import { PhaseTransitionModal } from '@/components/modals/PhaseTransitionModal';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sourcePhase: any = { id: 's', name: 'Diagnóstico', order: 1, stageType: 'RD', fields: [], cards: [] };
const targetPhase: any = { id: 't', name: 'Etapa livre', order: 2, stageType: 'NAO_CLASSIFICADA', fields: [], cards: [] };
const card: any = { id: 'c1', title: 'Projeto X', phaseId: 's', values: [], activities: [] };

function open(canClassify: boolean) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({
    error: 'A etapa "Etapa livre" ainda não foi classificada.', code: 'UNCLASSIFIED_TARGET_STAGE', targetPhaseId: 't', targetPhaseName: 'Etapa livre', canClassify,
  }), { status: 422 }));
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  render(<PhaseTransitionModal card={card} sourcePhase={sourcePhase} targetPhase={targetPhase} onClose={onClose} onSuccess={vi.fn()} />);
  return { fetchMock, onClose };
}

describe('PhaseTransitionModal: destino sem classificação', () => {
  it('quem pode classificar vê a orientação, o link para o funil e o botão de mover desabilitado', async () => {
    const { onClose } = open(true);
    expect(await screen.findByText('Etapa de destino sem classificação')).toBeTruthy();
    expect(screen.getByText(/Configure as etapas comerciais/)).toBeTruthy();
    const link = screen.getByRole('link', { name: /Ir para a configuração do funil/ });
    expect(link.getAttribute('href')).toBe('/pipe');
    expect((screen.getByRole('button', { name: /Salvar e mover/ }) as HTMLButtonElement).disabled).toBe(true);
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    expect(onClose).toHaveBeenCalled();
  });

  it('sem permissão de classificar: instrução para pedir a quem gerencia o funil, sem link', async () => {
    open(false);
    expect(await screen.findByText(/Peça a quem gerencia o funil de vendas/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Ir para a configuração do funil/ })).toBeNull();
  });
});
