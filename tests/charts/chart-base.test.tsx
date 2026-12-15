// @vitest-environment jsdom
/**
 * paineis-analise 4.1 (R8.1, R8.8, R8.10): valor visível sem interação, rótulo no pico, eixo inteiro, todos zero, foco.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));
import { niceIntegerTicks } from '@/components/charts/chart-kit';
import { ChartFrame } from '@/components/charts/ChartFrame';
import { ColumnChart } from '@/components/charts/ColumnChart';
import { HorizontalBars } from '@/components/charts/HorizontalBars';
import { GroupedColumns } from '@/components/charts/GroupedColumns';
import { PairedBars } from '@/components/charts/PairedBars';
import { CounterStrip } from '@/components/charts/CounterStrip';

afterEach(() => cleanup());

describe('niceIntegerTicks', () => {
  it('3 a 5 linhas, passo inteiro, topo acima do maior valor', () => {
    for (let m = 0; m <= 5000; m += m < 60 ? 1 : 37) {
      const { ticks, max, step } = niceIntegerTicks(m);
      expect(ticks.length).toBeGreaterThanOrEqual(3);
      expect(ticks.length).toBeLessThanOrEqual(5);
      expect(ticks.every((t) => Number.isInteger(t))).toBe(true);
      expect(Number.isInteger(step)).toBe(true);
      expect(ticks[0]).toBe(0);
      expect(ticks[ticks.length - 1]).toBe(max);
      expect(max).toBeGreaterThan(m);
    }
  });
  it('todos zero e exemplos', () => {
    expect(niceIntegerTicks(0).ticks).toEqual([0, 1, 2]);
    expect(niceIntegerTicks(1).ticks).toEqual([0, 1, 2]);
    expect(niceIntegerTicks(4).ticks).toEqual([0, 2, 4, 6]);
  });
});

const COLS = [
  { key: 'a', label: '01/06', value: 0 },
  { key: 'b', label: '08/06', value: 7 },
  { key: 'c', label: '15/06', value: 3, context: '15/06 a 21/06' },
];

describe('ColumnChart', () => {
  it('mostra o valor acima de toda coluna positiva, inclusive a mais alta, sem interação; zero fica sem coluna', () => {
    const { container } = render(<ColumnChart items={COLS} ariaLabel="Entregas" />);
    const group = screen.getByRole('group', { name: 'Entregas' });
    expect(within(group).getByText('7')).toBeTruthy();
    expect(within(group).getByText('3')).toBeTruthy();
    // o intervalo zero mantém a data no eixo, sem valor nem coluna
    expect(within(group).getAllByText('01/06').length).toBe(1);
    expect(container.querySelectorAll('.bg-primary').length).toBe(2);
    // eixo inteiro desde zero: 0, 2, 4, 6, 8 (pico 7)
    expect(['0', '2', '4', '6', '8'].every((t) => within(group).getAllByText(t).length >= 1)).toBe(true);
  });
  it('pico: a coluna mais alta nunca chega a 100% da área (sobra espaço para o rótulo)', () => {
    const { container } = render(<ColumnChart items={[{ key: 'x', label: 'a', value: 8 }]} ariaLabel="g" />);
    const col = container.querySelector('li span[style]') as HTMLElement;
    expect(parseFloat(col.style.height)).toBeLessThan(100);
  });
  it('todos zero: sem colunas, eixo 0-2 e datas mantidas', () => {
    const { container } = render(<ColumnChart items={COLS.map((c) => ({ ...c, value: 0 }))} ariaLabel="g" />);
    expect(container.querySelectorAll('.bg-primary').length).toBe(0);
    expect(screen.getAllByText('15/06').length).toBe(1);
  });
  it('clicável: só colunas positivas viram botão focável', () => {
    const onSelect = vi.fn();
    render(<ColumnChart items={COLS} ariaLabel="g" onSelect={onSelect} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBe(2);
    fireEvent.click(buttons[0]);
    expect(onSelect).toHaveBeenCalledWith(COLS[1]);
    expect(buttons[0].className).toContain('focus-visible:ring-2');
  });
});

describe('ChartFrame', () => {
  const table = { headers: ['Intervalo', 'Entregas'], rows: [{ key: 'b', cells: ['08/06', 7] }] };
  it('mostra título, subtítulo e total sem interação; "Ver dados" abre a tabela e devolve o foco ao fechar', () => {
    render(
      <ChartFrame title="Entregas por período" scope="PERIODO" periodLabel="Últimos 30 dias" total={{ value: 10, label: 'entregas no período' }} dataTable={table}>
        <p>grafico</p>
      </ChartFrame>,
    );
    expect(screen.getByRole('heading', { name: 'Entregas por período' })).toBeTruthy();
    expect(screen.getByText('No período: Últimos 30 dias')).toBeTruthy();
    expect(screen.getByText('10').className).toContain('text-3xl');
    const btn = screen.getByRole('button', { name: 'Ver dados' });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(btn);
    const region = screen.getByRole('region', { name: 'Dados de Entregas por período' });
    expect(within(region).getByText('08/06')).toBeTruthy();
    expect(within(region).getByText('7')).toBeTruthy();
    expect(document.activeElement).toBe(region);
    fireEvent.click(within(region).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('region', { name: 'Dados de Entregas por período' })).toBeNull();
    expect(document.activeElement).toBe(btn);
  });
  it('Escape fecha e devolve o foco', () => {
    render(
      <ChartFrame title="T" scope="ATUAL" dataTable={table}>
        <p>x</p>
      </ChartFrame>,
    );
    const btn = screen.getByRole('button', { name: 'Ver dados' });
    fireEvent.click(btn);
    fireEvent.keyDown(screen.getByRole('region', { name: 'Dados de T' }), { key: 'Escape' });
    expect(document.activeElement).toBe(btn);
    expect(screen.getByText('Situação atual')).toBeTruthy();
  });
});

describe('HorizontalBars', () => {
  it('escala comum, ordem dada, valor à direita e destaque', () => {
    const { container } = render(
      <HorizontalBars
        ariaLabel="Situação"
        items={[
          { key: 'a', label: 'Em andamento com nome bem longo', value: 10 },
          { key: 'b', label: 'Atrasados', value: 5, highlight: true },
          { key: 'c', label: 'Zero', value: 0 },
        ]}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Situação' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Em andamento com nome bem longo10', 'Atrasados5', 'Zero0']);
    const widths = Array.from(container.querySelectorAll('[aria-hidden="true"] > span')).map((e) => (e as HTMLElement).style.width);
    expect(widths).toEqual(['100%', '50%']);
    expect(container.querySelectorAll('.bg-danger').length).toBe(1);
  });

  it('nome completo sem truncar e barra abaixo do nome no celular (T4.5)', () => {
    const { container } = render(
      <HorizontalBars ariaLabel="Resp" items={[{ key: 'a', label: '[DEMO] Assessor de Negócios 1', value: 8 }]} />,
    );
    expect(container.querySelector('.line-clamp-2')).toBeNull();
    const row = container.querySelector('li > div > span') as HTMLElement;
    expect(row.className).toContain('grid-cols-[minmax(0,1fr)_auto]');
    expect(row.className).toContain('sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]');
    expect((container.querySelector('[aria-hidden="true"]') as HTMLElement).className).toContain('col-span-2');
  });
});

describe('PairedBars', () => {
  it('mesma escala em todos os grupos, valores visíveis e clique por grupo e série', () => {
    const onSelect = vi.fn();
    const groups = [
      { key: 'x', label: 'Setor X', onTime: 8, late: 2 },
      { key: 'y', label: 'Setor Y', onTime: 4, late: 0 },
    ];
    const { container } = render(<PairedBars groups={groups} ariaLabel="Etapas" onSelect={onSelect} />);
    const widths = Array.from(container.querySelectorAll('[aria-hidden="true"] > span')).map((e) => (e as HTMLElement).style.width);
    expect(widths).toEqual(['100%', '25%', '50%']);
    fireEvent.click(screen.getByRole('button', { name: 'Setor X, Atrasadas: 2' }));
    expect(onSelect).toHaveBeenCalledWith(groups[0], 'late');
    expect(screen.queryByRole('button', { name: /Setor Y, Atrasadas/ })).toBeNull();
  });
});

describe('CounterStrip', () => {
  it('mantém a ordem e cada contador pode ser link ou botão', () => {
    const onSelect = vi.fn();
    render(
      <CounterStrip
        ariaLabel="Vencimentos"
        items={[
          { key: 'a', label: 'Atrasados', value: 3, danger: true, href: '/x' },
          { key: 'b', label: 'Hoje', value: 0, onSelect },
          { key: 'c', label: 'Depois de 30 dias', value: 1200 },
        ]}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Vencimentos' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['3Atrasados', '0Hoje', '1.200Depois de 30 dias']);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/x');
    fireEvent.click(screen.getByRole('button'));
    expect(onSelect).toHaveBeenCalled();
  });
});

describe('GroupedColumns no celular de 360 px (T4.5)', () => {
  it('cinco semanas de 30 dias cabem sem rolagem interna (largura mínima ≤ 258 px)', () => {
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as any;
    const buckets = ['15/11', '22/11', '29/11', '06/12', '13/12'].map((label, i) => ({ key: String(i), label, values: { a: i } }));
    const { container } = render(<GroupedColumns ariaLabel="g" buckets={buckets} series={[{ key: 'a', label: 'A', tone: 'primary' }]} />);
    const inner = container.querySelector('[role="group"] > div') as HTMLElement;
    expect(parseInt(inner.style.minWidth, 10)).toBeLessThanOrEqual(258);
  });
});
