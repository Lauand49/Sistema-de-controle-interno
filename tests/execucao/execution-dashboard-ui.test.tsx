// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const replace = vi.fn();
let search = 'periodo=30d';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));

import { ExecutionDashboardSection, formatDecimalBRL } from '@/components/execucao/ExecutionDashboardSection';
import { EXECUTION_DASHBOARD_UNIT_CODES } from '@/lib/navigation/config';

const COUNTS = { aguardando_alocacao: 1, em_andamento: 2, atrasado: 3, concluido: 4, cancelado: 0 };
const DTO = (over: Record<string, unknown> = {}) => ({
  periodo: '30d',
  statusCounts: COUNTS,
  total: 10,
  completedValue: { total: '1500.50', projects: 4 },
  detail: null,
  ...over,
});
const DETAIL = {
  byUnit: [{ code: 'MIDIAS', name: 'Mídias', activeStages: 2, lateStages: 1 }],
  byDeadline: { atrasado: 3, hoje: 1, proximos7Dias: 2, depois: 0 },
  lateStages: [
    { projectId: 'p9', projectName: 'Projeto Atrasado', unit: { code: 'MIDIAS', name: 'Mídias' }, order: 2, effectiveDueDate: '2026-03-05' },
  ],
  clientPendencies: [
    { projectId: 'p7', projectName: 'Projeto Pausado', unit: { code: 'MIDIAS', name: 'Mídias' }, startedAt: '2026-03-02T02:30:00.000Z', reason: 'Cliente não enviou o logo' },
  ],
};

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockClear();
  search = 'periodo=30d';
});

describe('seção Execução de projetos', () => {
  it('mostra contagens, valor formatado e o texto que separa de faturamento e de ganhos comerciais', async () => {
    const fn = mockFetch(200, DTO());
    render(<ExecutionDashboardSection />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(await screen.findByText('R$ 1.500,50')).toBeTruthy();
    expect(fn.mock.calls[0][0]).toBe('/api/dashboards/execucao?periodo=30d');
    expect(screen.getByRole('heading', { level: 2, name: 'Execução de projetos' })).toBeTruthy();
    expect(screen.getByText('Valor de projetos concluídos')).toBeTruthy();
    expect(screen.getByText(/Não é faturamento emitido nem pagamento recebido/)).toBeTruthy();
    expect(screen.getByText(/separado dos ganhos comerciais/)).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Projetos por situação' })).toBeTruthy();
    expect(screen.queryByText('Projetos por prazo')).toBeNull();
  });

  it('projetos por situação em gráfico (Situação atual), com número em texto e tabela equivalente', async () => {
    mockFetch(200, DTO());
    render(<ExecutionDashboardSection />);
    const list = await screen.findByRole('list', { name: 'Projetos por situação' });
    const items = Array.from(list.querySelectorAll('li')).map((li) => li.textContent);
    expect(items.length).toBe(5);
    expect(items.some((t) => /3$/.test(t ?? '') && /trasad/.test(t ?? ''))).toBe(true);
    expect(screen.getByText('Situação atual')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Projetos por situação. Situação atual' })).toBeTruthy();
  });

  it('lista as pendências do cliente em aberto com link, unidade, início (São Paulo) e motivo', async () => {
    mockFetch(200, DTO({ detail: DETAIL }));
    render(<ExecutionDashboardSection />);
    expect(await screen.findByText('Pendências do cliente em aberto')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Projeto Pausado' });
    expect(link.getAttribute('href')).toBe('/projetos/p7');
    const row = link.closest('li')!;
    expect(row.textContent).toContain('Mídias');
    expect(row.textContent).toContain('Cliente não enviou o logo');
    // 02:30 UTC de 02/03 ainda é 01/03 em São Paulo.
    expect(row.textContent).toContain('Desde 01/03/2026');
  });

  it('sem pendências abertas mostra o estado vazio da lista', async () => {
    mockFetch(200, DTO({ detail: { ...DETAIL, clientPendencies: [] } }));
    render(<ExecutionDashboardSection />);
    expect(await screen.findByText('Nenhuma pendência do cliente em aberto.')).toBeTruthy();
  });

  it('mostra o detalhe somente quando a API o devolve', async () => {
    mockFetch(200, DTO({ detail: DETAIL }));
    render(<ExecutionDashboardSection />);
    expect(await screen.findByText('Projetos por prazo')).toBeTruthy();
    expect(screen.getByText('Etapas ativas por unidade')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Projeto Atrasado' }).getAttribute('href')).toBe('/projetos/p9');
    expect(screen.getByText('Prazo 05/03/2026')).toBeTruthy();
  });

  it('mostra estado vazio sem projetos', async () => {
    mockFetch(200, DTO({ total: 0, completedValue: { total: '0.00', projects: 0 } }));
    render(<ExecutionDashboardSection />);
    expect(await screen.findByText('Nenhum projeto em execução ainda.')).toBeTruthy();
    expect(screen.getByText('R$ 0,00')).toBeTruthy();
  });

  it('503 vira mensagem temporária e 500 erro genérico, com nova tentativa', async () => {
    const fn = mockFetch(503, { error: 'x' });
    render(<ExecutionDashboardSection />);
    expect(await screen.findByText(/temporariamente indisponível/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    await waitFor(() => expect(fn.mock.calls.length).toBe(2));
    cleanup();
    mockFetch(500, {});
    render(<ExecutionDashboardSection />);
    expect(await screen.findByText('Não foi possível carregar o painel de execução.')).toBeTruthy();
  });

  it('usa o seletor de período, que atualiza a URL, e permite ocultá-lo', async () => {
    search = 'periodo=7d';
    const fn = mockFetch(200, DTO());
    render(<ExecutionDashboardSection />);
    await screen.findByText('R$ 1.500,50');
    expect(fn.mock.calls[0][0]).toBe('/api/dashboards/execucao?periodo=7d');
    fireEvent.change(screen.getByLabelText('Período'), { target: { value: '90d' } });
    expect(replace).toHaveBeenCalledWith('?periodo=90d');
    cleanup();
    mockFetch(200, DTO());
    render(<ExecutionDashboardSection showPeriodSelector={false} />);
    await screen.findByText('R$ 1.500,50');
    expect(screen.queryByLabelText('Período')).toBeNull();
  });
});

describe('formatDecimalBRL e configuração', () => {
  it('formata decimais sem ponto flutuante', () => {
    expect(formatDecimalBRL('0.00')).toBe('R$ 0,00');
    expect(formatDecimalBRL('1234567.8')).toBe('R$ 1.234.567,80');
    expect(formatDecimalBRL('abc')).toBe('R$ 0,00');
  });
  it('a unidade de vendas vem da configuração', () => {
    expect(EXECUTION_DASHBOARD_UNIT_CODES.length).toBeGreaterThan(0);
  });
});
