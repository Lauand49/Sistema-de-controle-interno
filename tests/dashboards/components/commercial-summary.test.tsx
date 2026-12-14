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

  it('sem indicadores na resposta mostra o aviso de indisponibilidade (role alert)', () => {
    render(<CommercialSummary metrics={undefined} />);
    expect(screen.getByRole('alert').textContent).toContain('não estão disponíveis');
  });
});
