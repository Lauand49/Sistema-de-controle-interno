// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/components/navigation/SciTecNavbar', () => ({ SciTecNavbar: () => null }));

import ProjetosPage from '@/app/projetos/page';

const P = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  name: 'Projeto Alfa',
  shortDescription: 'Site institucional',
  predictedValue: 'R$ 1.000,00',
  proposalPdf: null,
  status: 'em_andamento',
  ...over,
});

// A seção "Execução de projetos" (tarefa 10.3) lê o período da URL e chama outra rota.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams('periodo=30d'),
}));

const EMPTY_DASHBOARD = {
  statusCounts: { aguardando_alocacao: 0, em_andamento: 0, atrasado: 0, concluido: 0, cancelado: 0 },
  total: 0,
  completedValue: { total: '0.00', projects: 0 },
  detail: null,
};

/** Responde `/api/projects` com o status/corpo dado e o painel de execução sempre vazio e saudável. */
function mockFetch(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      String(url).startsWith('/api/dashboards/execucao')
        ? { ok: true, status: 200, json: async () => EMPTY_DASHBOARD }
        : { ok: status >= 200 && status < 300, status, json: async () => body },
    ),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('lista /projetos', () => {
  it('mostra título, links, valor não informado e selo com texto para atrasado', async () => {
    mockFetch(200, { projects: [P(), P({ id: 'p2', name: 'Beta', predictedValue: null, status: 'atrasado' })] });
    render(<ProjetosPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Projetos' })).toBeTruthy();
    const link = await screen.findByRole('link', { name: 'Beta' });
    expect(link.getAttribute('href')).toBe('/projetos/p2');
    expect(screen.getByText('Valor não informado')).toBeTruthy();
    expect(screen.getByText('R$ 1.000,00')).toBeTruthy();
    expect(screen.getAllByText('Atrasado').length).toBeGreaterThan(0);
  });

  it('filtra por Status_Geral', async () => {
    mockFetch(200, { projects: [P(), P({ id: 'p2', name: 'Beta', status: 'concluido' })] });
    render(<ProjetosPage />);
    await screen.findByText('Projeto Alfa'); // filtro padrão: Ativos (Beta concluído fica oculto)
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'concluido' } });
    expect(screen.queryByText('Projeto Alfa')).toBeNull();
    expect(screen.getByText('Beta')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'cancelado' } });
    expect(screen.getByText('Nenhum projeto com este status')).toBeTruthy();
  });

  it('mostra estado vazio', async () => {
    mockFetch(200, { projects: [] });
    render(<ProjetosPage />);
    expect(await screen.findByText('Nenhum projeto ainda')).toBeTruthy();
  });

  it('mostra aviso temporário em 503 e erro genérico em 500', async () => {
    mockFetch(503, { error: 'x' });
    render(<ProjetosPage />);
    expect(await screen.findByText(/temporariamente indisponível/)).toBeTruthy();
    cleanup();
    mockFetch(500, {});
    render(<ProjetosPage />);
    await waitFor(() => expect(screen.getByText('Não foi possível carregar os projetos.')).toBeTruthy());
  });
});
