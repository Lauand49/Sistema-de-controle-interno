// @vitest-environment jsdom
/** /pipe?openCard=<id>: mostra o funil que contém o card, destaca o card e avisa quando ele não existe/não é acessível. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const w = vi.hoisted(() => ({ openCard: 'c-b' as string | null, board: vi.fn() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => ({ get: (k: string) => (k === 'openCard' ? w.openCard : null) }) }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO', globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, sectors: [] } }) }));
vi.mock('@/components/navigation/SciTecNavbar', () => ({ SciTecNavbar: () => <nav aria-label="Navegação principal" /> }));
vi.mock('@/components/modals/CreateCardModal', () => ({ CreateCardModal: () => null }));
vi.mock('@/components/kanban/KanbanBoard', () => ({
  KanbanBoard: (p: any) => {
    w.board(p);
    return <div data-testid="board">{p.pipe.name}</div>;
  },
}));

import DashboardPage from '@/app/pipe/page';

const pipe = (id: string, name: string, cardId: string) => ({
  id, name, department: 'NEGOCIOS',
  phases: [{ id: `${id}-ph`, name: 'Fase', order: 0, fields: [], cards: [{ id: cardId, title: 'Card', values: [], activities: [] }] }],
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  w.board.mockClear();
});

function stub() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    new Response(JSON.stringify(String(url).startsWith('/api/pipes') ? [pipe('p-a', 'Funil A', 'c-a'), pipe('p-b', 'Funil B', 'c-b')] : []), { status: 200 }),
  ));
}

describe('/pipe?openCard', () => {
  it('abre o funil que contém o card (não o primeiro) e passa o id para destacar', async () => {
    stub();
    w.openCard = 'c-b';
    render(<DashboardPage />);
    await waitFor(() => expect(screen.getByTestId('board').textContent).toBe('Funil B'));
    expect(w.board.mock.calls.at(-1)![0].highlightCardId).toBe('c-b');
    expect(screen.queryByText('Card não encontrado')).toBeNull();
  });

  it('card inexistente ou sem acesso: mensagem clara e o funil padrão continua disponível', async () => {
    stub();
    w.openCard = 'nao-existe';
    render(<DashboardPage />);
    expect(await screen.findByText('Card não encontrado')).toBeTruthy();
    expect(screen.getByTestId('board').textContent).toBe('Funil A');
  });

  it('sem ?openCard: comportamento de sempre, sem aviso', async () => {
    stub();
    w.openCard = null;
    render(<DashboardPage />);
    await waitFor(() => expect(screen.getByTestId('board').textContent).toBe('Funil A'));
    expect(screen.queryByText('Card não encontrado')).toBeNull();
  });
});

describe('links para o funil', () => {
  it('nenhum link usa "/?openCard" (a Home não lê o parâmetro) e "Abrir no Funil" abre /pipe em nova aba com rel seguro', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['app/tools/lead-sheet/page.tsx', 'app/tools/pricing/page.tsx']) {
      expect(readFileSync(f, 'utf8')).not.toContain('/?openCard');
    }
    const sheet = readFileSync('app/tools/lead-sheet/page.tsx', 'utf8');
    const i = sheet.indexOf('>\n                          Abrir no Funil');
    expect(i).toBeGreaterThan(0);
    const tag = sheet.slice(sheet.lastIndexOf('<ButtonLink', i), i);
    expect(tag).toContain('/pipe?openCard=');
    expect(tag).toContain('target="_blank"');
    expect(tag).toContain('rel="noopener noreferrer"');
  });
});
