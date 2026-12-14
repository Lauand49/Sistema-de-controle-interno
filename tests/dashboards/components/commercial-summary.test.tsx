// @vitest-environment jsdom
/**
 * Tarefa 8.7: CommercialSummary mostra os indicadores, o estado vazio e o aviso de indisponibilidade, e deixa claro
 * que ganho comercial não é faturamento nem projeto concluído (Req. 15.1, 15.10).
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CommercialSummary } from '@/components/dashboards/CommercialSummary';

afterEach(() => cleanup());

describe('CommercialSummary', () => {
  it('mostra cada indicador com rótulo e número, revertidos por tipo e propostas em aberto "agora"', () => {
    render(<CommercialSummary metrics={{ wins: 3, reopened: 2, cancelled: 1, lost: 4, proposalsCompleted: 5, proposalsOpenNow: 1234 }} />);
    const pairs: [RegExp, string][] = [
      [/^Ganhos no período/, '3'],
      [/^Reaberturas no período/, '2'],
      [/^Cancelamentos comerciais no período/, '1'],
      [/^Perdidos no período/, '4'],
      [/^Propostas concluídas no período/, '5'],
      [/^Propostas em aberto agora/, '1.234'],
    ];
    for (const [label, value] of pairs) {
      const term = screen.getByText(label);
      expect(term.closest('div')!.textContent).toContain(value);
    }
    expect(screen.getByText(/não é faturamento recebido nem projeto concluído/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/R\$/);
  });

  it('tudo zerado mostra o estado vazio, mantendo o aviso', () => {
    render(<CommercialSummary metrics={{ wins: 0, reopened: 0, cancelled: 0, lost: 0, proposalsCompleted: 0, proposalsOpenNow: 0 }} />);
    expect(screen.getByText(/Nenhum evento comercial no período/)).toBeTruthy();
    expect(screen.queryByRole('term')).toBeNull();
    expect(screen.getByText(/não é faturamento recebido/)).toBeTruthy();
  });

  const M = { wins: 3, reopened: 0, cancelled: 0, lost: 0, proposalsCompleted: 0, proposalsOpenNow: 0 };

  it('mostra a série semanal de ganhos como Atividade no período, com número e tabela', () => {
    const wonSeries = [
      { weekStart: '2026-09-11', count: 2 },
      { weekStart: '2026-09-18', count: 1 },
    ];
    render(<CommercialSummary metrics={{ ...M, wonSeries }} periodo="30d" />);
    expect(screen.getByRole('heading', { level: 3, name: 'Ganhos comerciais por semana' })).toBeTruthy();
    expect(screen.getByText('No período: Últimos 30 dias')).toBeTruthy();
    expect(screen.getByRole('table', { name: /Ganhos comerciais por semana\. No período/ })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Ganhos comerciais por semana' }).textContent).toContain('11/09');
  });

  it('período "tudo" omite a série e explica em texto', () => {
    render(<CommercialSummary metrics={{ ...M, wonSeries: null }} periodo="tudo" />);
    expect(screen.getByText('Escolha 7, 30 ou 90 dias para ver os ganhos por semana')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Ganhos comerciais por semana' })).toBeNull();
  });

  it('sem ganhos no período omite a série e explica em texto', () => {
    render(<CommercialSummary metrics={{ ...M, wins: 0, lost: 1, wonSeries: null }} periodo="7d" />);
    expect(screen.getByText('Sem ganhos no período')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Ganhos comerciais por semana' })).toBeNull();
  });

  it('sem indicadores na resposta mostra o aviso de indisponibilidade (role alert)', () => {
    render(<CommercialSummary metrics={undefined} />);
    expect(screen.getByRole('alert').textContent).toContain('não estão disponíveis');
  });
});
