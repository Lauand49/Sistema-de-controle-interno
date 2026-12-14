// @vitest-environment jsdom
/**
 * home-paineis-demo 2.7 (R5.1, R5.2, R5.5): BarChart escreve o valor de cada barra em texto, tem tabela equivalente
 * `sr-only` com legenda, rótulo de escopo em texto, estado vazio e links focáveis quando o item tem `href`.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));
import { BarChart } from '@/components/charts/BarChart';

afterEach(() => cleanup());

const ITEMS = [
  { label: 'Contato', value: 1234 },
  { label: 'Proposta', value: 0 },
  { label: 'Atrasado', value: 617, tone: 'danger' as const, href: '/projetos' },
];

describe('BarChart', () => {
  it('cada barra tem rótulo e número em texto visível, com largura proporcional', () => {
    render(<BarChart title="Cards por fase" scope="ATUAL" items={ITEMS} />);
    const list = screen.getByRole('list', { name: 'Cards por fase' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Contato1.234', 'Proposta0', 'Atrasado617']);
    const widths = items.map((li) => (li.querySelector('[aria-hidden="true"] > div') as HTMLElement).style.width);
    expect(widths).toEqual(['100%', '0%', '50%']);
    // Destaque não depende só da cor: vem com ícone.
    expect(items[2].querySelector('svg')).toBeTruthy();
    expect(items[0].querySelector('svg')).toBeNull();
  });

  it('tem tabela equivalente sr-only com legenda (título + escopo) e uma linha por item', () => {
    render(<BarChart title="Leads por status" scope="ATUAL" items={ITEMS} itemHeader="Status" valueHeader="Leads" />);
    const table = screen.getByRole('table', { name: 'Leads por status. Situação atual' });
    // sr-only no contêiner, não na <table>: a tabela ignora width: 1px e alargava a página no celular (T3.3).
    expect(table.className).not.toContain('sr-only');
    expect(table.parentElement!.className).toContain('sr-only');
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Status', 'Leads']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(['Contato1.234', 'Proposta0', 'Atrasado617']);
  });

  it('rótulo de escopo em texto: "Situação atual" ou "No período: <período>"', () => {
    render(<BarChart title="A" scope="ATUAL" items={ITEMS} />);
    expect(screen.getByText('Situação atual')).toBeTruthy();
    cleanup();
    render(<BarChart title="B" scope="PERIODO" periodLabel="Últimos 30 dias" items={ITEMS} />);
    expect(screen.getByText('No período: Últimos 30 dias')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'B. No período: Últimos 30 dias' })).toBeTruthy();
  });

  it('item com href vira link focável; sem href, texto simples', () => {
    render(<BarChart title="Projetos" scope="ATUAL" items={ITEMS} />);
    const links = screen.getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Atrasado', '/projetos']]);
    expect(links[0].className).toContain('focus-visible:ring-2');
  });

  it('sem itens mostra a mensagem de vazio, mantém título e escopo, e não desenha tabela', () => {
    render(<BarChart title="Funil" scope="ATUAL" items={[]} emptyMessage="Nenhuma fase neste funil" />);
    expect(screen.getByText('Nenhuma fase neste funil')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Funil' })).toBeTruthy();
    expect(screen.getByText('Situação atual')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('hideTitle esconde o título visível, mas a lista e a tabela continuam nomeadas', () => {
    render(<BarChart title="Cards por fase: Vendas" hideTitle ordered scope="ATUAL" items={ITEMS} />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByRole('list', { name: 'Cards por fase: Vendas' }).tagName).toBe('OL');
    expect(screen.getByRole('table', { name: 'Cards por fase: Vendas. Situação atual' })).toBeTruthy();
  });
});
