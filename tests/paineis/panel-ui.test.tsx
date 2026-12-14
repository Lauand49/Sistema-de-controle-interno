// @vitest-environment jsdom
/**
 * Navegação e páginas da área de análise (Etapa 12, tarefa 1.4): links com `aria-current`, visão de Negócios só
 * no menu de quem pode abri-la, acesso negado por URL direta (403) com link para a Visão Geral, estado de erro com
 * nova tentativa e filtros inválidos na URL.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({ profile: null as any, pathname: '/paineis', search: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.search),
  usePathname: () => state.pathname,
}));
vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: state.profile, loading: false }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { PanelNav } from '@/components/paineis/PanelNav';
import PainelNegociosPage from '@/app/paineis/negocios/page';
import PainelGeralPage from '@/app/paineis/page';

const person = (over: Record<string, unknown>) => ({
  id: 'u1',
  name: 'Pessoa',
  status: 'ATIVO',
  globalRole: null,
  departmentCode: null,
  departmentRole: null,
  sectors: [],
  ...over,
});
const NEGOCIOS = person({ departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR' });
const MIDIAS = person({ departmentCode: 'MIDIAS', departmentRole: 'ASSESSOR' });

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(() => {
  state.profile = MIDIAS;
  state.pathname = '/paineis';
  state.search = '';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PanelNav', () => {
  it('mostra Geral e Projetos a todo membro, esconde Negócios de quem não pode ver e marca a página atual', () => {
    render(<PanelNav />);
    expect(screen.getByRole('link', { name: 'Geral' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Projetos' }).getAttribute('aria-current')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Negócios' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Diretório' }).getAttribute('href')).toBe('/paineis/diretorio');
  });

  it('membro de Negócios vê a visão de Negócios; a visão atual leva aria-current', () => {
    state.profile = NEGOCIOS;
    state.pathname = '/paineis/negocios';
    render(<PanelNav />);
    expect(screen.getByRole('link', { name: 'Negócios' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Geral' }).getAttribute('aria-current')).toBeNull();
  });

  it('páginas de unidade e de membro marcam o Diretório', () => {
    state.pathname = '/paineis/unidades/GENTE';
    render(<PanelNav />);
    expect(screen.getByRole('link', { name: 'Diretório' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Geral' }).getAttribute('aria-current')).toBeNull();
  });
});

describe('páginas das visões', () => {
  it('URL direta de Negócios sem acesso: 403 mostra "Acesso negado" com link para a Visão Geral', async () => {
    mockFetch(403, { error: 'Sem acesso à visão de Negócios.' });
    render(<PainelNegociosPage />);
    expect(await screen.findByText('Acesso negado')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voltar para Painéis/ }).getAttribute('href')).toBe('/paineis');
  });

  it('erro de carregamento oferece nova tentativa', async () => {
    const fetchMock = mockFetch(500, { error: 'Erro interno do servidor.' });
    render(<PainelNegociosPage />);
    expect(await screen.findByRole('button', { name: /Tentar de novo/ })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalled();
  });

  it('filtro inválido na URL: não chama a API e oferece "Limpar filtros"', async () => {
    state.pathname = '/paineis/negocios';
    state.search = 'periodo=1y';
    const fetchMock = mockFetch(200, {});
    render(<PainelNegociosPage />);
    expect(await screen.findByText('Filtros inválidos')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Limpar filtros' }).getAttribute('href')).toBe('/paineis/negocios');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Visão Geral: indicadores com rótulo de escopo; sem resumo comercial quando a chave está ausente', async () => {
    mockFetch(200, {
      view: 'geral',
      period: { key: '30d', de: '2026-01-01', ate: '2026-01-30', days: 30, from: '', to: '', previous: null },
      indicators: [
        { key: 'projetosAtivos', label: 'Projetos ativos', value: 4, scope: 'ATUAL' },
        { key: 'projetosEntregues', label: 'Projetos entregues', value: 2, scope: 'PERIODO', previous: 1 },
      ],
      deadlines: { scope: 'ATUAL', groups: [{ key: 'atrasado', label: 'Atrasados', count: 1 }] },
      attention: { items: [] },
      charts: {
        deliveriesSeries: { scope: 'PERIODO', agrupar: 'semana', buckets: [{ start: '2026-01-01', end: '2026-01-07', label: '01/01', count: 2 }], total: 2 },
        statusDistribution: { scope: 'ATUAL', items: [{ key: 'em_andamento', label: 'Em andamento', count: 4 }], total: 4 },
      },
    });
    render(<PainelGeralPage />);
    await waitFor(() => expect(screen.getByText('Projetos ativos')).toBeTruthy());
    // Cada indicador diz o escopo em texto; só o "No período" mostra o período anterior e a variação.
    const entregues = document.querySelector('[data-indicator="projetosEntregues"]') as HTMLElement;
    expect(entregues.textContent).toContain('No período');
    expect(entregues.textContent).toContain('Período anterior: 1');
    expect(entregues.textContent).toContain('Variação +1 (+100%)');
    const ativos = document.querySelector('[data-indicator="projetosAtivos"]') as HTMLElement;
    expect(ativos.textContent).toContain('Situação atual');
    expect(ativos.textContent).not.toContain('Período anterior');
    expect(screen.getByText('Nada pendente por aqui')).toBeTruthy();
    expect(screen.queryByText('Resumo comercial')).toBeNull();
  });
});
