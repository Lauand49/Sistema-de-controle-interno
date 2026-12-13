// @vitest-environment jsdom
/** Kanban: dryRun só para frente; Card em GANHO arrastado para trás abre a Reabertura; marca "Cancelado" (R2.1, R2.6, R12.14). */
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideKanbanDrop } from '@/lib/commercial/kanban-move';

const dnd = vi.hoisted(() => ({ onDragEnd: null as null | ((event: any) => Promise<void>) }));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/components/modals/ClosedDealContractModal', () => ({ ClosedDealContractModal: () => null }));
vi.mock('@/components/modals/PhaseTransitionModal', () => ({ PhaseTransitionModal: ({ targetPhase }: any) => <div data-testid="gate">Janela para {targetPhase.name}</div> }));
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@dnd-kit/core')>();
  return {
    ...original,
    DndContext: ({ children, onDragEnd }: any) => {
      dnd.onDragEnd = onDragEnd;
      return <div>{children}</div>;
    },
  };
});

import { KanbanBoard } from '@/components/kanban/KanbanBoard';
import { KanbanCard } from '@/components/kanban/KanbanCard';

const STAGES = [
  { name: 'Reunião marcada', stageType: 'REUNIAO_MARCADA', isFinal: false },
  { name: 'Diagnóstico', stageType: 'RD', isFinal: false },
  { name: 'Proposta', stageType: 'RP', isFinal: false },
  { name: 'Etapa livre', stageType: 'NAO_CLASSIFICADA', isFinal: false },
  { name: 'Ganho', stageType: 'GANHO', isFinal: true },
  { name: 'Perdido', stageType: 'PERDIDO', isFinal: true },
];
const makeCard = (id: string, phaseId: string, extra: Record<string, unknown> = {}) => ({ id, title: `Card ${id}`, phaseId, order: 0, values: [], activities: [], ...extra }) as any;
const pipe: any = {
  id: 'p1', name: 'Funil', department: 'NEGOCIOS',
  phases: STAGES.map((stage, index) => ({
    id: `ph${index}`, pipeId: 'p1', order: index, fields: [], ...stage,
    cards: index === 1 ? [makeCard('d1', 'ph1')] : index === 4 ? [makeCard('w1', 'ph4'), makeCard('w2', 'ph4', { cancelledAt: '2026-03-01T10:00:00Z' })] : [],
  })),
};

const calls: { url: string; body: any }[] = [];
let respond: (url: string, body: any) => Response;
const drop = async (cardId: string, overPhaseIndex: number) => {
  await act(async () => {
    await dnd.onDragEnd!({ active: { id: cardId }, over: { id: `ph${overPhaseIndex}`, data: { current: { phase: pipe.phases[overPhaseIndex] } } } });
  });
};

beforeEach(() => {
  calls.length = 0;
  respond = () => new Response(JSON.stringify({ ready: true }), { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), body });
    return respond(String(url), body);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('decideKanbanDrop', () => {
  const phase = (order: number, over: Record<string, unknown> = {}) => ({ id: `p${order}`, order, isFinal: false, stageType: 'OUTRA', ...over });
  it('cobre cada ação', () => {
    expect(decideKanbanDrop(phase(1), phase(1))).toBe('IGNORE');
    expect(decideKanbanDrop(phase(4, { stageType: 'GANHO', isFinal: true }), phase(1))).toBe('REOPEN');
    expect(decideKanbanDrop(phase(1), phase(4, { isFinal: true }))).toBe('OPEN_GATE');
    expect(decideKanbanDrop(phase(1), phase(2))).toBe('DRY_RUN');
    expect(decideKanbanDrop(phase(2), phase(1))).toBe('MOVE_DIRECT');
  });
});

describe('KanbanBoard: movimentos', () => {
  it('para frente consulta dryRun antes de mover; pronto, faz o PATCH sem dryRun', async () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    respond = (_url, body) => new Response(JSON.stringify(body.dryRun ? { ready: true } : { id: 'd1' }), { status: 200 });
    await drop('d1', 2);
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0].body).toEqual({ targetPhaseId: 'ph2', dryRun: true });
    expect(calls[1].body).toEqual({ targetPhaseId: 'ph2' });
    expect(screen.queryByTestId('gate')).toBeNull();
  });

  it('para frente com requisitos pendentes abre a janela e não move', async () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    respond = () => new Response(JSON.stringify({ ready: false }), { status: 200 });
    await drop('d1', 2);
    expect(await screen.findByTestId('gate')).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(calls[0].body.dryRun).toBe(true);
  });

  it('para trás move direto, sem dryRun e sem pedir campos novos', async () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    respond = () => new Response(JSON.stringify({ id: 'd1' }), { status: 200 });
    await drop('d1', 0);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ targetPhaseId: 'ph0' });
    expect(screen.queryByTestId('gate')).toBeNull();
  });

  it('Etapa final abre a janela de conclusão sem consultar nem mover', async () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    await drop('d1', 4);
    expect(await screen.findByTestId('gate')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('Card em GANHO arrastado para trás abre a Reabertura (justificativa) e não move nem consulta', async () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    await drop('w1', 1);
    expect(await screen.findByText('Reabrir o Card')).toBeTruthy();
    expect(screen.getByText('Justificativa obrigatória')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Diagnóstico' })).toBeTruthy();
    expect(calls).toHaveLength(0);
    expect(screen.queryByTestId('gate')).toBeNull();
  });

  it('Reabertura arrastada para Etapa sem classificação no fluxo comercial deixa a opção desabilitada', async () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    await drop('w1', 3);
    const option = (await screen.findByRole('option', { name: /Etapa livre/ })) as HTMLOptionElement;
    expect(option.disabled).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('soltar na mesma Etapa (reordenar) não chama o servidor', async () => {
    render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    await drop('d1', 1);
    expect(calls).toHaveLength(0);
  });
});

describe('KanbanCard: marca de cancelado', () => {
  it('mostra "Cancelado" só quando há cancelledAt', () => {
    const { rerender } = render(<KanbanBoard pipe={pipe} users={[]} onRefresh={() => {}} />);
    expect(screen.getAllByText('Cancelado')).toHaveLength(1);
    rerender(<div />);
    cleanup();
    render(<KanbanCard card={makeCard('x', 'ph4')} onClick={() => {}} />);
    expect(screen.queryByText('Cancelado')).toBeNull();
  });
});
