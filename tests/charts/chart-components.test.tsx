// @vitest-environment jsdom
/**
 * Gráficos novos da área de análise (Etapa 12, tarefa 2.1): valor em texto, tabela equivalente dentro de um div
 * `sr-only`, rótulo de escopo, seleção por botão (aria-pressed), setas do teclado e estado vazio.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { GroupedColumns } from '@/components/charts/GroupedColumns';
import { StackedBars } from '@/components/charts/StackedBars';
import { LineSeries } from '@/components/charts/LineSeries';
import { DonutChart } from '@/components/charts/DonutChart';
import { DeadlineTimeline } from '@/components/charts/DeadlineTimeline';

afterEach(cleanup);

/** A tabela equivalente existe e o `sr-only` está no div, nunca na própria `<table>`. */
function expectSrTable(container: HTMLElement) {
  const table = container.querySelector('table');
  expect(table).not.toBeNull();
  expect(table!.className).not.toContain('sr-only');
  expect(table!.parentElement!.className).toContain('sr-only');
}

const SERIES = [
  { key: 'propostas', label: 'Propostas', tone: 1 as const },
  { key: 'ganhos', label: 'Ganhos', tone: 2 as const },
  { key: 'perdas', label: 'Perdas', tone: 3 as const },
];
const BUCKETS = [
  { key: '2026-03-01', label: '01/03', values: { propostas: 3, ganhos: 1, perdas: 0 } },
  { key: '2026-03-08', label: '08/03', values: { propostas: 0, ganhos: 0, perdas: 0 } },
];

describe('GroupedColumns', () => {
  it('escreve cada valor, mostra o escopo, a legenda e a tabela; semana sem eventos vale 0', () => {
    const { container } = render(<GroupedColumns title="Propostas, ganhos e perdas" scope="PERIODO" periodLabel="30 dias" buckets={BUCKETS} series={SERIES} />);
    expect(screen.getByText('No período: 30 dias')).toBeTruthy();
    expect(screen.getByLabelText('Propostas, 01/03: 3')).toBeTruthy();
    expect(screen.getByLabelText('Perdas, 08/03: 0')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Legenda' }).textContent).toContain('Ganhos');
    expectSrTable(container);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
  });
  it('cada coluna é um botão: seleciona série+bucket, o rótulo seleciona o grupo, aria-pressed acompanha', () => {
    const onSelect = vi.fn();
    const { rerender } = render(<GroupedColumns title="G" scope="PERIODO" buckets={BUCKETS} series={SERIES} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ganhos, 01/03: 1' }));
    expect(onSelect).toHaveBeenLastCalledWith({ serie: 'ganhos', bucket: '2026-03-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Todas as séries, 08/03' }));
    expect(onSelect).toHaveBeenLastCalledWith({ bucket: '2026-03-08' });
    rerender(<GroupedColumns title="G" scope="PERIODO" buckets={BUCKETS} series={SERIES} onSelect={onSelect} selected={{ serie: 'ganhos', bucket: '2026-03-01' }} />);
    expect(screen.getByRole('button', { name: 'Ganhos, 01/03: 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Perdas, 01/03: 0' }).getAttribute('aria-pressed')).toBe('false');
  });
  it('as setas movem o foco entre as colunas', () => {
    render(<GroupedColumns title="G" scope="PERIODO" buckets={BUCKETS} series={SERIES} onSelect={() => {}} />);
    const first = screen.getByRole('button', { name: 'Propostas, 01/03: 3' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ganhos, 01/03: 1' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(first);
  });
  it('sem buckets mostra o texto de vazio', () => {
    render(<GroupedColumns title="G" scope="PERIODO" buckets={[]} series={SERIES} emptyMessage="Sem dados" />);
    expect(screen.getByText('Sem dados')).toBeTruthy();
  });
});

describe('StackedBars', () => {
  const rows = [
    { key: 'TEC', label: 'Tecnologia', values: { noPrazo: 4, atrasadas: 2 } },
    { key: 'DADOS', label: 'Dados', values: { noPrazo: 0, atrasadas: 1 } },
  ];
  const segments = [
    { key: 'noPrazo', label: 'No prazo', tone: 1 as const },
    { key: 'atrasadas', label: 'Atrasadas', tone: 'danger' as const },
  ];
  it('mostra total e valores em texto, tabela e escopo "Situação atual"', () => {
    const { container } = render(<StackedBars title="Etapas por setor" scope="ATUAL" rows={rows} segments={segments} />);
    expect(screen.getByText('Situação atual')).toBeTruthy();
    expect(screen.getByText(/4 no prazo, 2 atrasadas/)).toBeTruthy();
    expectSrTable(container);
  });
  it('segmentos com valor são botões; segmento zerado não aparece; seleção devolve setor e situação', () => {
    const onSelect = vi.fn();
    render(<StackedBars title="Etapas por setor" scope="ATUAL" rows={rows} segments={segments} onSelect={onSelect} selected={{ setor: 'DADOS', situacao: 'atrasadas' }} />);
    expect(screen.queryByRole('button', { name: 'Dados, No prazo: 0' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tecnologia, Atrasadas: 2' }));
    expect(onSelect).toHaveBeenLastCalledWith({ setor: 'TEC', situacao: 'atrasadas' });
    fireEvent.click(screen.getByRole('button', { name: 'Dados' }));
    expect(onSelect).toHaveBeenLastCalledWith({ setor: 'DADOS' });
    expect(screen.getByRole('button', { name: 'Dados, Atrasadas: 1' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('vazio', () => {
    render(<StackedBars title="E" scope="ATUAL" rows={[]} segments={segments} emptyMessage="Nenhuma etapa ativa" />);
    expect(screen.getByText('Nenhuma etapa ativa')).toBeTruthy();
  });
});

describe('LineSeries', () => {
  const points = [
    { key: 'a', label: '01/03', value: 2 },
    { key: 'b', label: '08/03', value: 0 },
    { key: 'c', label: '15/03', value: 5 },
  ];
  it('rotula cada ponto em texto e traz a tabela', () => {
    const { container } = render(<LineSeries title="Entregas" scope="PERIODO" periodLabel="Últimos 30 dias" points={points} />);
    // O valor aparece no ponto (visível) e na tabela equivalente.
    expect(screen.getAllByText('5')).toHaveLength(2);
    expect(screen.getAllByText('08/03')).toHaveLength(2);
    expectSrTable(container);
  });
  it('pontos selecionáveis', () => {
    const onSelect = vi.fn();
    render(<LineSeries title="Entregas" scope="PERIODO" points={points} onSelect={onSelect} selectedKey="c" />);
    fireEvent.click(screen.getByRole('button', { name: '08/03: 0' }));
    expect(onSelect).toHaveBeenCalledWith('b');
    expect(screen.getByRole('button', { name: '15/03: 5' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('vazio', () => {
    render(<LineSeries title="E" scope="PERIODO" points={[]} emptyMessage="Nenhuma entrega" />);
    expect(screen.getByText('Nenhuma entrega')).toBeTruthy();
  });
});

describe('DonutChart', () => {
  const items = [
    { key: 'em_andamento', label: 'Em andamento', value: 6, tone: 1 as const },
    { key: 'atrasado', label: 'Atrasado', value: 2, tone: 'danger' as const },
    { key: 'concluido', label: 'Concluído', value: 2, tone: 2 as const },
  ];
  it('legenda com valor e percentual, total no centro e tabela', () => {
    const { container } = render(<DonutChart title="Projetos por status" scope="ATUAL" items={items} />);
    const legend = screen.getByRole('list', { name: 'Projetos por status' });
    expect(within(legend).getByText('60%')).toBeTruthy();
    expect(within(legend).getAllByText('20%')).toHaveLength(2);
    expect(screen.getByText('10')).toBeTruthy();
    expectSrTable(container);
  });
  it('itens selecionáveis', () => {
    const onSelect = vi.fn();
    render(<DonutChart title="D" scope="ATUAL" items={items} onSelect={onSelect} selectedKey="atrasado" />);
    fireEvent.click(screen.getByRole('button', { name: 'Concluído: 2 (20%)' }));
    expect(onSelect).toHaveBeenCalledWith('concluido');
    expect(screen.getByRole('button', { name: 'Atrasado: 2 (20%)' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('total zero mostra o texto de vazio', () => {
    render(<DonutChart title="D" scope="ATUAL" items={items.map((i) => ({ ...i, value: 0 }))} emptyMessage="Nenhum projeto" />);
    expect(screen.getByText('Nenhum projeto')).toBeTruthy();
  });
});

describe('DeadlineTimeline', () => {
  const groups = [
    { key: 'atrasado', label: 'Atrasados', count: 3, tone: 'danger' as const },
    { key: 'hoje', label: 'Vencem hoje', count: 1 },
    { key: '7d', label: 'Em até 7 dias', count: 0 },
    { key: '30d', label: 'De 8 a 30 dias', count: 4 },
    { key: 'depois', label: 'Depois de 30 dias', count: 0 },
  ];
  it('mostra contagem e rótulo de cada grupo, escopo e tabela', () => {
    const { container } = render(<DeadlineTimeline title="Próximos vencimentos" groups={groups} />);
    expect(screen.getByText('Situação atual')).toBeTruthy();
    expect(screen.getAllByText('Atrasados')).toHaveLength(2);
    expect(screen.getAllByText('4')).toHaveLength(2);
    expectSrTable(container);
  });
  it('grupos selecionáveis', () => {
    const onSelect = vi.fn();
    render(<DeadlineTimeline title="T" groups={groups} onSelect={onSelect} selectedKey="hoje" />);
    fireEvent.click(screen.getByRole('button', { name: 'Atrasados: 3' }));
    expect(onSelect).toHaveBeenCalledWith('atrasado');
    expect(screen.getByRole('button', { name: 'Vencem hoje: 1' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('sem nenhum projeto mostra o texto de vazio', () => {
    render(<DeadlineTimeline title="T" groups={groups.map((g) => ({ ...g, count: 0 }))} emptyMessage="Nenhum prazo" />);
    expect(screen.getByText('Nenhum prazo')).toBeTruthy();
  });
});
