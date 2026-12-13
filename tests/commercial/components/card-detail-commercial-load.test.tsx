// @vitest-environment jsdom
/**
 * Tarefa 9.9: o detalhe do Card faz UMA consulta a GET /api/cards/[id]/commercial e a reaproveita no histórico,
 * nos botões de ação, no editor do plano e na janela de transição; cada ação recarrega o mesmo recurso.
 * Aqui o editor do plano é o real (os testes de tests/ui/card-detail-modal.test.tsx o substituem por um duplo).
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], org: { projectAuthority: true } } }) }));
import { CardDetailModal } from '@/components/modals/CardDetailModal';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const basePhase = { name: 'Etapa', order: 0, isFinal: false, fields: [], cards: [] };
const rp: any = { ...basePhase, id: 'rp', name: 'Proposta', order: 1, stageType: 'RP' };
const won: any = { ...basePhase, id: 'g', name: 'Ganho', order: 2, stageType: 'GANHO', isFinal: true };
const card = (phase: any, extra: object = {}): any => ({ id: 'c1', title: 'Projeto X', description: '', phaseId: phase.id, phase, assigneeId: null, values: [], activities: [], updatedAt: '2026-12-01T00:00:00.000Z', ...extra });
const commercial = (events: any[] = [], extra: object = {}) => ({ events, valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false, wonActive: false, ...extra });
const WON_EVENT = { id: 'bb', type: 'CLOSED_WON', occurredAt: '2026-12-02T12:00:00.000Z', actorName: 'Ana', fromPhase: null, toPhase: null, valueBefore: null, valueAfter: '900.00', justification: null };
const calls = (m: ReturnType<typeof vi.fn>, suffix: string) => m.mock.calls.filter(([u]) => String(u).endsWith(suffix));

function stub(opts: { events?: any[]; move?: object } = {}) {
  let planConfirmed = false;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith('/move')) return json({ dryRun: true, message: 'x', ready: false, isConclusion: true, requiredFields: [], optionalFields: [], attachment: { required: false, present: false }, diagnosticProgress: null, missingFields: planConfirmed ? [] : [{ id: '__commercial:confirmed-plan', name: 'confirmed-plan', label: 'Plano do projeto confirmado pela Diretoria de Projetos', type: 'TEXT', required: true }], ...opts.move });
    if (u.endsWith('/project-plan') && init?.method === 'PATCH') { planConfirmed = true; return json({ confirmed: true }); }
    if (u.endsWith('/project-plan')) return json({ plan: { confirmed: planConfirmed, generalDueDate: null, units: [{ unitCode: 'U1', order: 1, plannedSize: 1, dueDate: '2026-12-30', source: 'MANUAL' }] } });
    if (u === '/api/units') return json([{ code: 'U1', name: 'Unidade Alfa', type: 'SETOR' }]);
    if (u.endsWith('/commercial')) return json(commercial(opts.events ?? [], { wonActive: (opts.events ?? []).length > 0 }));
    if (u.includes('attachment')) return json({ attachment: null });
    if (u.endsWith('/meetings')) return json({ closed: false, meetings: [] });
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('detalhe do Card: uma consulta comercial por montagem', () => {
  it('GANHO (histórico, ações e plano): exatamente uma requisição a /commercial', async () => {
    const fetchMock = stub({ events: [WON_EVENT] });
    render(<CardDetailModal card={card(won)} phases={[rp, won]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    await screen.findByRole('button', { name: 'Ajustar valor' });
    await screen.findByRole('heading', { name: 'Plano de execução' });
    expect(calls(fetchMock, '/commercial')).toHaveLength(1);
  });

  it('RP (plano editável e sem histórico): exatamente uma requisição a /commercial', async () => {
    const fetchMock = stub();
    render(<CardDetailModal card={card(rp)} phases={[rp, won]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    await screen.findByRole('button', { name: 'Confirmar plano' });
    expect(calls(fetchMock, '/commercial')).toHaveLength(1);
  });

  it('abrir a janela de transição para GANHO reaproveita o recurso: nenhuma consulta a mais', async () => {
    const fetchMock = stub();
    render(<CardDetailModal card={card(rp)} phases={[rp, won]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    await screen.findByRole('button', { name: 'Confirmar plano' });
    fireEvent.change(screen.getByLabelText('Fase atual'), { target: { value: 'g' } });
    expect(await screen.findByRole('dialog', { name: /Concluir negócio/ })).toBeTruthy();
    await screen.findByRole('heading', { name: 'Pendências para avançar' });
    expect(screen.getAllByRole('heading', { name: 'Plano de execução' })).toHaveLength(2);
    expect(calls(fetchMock, '/commercial')).toHaveLength(1);
  });

  it('confirmar o plano recarrega o recurso e a janela de transição recalcula a pendência', async () => {
    const fetchMock = stub();
    render(<CardDetailModal card={card(rp)} phases={[rp, won]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    await screen.findByRole('button', { name: 'Confirmar plano' });
    fireEvent.change(screen.getByLabelText('Fase atual'), { target: { value: 'g' } });
    await screen.findByRole('heading', { name: 'Pendências para avançar' });
    const dialog = screen.getByRole('dialog', { name: /Concluir negócio/ });
    fireEvent.click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Confirmar plano')!);
    await waitFor(() => expect(calls(fetchMock, '/commercial').length).toBeGreaterThanOrEqual(2));
    // A pendência do plano some depois do novo dryRun; sobra só a confirmação do Fechamento.
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Pendências para avançar' }).parentElement!.textContent).not.toMatch(/Plano do projeto confirmado/));
  });

  it('trocar de Card busca de novo (sem reaproveitar dados do Card anterior)', async () => {
    const fetchMock = stub({ events: [WON_EVENT] });
    const view = render(<CardDetailModal card={card(won)} phases={[rp, won]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    await screen.findByRole('button', { name: 'Ajustar valor' });
    view.rerender(<CardDetailModal card={card(won, { id: 'c2' })} phases={[rp, won]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/cards/c2/commercial')).toBe(true));
    expect(calls(fetchMock, '/commercial')).toHaveLength(2);
  });
});
