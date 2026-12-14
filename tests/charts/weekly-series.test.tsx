// @vitest-environment jsdom
/**
 * home-paineis-demo 2.7 (R3.3, R5.1, R5.2, R5.4, R5.5): WeeklySeries escreve o número de cada semana em texto, tem
 * tabela equivalente `sr-only`, é sempre "No período: …", rola dentro do próprio contêiner e tem estado vazio.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));
import { WeeklySeries } from '@/components/charts/WeeklySeries';

afterEach(() => cleanup());

const WEEKS = [
  { weekStart: '2026-09-11', count: 2 },
  { weekStart: '2026-09-18', count: 0 },
  { weekStart: '2026-09-25', count: 1, href: '/pipe' },
];

describe('WeeklySeries', () => {
  it('número e início da semana em texto em cada coluna, altura proporcional', () => {
    render(<WeeklySeries title="Ganhos por semana" periodLabel="Últimos 30 dias" weeks={WEEKS} />);
    const group = screen.getByRole('group', { name: 'Ganhos por semana' });
    const cols = within(group).getAllByRole('listitem');
    expect(cols.map((c) => c.textContent)).toEqual(['211/09', '018/09', '125/09']);
    const heights = cols.map((c) => (c.querySelector('[aria-hidden="true"] > div') as HTMLElement).style.height);
    expect(heights).toEqual(['100%', '0%', '50%']);
  });

  it('rolagem interna própria e focável (nunca a da página)', () => {
    render(<WeeklySeries title="Ganhos" periodLabel="Últimos 90 dias" weeks={WEEKS} />);
    const group = screen.getByRole('group', { name: 'Ganhos' });
    expect(group.className).toContain('overflow-x-auto');
    expect(group.className).toContain('max-w-full');
    expect(group.getAttribute('tabindex')).toBe('0');
  });

  it('tabela sr-only com legenda e o escopo "No período"', () => {
    render(<WeeklySeries title="Ganhos" periodLabel="Últimos 30 dias" weeks={WEEKS} valueHeader="Ganhos" />);
    expect(screen.getByText('No período: Últimos 30 dias')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Ganhos. No período: Últimos 30 dias' });
    // sr-only no contêiner, não na <table>: a tabela ignora width: 1px e alargava a página no celular (T3.3).
    expect(table.className).not.toContain('sr-only');
    expect(table.parentElement!.className).toContain('sr-only');
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows).toEqual(['Semana de 11/09/20262', 'Semana de 18/09/20260', 'Semana de 25/09/20261']);
  });

  it('semana com href vira link', () => {
    render(<WeeklySeries title="Ganhos" periodLabel="Últimos 30 dias" weeks={WEEKS} />);
    expect(screen.getByRole('link', { name: '25/09' }).getAttribute('href')).toBe('/pipe');
  });

  it('sem semanas mostra a mensagem de vazio', () => {
    render(<WeeklySeries title="Ganhos" periodLabel="Últimos 7 dias" weeks={[]} emptyMessage="Sem ganhos no período" />);
    expect(screen.getByText('Sem ganhos no período')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
