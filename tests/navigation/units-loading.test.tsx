// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

let profile: any;
vi.mock('next/navigation', () => ({ usePathname: () => '/tasks', useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ children, onClick, ...p }: any) => <a {...p} onClick={(e) => { e.preventDefault(); onClick?.(e); }}>{children}</a> }));
vi.mock('@/components/navigation/ProfileSwitcher', () => ({ ProfileSwitcher: () => <button>perfil</button> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: profile, loading: false }) }));

import { AppShell } from '@/components/navigation/AppShell';

const base = { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [] };
const OTHER_EJ = [
  { code: 'OPERACOES', name: 'Operações', type: 'DEPARTAMENTO' },
  { code: 'LAB', name: 'Laboratório', type: 'SETOR' },
];

let unitsResponses: Array<() => Promise<any>>;
const calls = () => (globalThis.fetch as any).mock.calls.filter((c: any[]) => c[0] === '/api/units').length;
const ok = (body: unknown) => () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const fail = () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });

beforeEach(() => {
  window.localStorage.clear();
  globalThis.fetch = vi.fn((url: string) => {
    if (url === '/api/units') return (unitsResponses.shift() ?? ok([]))();
    return ok([])();
  }) as any;
});
afterEach(() => cleanup());

const mount = () => render(<AppShell><div>conteúdo</div></AppShell>);
const nav = () => screen.getByRole('navigation', { name: 'Navegação principal' });

describe('navegação: carregamento das unidades', () => {
  it('unidades de outra EJ: só elas aparecem, inclusive para a Presidência', async () => {
    profile = { ...base, globalRole: 'PRESIDENTE' };
    unitsResponses = [ok(OTHER_EJ)];
    mount();
    await waitFor(() => expect(within(nav()).getByRole('link', { name: /Operações/ })).toBeTruthy());
    expect(within(nav()).getByRole('link', { name: /Laboratório/ })).toBeTruthy();
    expect(within(nav()).queryByRole('link', { name: /Negócios|Mídias|Tecnologia e Software/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lista vazia válida (Presidência): sem unidades, sem aviso', async () => {
    profile = { ...base, globalRole: 'PRESIDENTE' };
    unitsResponses = [ok([])];
    mount();
    await waitFor(() => expect(calls()).toBe(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('button', { name: 'Departamentos' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Setores' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /Tentar novamente/ })).toBeNull();
  });

  it.each([
    ['HTTP não OK', fail],
    ['falha de rede', () => Promise.reject(new Error('offline'))],
    ['formato inválido', ok({ erro: true })],
  ])('%s: mostra aviso e "Tentar novamente" recarrega as unidades', async (_n, bad) => {
    profile = { ...base, globalRole: 'PRESIDENTE' };
    unitsResponses = [bad as any, ok(OTHER_EJ)];
    mount();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/Não foi possível carregar as unidades/)).toBeTruthy();
    expect(within(nav()).queryByRole('link', { name: /Negócios|Mídias|Tecnologia e Software/ })).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(within(nav()).getByRole('link', { name: /Operações/ })).toBeTruthy());
    expect(calls()).toBe(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('falha + pessoa com departamento e setores da SciTec: aviso, sem unidades inventadas', async () => {
    profile = { ...base, globalRole: 'PRESIDENTE', departmentCode: 'NEGOCIOS', sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }] };
    unitsResponses = [fail];
    mount();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(within(nav()).queryByRole('link', { name: /Negócios|Mídias|Gente|Tecnologia e Software/ })).toBeNull();
  });
  it('lista vazia válida + pessoa da SciTec: sem unidades e sem aviso', async () => {
    profile = { ...base, departmentCode: 'MIDIAS', sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }] };
    unitsResponses = [ok([])];
    mount();
    await waitFor(() => expect(calls()).toBe(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(within(nav()).queryByRole('link', { name: /Mídias|Tecnologia e Software/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('membro vê só o que canViewUnit permite entre as unidades devolvidas', async () => {
    profile = { ...base, departmentCode: 'MIDIAS' };
    unitsResponses = [ok([
      { code: 'MIDIAS', name: 'Mídias', type: 'DEPARTAMENTO' },
      { code: 'NEGOCIOS', name: 'Negócios', type: 'DEPARTAMENTO' },
      { code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', type: 'SETOR' },
    ])];
    mount();
    await waitFor(() => expect(within(nav()).getByRole('link', { name: /Mídias/ })).toBeTruthy());
    expect(within(nav()).queryByRole('link', { name: /Negócios|Tecnologia e Software/ })).toBeNull();
  });
});
