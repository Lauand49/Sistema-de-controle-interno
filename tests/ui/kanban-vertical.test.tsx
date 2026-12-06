// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));

vi.mock('@/components/modals/ClosedDealContractModal', () => ({ ClosedDealContractModal: () => null }));

import { KanbanBoard } from '@/components/kanban/KanbanBoard';

afterEach(cleanup);

const NAMES = ['Reunião marcada', 'Diagnóstico', 'Proposta', 'Fechado/Ganho', 'Perdido'];
const card = (id: string, phaseId: string) => ({ id, title: `Card ${id}`, phaseId, order: 0, values: [], activities: [], priority: 'MEDIUM' }) as any;
const pipe: any = {
  id: 'p1',
  name: 'Funil de Vendas',
  department: 'NEGOCIOS',
  phases: NAMES.map((name, i) => ({
    id: `ph${i}`,
    name,
    order: i,
    color: '#6670c9',
    isFinal: i >= 3,
    fields: [],
    cards: i === 0 ? ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => card(id, 'ph0')) : [],
  })),
};

describe('Funil com fases empilhadas verticalmente', () => {
  it('mostra uma seção por fase, na ordem, todas em largura total (nunca lado a lado)', () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    const sections = NAMES.map((n) => screen.getByRole('region', { name: `Etapa ${n}` }));
    // ordem do documento = ordem das fases
    for (let i = 1; i < sections.length; i++) {
      expect(sections[i - 1].compareDocumentPosition(sections[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    for (const s of sections) {
      expect(s.className).toContain('w-full');
      expect(s.className).not.toMatch(/w-\[min\(26rem/);
    }
    // contêiner em coluna, sem rolagem horizontal entre fases
    const container = sections[0].parentElement!;
    expect(container.className).toContain('flex-col');
    expect(container.className).not.toContain('overflow-x-auto');
  });

  it('cada fase tem faixa horizontal própria de cards, nome, contagem e adicionar card', () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    const strip = screen.getByRole('region', { name: /Cards da etapa Reunião marcada/ });
    expect(strip.className).toContain('overflow-x-auto');
    expect(strip.className).toContain('overscroll-x-contain');
    expect(strip.className).toContain('flex'); // cards lado a lado
    expect(strip.textContent).toContain('Card a');
    expect(screen.getByRole('button', { name: 'Adicionar card na fase Proposta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Adicionar campo na fase Perdido' })).toBeTruthy();
    expect(screen.getByLabelText('6 cards')).toBeTruthy();
    // sem alternância de colunas lado a lado
    expect(screen.queryByText(/Dividir pela largura/)).toBeNull();
  });
});
