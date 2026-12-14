// @vitest-environment jsdom
/**
 * Tarefa 9.12: ProjectPlanEditor com o recurso comercial compartilhado (uma consulta a /commercial por Card).
 * O restante do editor (reordenar por teclado, unidade repetida, somente leitura, sugestão da IA e evidência,
 * mensagens do servidor) está em tests/commercial/project-plan-editor.test.tsx.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], org: { projectAuthority: true } } }) }));
import { CommercialActions } from '@/components/commercial/CommercialActions';
import { ProjectPlanEditor } from '@/components/commercial/ProjectPlanEditor';
import { CommercialDataProvider, useCommercialResource } from '@/components/commercial/commercial-data';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const phases: any[] = [{ id: 'w', name: 'Ganho', order: 3, stageType: 'GANHO', isFinal: true }];
const commercial = (events: any[]) => ({ events, valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false, wonActive: false });
const reopened = { id: 'r', type: 'REOPENED', occurredAt: '2026-12-02T12:00:00.000Z', actorName: 'Ana', valueBefore: null, valueAfter: null, justification: 'Revisar', fromPhase: null, toPhase: null };
function stub(events: any[] = []) {
  let confirmed = false;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u === '/api/units') return json([{ code: 'U1', name: 'Unidade Alfa', type: 'SETOR' }]);
    if (u.endsWith('/project-plan') && init?.method === 'PATCH') { confirmed = true; return json({ confirmed: true }); }
    if (u.endsWith('/project-plan')) return json({ plan: { confirmed, generalDueDate: null, units: [{ unitCode: 'U1', order: 1, plannedSize: 2, dueDate: '2026-12-30', source: 'MANUAL' }] } });
    if (u.endsWith('/commercial')) return json(commercial(confirmed ? [...events, { ...reopened, id: 'p', type: 'PLAN_CONFIRMED' }] : events));
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const commercialCalls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/commercial'));

describe('recurso comercial compartilhado', () => {
  it('editor do plano sozinho faz uma única consulta a /commercial ao montar', async () => {
    const fetchMock = stub();
    render(<ProjectPlanEditor cardId="c1" />);
    await screen.findByRole('heading', { name: 'Plano de execução' });
    expect(commercialCalls(fetchMock)).toHaveLength(1);
  });

  it('editor do plano e histórico comercial no mesmo Card compartilham uma única consulta', async () => {
    const fetchMock = stub([reopened]);
    function Detail() {
      const resource = useCommercialResource('c1');
      return <CommercialDataProvider resource={resource}><ProjectPlanEditor cardId="c1" /><CommercialActions cardId="c1" phases={phases} stageType="GANHO" canEdit onChanged={() => {}} /></CommercialDataProvider>;
    }
    render(<Detail />);
    await screen.findByRole('heading', { name: 'Plano de execução' });
    await screen.findByTestId('commercial-history');
    expect(commercialCalls(fetchMock)).toHaveLength(1);
    // O aviso de plano reaberto vem do evento REOPENED do mesmo recurso.
    expect(screen.getByText(/voltou a rascunho depois da reabertura/)).toBeTruthy();
  });

  it('confirmar o plano recarrega o recurso (evento PLAN_CONFIRMED aparece) antes de avisar quem hospeda', async () => {
    const fetchMock = stub();
    const onChanged = vi.fn();
    function Detail() {
      const resource = useCommercialResource('c1');
      return <CommercialDataProvider resource={resource}><ProjectPlanEditor cardId="c1" onChanged={onChanged} /><CommercialActions cardId="c1" phases={phases} stageType="GANHO" canEdit={false} onChanged={() => {}} /></CommercialDataProvider>;
    }
    render(<Detail />);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar plano' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(commercialCalls(fetchMock)).toHaveLength(2);
    await waitFor(() => expect(screen.getByRole('list', { name: 'Eventos comerciais' }).textContent).toMatch(/Plano confirmado/));
  });

  it('o editor sobrevive a erro na consulta comercial: o plano carrega e o aviso de reabertura só não aparece', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = String(url);
      if (u === '/api/units') return json([{ code: 'U1', name: 'Unidade Alfa', type: 'SETOR' }]);
      if (u.endsWith('/project-plan')) return json({ plan: { confirmed: false, generalDueDate: null, units: [{ unitCode: 'U1', order: 1, source: 'MANUAL' }] } });
      return json({ error: 'x' }, 500);
    }));
    render(<ProjectPlanEditor cardId="c1" />);
    expect(await screen.findByRole('heading', { name: 'Plano de execução' })).toBeTruthy();
    expect(screen.queryByText(/voltou a rascunho/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirmar plano' })).toBeTruthy();
  });
});
