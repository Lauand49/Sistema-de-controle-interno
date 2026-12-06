// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('next/link', () => ({
  default: ({ children, onClick, ...p }: any) => (
    <a {...p} onClick={(e) => { e.preventDefault(); onClick?.(e); }}>
      {children}
    </a>
  ),
}));

import { NotificationsDrawer } from '@/components/execucao/NotificationsDrawer';

const N = (over: Record<string, unknown> = {}) => ({
  id: 'n1',
  type: 'ETAPA_INICIADA',
  title: 'Etapa iniciada',
  body: 'Projeto Alfa',
  projectId: 'p1',
  readAt: null,
  createdAt: '2026-01-10T12:00:00.000Z',
  ...over,
});

let calls: { url: string; method: string }[];
function mockFetch(inbox: { notifications: any[]; unreadCount: number }, opts: { patchOk?: boolean; listOk?: boolean } = {}) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET' });
      if (init?.method === 'PATCH') return { ok: opts.patchOk !== false, status: opts.patchOk === false ? 500 : 200, json: async () => ({ ok: true }) };
      return { ok: opts.listOk !== false, status: opts.listOk === false ? 500 : 200, json: async () => inbox };
    }),
  );
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('NotificationsDrawer', () => {
  it('mostra a contagem de não lidas no nome acessível do sino', async () => {
    mockFetch({ notifications: [N()], unreadCount: 3 });
    render(<NotificationsDrawer />);
    expect(await screen.findByRole('button', { name: 'Notificações, 3 não lidas' })).toBeTruthy();
  });

  it('abre como diálogo, lista, fecha com Esc e devolve o foco ao sino', async () => {
    mockFetch({ notifications: [N()], unreadCount: 1 });
    render(<NotificationsDrawer />);
    const bell = await screen.findByRole('button', { name: 'Notificações, 1 não lida' });
    bell.focus();
    fireEvent.click(bell);
    const dialog = await screen.findByRole('dialog', { name: 'Notificações' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(await within(dialog).findByText('Etapa iniciada')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: 'Abrir projeto' }).getAttribute('href')).toBe('/projetos/p1');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(bell);
  });

  it('marca como lida via PATCH e reduz a contagem', async () => {
    mockFetch({ notifications: [N()], unreadCount: 1 });
    render(<NotificationsDrawer />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notificações, 1 não lida' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como lida: Etapa iniciada' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notificações, nenhuma não lida' })).toBeTruthy());
    expect(calls).toContainEqual({ url: '/api/notifications/n1/read', method: 'PATCH' });
    expect(screen.queryByRole('button', { name: /Marcar como lida/ })).toBeNull();
  });

  it('erro ao marcar como lida aparece em role="alert" e mantém a contagem', async () => {
    mockFetch({ notifications: [N()], unreadCount: 1 }, { patchOk: false });
    render(<NotificationsDrawer />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notificações, 1 não lida' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como lida: Etapa iniciada' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível marcar');
    expect(screen.getByRole('button', { name: 'Notificações, 1 não lida' })).toBeTruthy();
  });

  it('falha de e-mail só aparece quando o campo vem na resposta', async () => {
    mockFetch({ notifications: [N({ id: 'a', title: 'Com falha', emailStatus: 'FALHOU' }), N({ id: 'b', title: 'Sem campo' })], unreadCount: 2 });
    render(<NotificationsDrawer />);
    fireEvent.click(await screen.findByRole('button', { name: /Notificações/ }));
    await screen.findByText('Com falha');
    expect(screen.getAllByText('Falha no envio do e-mail desta notificação.')).toHaveLength(1);
  });

  it('lista vazia e erro de carregamento têm estados próprios', async () => {
    mockFetch({ notifications: [], unreadCount: 0 });
    render(<NotificationsDrawer />);
    fireEvent.click(await screen.findByRole('button', { name: /Notificações/ }));
    expect(await screen.findByText('Nenhuma notificação')).toBeTruthy();
    cleanup();

    mockFetch({ notifications: [], unreadCount: 0 }, { listOk: false });
    render(<NotificationsDrawer />);
    fireEvent.click(screen.getByRole('button', { name: /Notificações/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
  });
});
