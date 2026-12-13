// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

let pathname = '/tasks';
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ children, onClick, ...p }: any) => (
    <a {...p} onClick={(e) => { e.preventDefault(); onClick?.(e); }}>
      {children}
    </a>
  ) }));
vi.mock('@/components/navigation/ProfileSwitcher', () => ({ ProfileSwitcher: () => <button>perfil</button> }));
vi.mock('@/components/modals/CreateRequestModal', () => ({ CreateRequestModal: () => null }));

import { Sidebar } from '@/components/navigation/Sidebar';
import { SidebarProvider, useSidebar } from '@/components/navigation/SidebarContext';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { buildNavigation, resolveActiveId } from '@/lib/navigation/build';
import type { NavUnit } from '@/lib/navigation/config';
import type { Person } from '@/lib/permissions';

const profile: Person = {
  id: 'u1',
  status: 'ATIVO',
  globalRole: null,
  departmentCode: 'NEGOCIOS',
  departmentRole: 'ASSESSOR',
  sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }],
};

// Unidades como devolvidas por /api/units (a barra não cria unidades a partir do perfil).
const UNITS: NavUnit[] = [
  { code: 'NEGOCIOS', name: 'Negócios', type: 'DEPARTAMENTO' },
  { code: 'MIDIAS', name: 'Mídias', type: 'DEPARTAMENTO' },
  { code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', type: 'SETOR' },
];
function Harness() {
  const nodes = buildNavigation({ profile, units: UNITS, pendingRequests: 2 });
  const { mobileOpen, collapsed } = useSidebar();
  return (
    <>
      <SciTecNavbar />
      <Sidebar nodes={nodes} activeId={resolveActiveId(nodes, pathname)} />
      <output data-testid="state">{`${mobileOpen}|${collapsed}`}</output>
    </>
  );
}
const renderShell = () =>
  render(
    <SidebarProvider enabled>
      <Harness />
    </SidebarProvider>,
  );

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  pathname = '/tasks';
});

describe('Sidebar', () => {
  it('aberta por padrão: separa departamentos e setores e marca a página ativa', () => {
    renderShell();
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).getByRole('link', { name: 'Tarefas' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Início' }).getAttribute('aria-current')).toBeNull();
    const units = within(nav).getByRole('link', { name: /Negócios/ });
    expect(units.getAttribute('href')).toBe('/setores/negocios');
    const departmentList = units.closest('ul')!;
    expect(Array.from(departmentList.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual(['/setores/negocios']);
    expect(screen.getByRole('button', { name: 'Setores' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('link', { name: /Tecnologia e Software/ }).getAttribute('href')).toBe('/paineis/unidades/TEC_SOFTWARE');
    expect(within(nav).getByRole('link', { name: /Solicitações, 2 pendentes/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'perfil' })).toBeTruthy();
  });

  it('a navegação global não aparece duplicada no cabeçalho da página', () => {
    renderShell();
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(document.querySelectorAll('a[href="/team"]')).toHaveLength(1);
  });

  it('Departamentos e Setores abrem e fecham listas independentes', () => {
    renderShell();
    const departments = screen.getByRole('button', { name: 'Departamentos' });
    expect(departments.getAttribute('aria-expanded')).toBe('true');
    expect(departments.closest('a')).toBeNull();
    expect(departments.querySelector('a, button')).toBeNull();
    fireEvent.click(departments);
    expect(departments.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: /Negócios/ })).toBeNull();

    const sectors = screen.getByRole('button', { name: 'Setores' });
    expect(sectors.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(sectors);
    expect(sectors.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: /Tecnologia e Software/ })).toBeNull();
    fireEvent.click(sectors);
    expect(sectors.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('link', { name: /Tecnologia e Software/ }).getAttribute('href')).toBe('/paineis/unidades/TEC_SOFTWARE');
    expect(screen.queryByRole('link', { name: /Negócios/ })).toBeNull();
  });

  it('Ferramentas: a linha abre/fecha; o hub /tools é um item filho', () => {
    renderShell();
    const row = screen.getByRole('button', { name: 'Ferramentas' });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'Visão geral' })).toBeNull();
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('link', { name: 'Visão geral' }).getAttribute('href')).toBe('/tools');
    expect(screen.getByRole('link', { name: 'Minerador de Leads' }).getAttribute('href')).toBe('/tools/lead-miner');
    fireEvent.click(row);
    expect(screen.queryByRole('link', { name: 'Visão geral' })).toBeNull();
  });

  it('abre o grupo e marca a unidade selecionada quando a página é de uma unidade', () => {
    pathname = '/paineis/unidades/TEC_SOFTWARE';
    renderShell();
    const link = screen.getByRole('link', { name: /Tecnologia e Software/ });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: /Painéis/ }).getAttribute('aria-current')).toBeNull();
  });

  it('recolhe para faixa de ícones com aria-label, tooltip e item ativo, e lembra a escolha', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher barra lateral' }));
    expect(screen.getByTestId('state').textContent).toBe('false|true');
    expect(window.localStorage.getItem('scitec-sidebar-collapsed')).toBe('1');
    const tarefas = screen.getByRole('link', { name: 'Tarefas' });
    expect(tarefas.getAttribute('title')).toBe('Tarefas');
    expect(tarefas.getAttribute('aria-current')).toBe('page');
    expect(tarefas.textContent).toBe('');
    expect(screen.getByRole('link', { name: 'Tecnologia e Software' }).getAttribute('title')).toBe('Tecnologia e Software');
    expect(screen.getByRole('button', { name: 'Expandir barra lateral' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('telas pequenas: botão abre o painel lateral (dialog) e Esc/fechar o fecham', () => {
    renderShell();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu de navegação' }));
    const dialog = screen.getByRole('dialog', { name: 'Menu de navegação' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar navegação' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu de navegação' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('navegar pelo painel lateral o fecha', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu de navegação' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('link', { name: 'Equipe' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('SciTecNavbar (barra superior)', () => {
  it('mantém busca e ações globais sem repetir destinos', () => {
    const onSearch = vi.fn();
    render(
      <SidebarProvider enabled>
        <SciTecNavbar onSearchChange={onSearch} onRefresh={() => {}} onNewCardClick={() => {}} pipeName="Funil de Vendas" />
      </SidebarProvider>,
    );
    expect(screen.getByLabelText('Buscar no funil')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Atualizar dados' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nova solicitação' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo card' })).toBeTruthy();
    expect(screen.getByText('Funil de Vendas')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.querySelector('a[href="/tasks"]')).toBeNull();
  });
});
