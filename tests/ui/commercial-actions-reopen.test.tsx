// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
import { CommercialActions } from '@/components/commercial/CommercialActions';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const phases: any[] = [
  { id: 'a', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false },
  { id: 'b', name: 'Etapa livre', order: 2, stageType: 'NAO_CLASSIFICADA', isFinal: false },
  { id: 'w', name: 'Ganho', order: 3, stageType: 'GANHO', isFinal: true },
];
const commercial = (unitCode: string, canClassify: boolean) => ({
  events: [{ id: 'e1', type: 'CLOSED_WON', occurredAt: '2026-01-01T00:00:00Z', actorName: 'Ana', fromPhase: null, toPhase: null, valueBefore: null, valueAfter: null, justification: null }],
  valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false, unitCode, canClassify,
});

async function openReopen(unitCode: string, canClassify: boolean, reopenResponse?: Response) {
  const fetchMock = vi.fn(async (url: string, init?: any) => {
    if (init?.method === 'POST') return reopenResponse!;
    return new Response(JSON.stringify(commercial(unitCode, canClassify)));
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<CommercialActions cardId="c1" phases={phases} stageType="GANHO" canEdit onChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Reabrir$/ }));
  return fetchMock;
}

describe('CommercialActions: reabertura e etapas sem classificação', () => {
  it('fluxo comercial: etapa sem classificação aparece desabilitada, com orientação', async () => {
    await openReopen('NEGOCIOS', true);
    const option = (await screen.findByRole('option', { name: /Etapa livre/ })) as HTMLOptionElement;
    expect(option.disabled).toBe(true);
    expect((screen.getByRole('option', { name: 'Diagnóstico' }) as HTMLOptionElement).disabled).toBe(false);
    expect(screen.getByText(/Classifique-as no funil/)).toBeTruthy();
  });

  it('sem permissão de classificar: orienta a pedir a quem gerencia o funil', async () => {
    await openReopen('NEGOCIOS', false);
    expect(await screen.findByText(/Peça a quem gerencia o funil de vendas/)).toBeTruthy();
  });

  it('funil operacional: todas as etapas seguem habilitadas', async () => {
    await openReopen('GENTE', false);
    const option = (await screen.findByRole('option', { name: /Etapa livre/ })) as HTMLOptionElement;
    expect(option.disabled).toBe(false);
  });

  it('recusa do servidor mostra a mensagem e o link para o funil quando pode classificar', async () => {
    const refusal = new Response(JSON.stringify({ error: 'A etapa "Etapa livre" ainda não foi classificada.', code: 'UNCLASSIFIED_TARGET_STAGE', canClassify: true }), { status: 422 });
    await openReopen('NEGOCIOS', true, refusal);
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'a' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Cliente voltou.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir Card' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/ainda não foi classificada/);
    await waitFor(() => expect(screen.getByRole('link', { name: /Ir para a configuração do funil/ }).getAttribute('href')).toBe('/pipe'));
  });
});
