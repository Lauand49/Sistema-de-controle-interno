// @vitest-environment jsdom
/**
 * Home (`components/home/HomeOverview.tsx`): carregando, vazio, erro com "Tentar de novo", links e
 * seções por perfil (Req. 1.6, 2.1 a 2.4, 2.6 a 2.8).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { HomeDTO } from '@/lib/home/types';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { HomeOverview } from '@/components/home/HomeOverview';

function fakeResponse(status: number, body: unknown) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

function emptyHome(over: Partial<HomeDTO> = {}): HomeDTO {
  return {
    period: { key: '30d', from: '2026-09-11T03:00:00.000Z', to: '2026-10-10T15:00:00.000Z' },
    activeCards: 0,
    commercial: null,
    pendingLeads: null,
    pendingRequests: 0,
    upcomingMeetings: [],
    pendingProposals: [],
    overdueTasks: [],
    projectsNeedingAttention: null,
    projectsUnavailable: false,
    ...over,
  };
}

const FULL = emptyHome({
  activeCards: 7,
  commercial: { proposalsOpen: 3, proposalsConcluded: 2, won: 4, lost: 1 },
  pendingLeads: 9,
  pendingRequests: 2,
  upcomingMeetings: [{ cardId: 'c1', cardTitle: 'Clínica Alfa', type: 'RD', scheduledAt: '2026-10-12T17:00:00.000Z', href: '/pipe?openCard=c1' }],
  pendingProposals: [{ cardId: 'c2', cardTitle: 'Escola Beta', phaseName: 'Proposta', href: '/pipe?openCard=c2' }],
  overdueTasks: [{ id: 't1', title: 'Enviar contrato', dueDate: '2026-10-01', href: '/tasks' }],
  projectsNeedingAttention: [{ projectId: 'p1', name: 'Site Gama', reason: 'ETAPA_ATRASADA', href: '/projetos/p1' }],
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const section = (name: string) => screen.getByRole('region', { name });

describe('Home', () => {
  it('mostra o carregamento enquanto a API não responde', () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<HomeOverview periodo="30d" />);
    expect(screen.getByRole('status').textContent).toContain('Carregando');
    expect(fetchMock).toHaveBeenCalledWith('/api/home?periodo=30d', expect.objectContaining({ cache: 'no-store' }));
  });

  it('erro: mensagem sem números e "Tentar de novo" refaz a leitura', async () => {
    fetchMock.mockResolvedValueOnce(fakeResponse(500, { error: 'Erro interno do servidor.' }));
    render(<HomeOverview periodo="30d" />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível carregar');
    expect(screen.queryByText('Cards ativos')).toBeNull();
    fetchMock.mockResolvedValueOnce(fakeResponse(200, FULL));
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    await screen.findByText('Cards ativos');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('vazio: cada seção tem mensagem em português; sem comercial, leads nem projetos para quem não vê', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, emptyHome()));
    render(<HomeOverview periodo="30d" />);
    await screen.findByText('Cards ativos');
    expect(screen.getByText('Nenhuma reunião marcada para os próximos 14 dias.')).toBeTruthy();
    expect(screen.getByText('Nenhuma proposta pendente.')).toBeTruthy();
    expect(screen.getByText('Nenhuma tarefa atrasada.')).toBeTruthy();
    expect(screen.queryByText('Ganhos comerciais')).toBeNull();
    expect(screen.queryByText('Propostas em aberto')).toBeNull();
    expect(screen.queryByText('Leads em triagem')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Projetos que precisam de atenção' })).toBeNull();
  });

  it('perfil completo: indicadores rotulados, ganho comercial não é faturamento e links para Card, tarefas e projeto', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, FULL));
    render(<HomeOverview periodo="30d" />);
    await screen.findByText('Ganhos comerciais');
    expect(screen.getByText(/Ganho comercial, não é faturamento/)).toBeTruthy();
    expect(screen.getByText(/No período: últimos 30 dias/)).toBeTruthy();
    expect(screen.getAllByText('Situação atual').length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText(/faturamento recebido|pagamento recebido/i)).toBeNull();

    expect(within(section('Próximas reuniões')).getByRole('link', { name: /Clínica Alfa/ }).getAttribute('href')).toBe('/pipe?openCard=c1');
    expect(within(section('Propostas pendentes')).getByRole('link', { name: /Escola Beta/ }).getAttribute('href')).toBe('/pipe?openCard=c2');
    expect(within(section('Minhas tarefas atrasadas')).getByRole('link', { name: /Enviar contrato/ }).getAttribute('href')).toBe('/tasks');
    expect(within(section('Projetos que precisam de atenção')).getByRole('link', { name: /Site Gama/ }).getAttribute('href')).toBe('/projetos/p1');
    expect(screen.getByText('Etapa atrasada')).toBeTruthy();
  });

  it('projetos indisponíveis: só a seção mostra erro, o resto continua', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, emptyHome({ activeCards: 3, projectsUnavailable: true })));
    render(<HomeOverview periodo="7d" />);
    const projects = await screen.findByRole('region', { name: 'Projetos que precisam de atenção' });
    expect(within(projects).getByRole('alert').textContent).toContain('Não foi possível carregar os projetos');
    expect(screen.getByText('3')).toBeTruthy();
  });
});
