// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { UnitsPanel, type UnitSummary } from '@/components/team/UnitsPanel';
import { toast } from 'sonner';
import type { Person } from '@/lib/permissions';

const person = (over: Partial<Person> & { org?: Partial<NonNullable<Person['org']>> }): Person => ({
  id: 'u1',
  status: 'ATIVO',
  globalRole: null,
  departmentCode: 'MIDIAS',
  departmentRole: null,
  sectors: [],
  ...over,
  org: {
    roles: [],
    projectAuthority: false,
    managedUnits: [],
    coveredUnits: [],
    delegatedUnits: [],
    appointableUnits: [],
    ...over.org,
  },
});

const vacantUnit: UnitSummary = {
  id: 'd1',
  code: 'MIDIAS',
  name: 'Mídias',
  type: 'DEPARTAMENTO',
  manager: null,
  memberCount: 3,
  vacant: true,
  acting: [{ id: 'u1', name: 'Vera Vice', capacity: 'COVERAGE' }],
  delegation: null,
  eligibleDelegates: [
    { id: 'a1', name: 'Ana Assessora', avatar: null },
    { id: 'a2', name: 'Caio Assessor', avatar: null },
  ],
};
const managedUnit: UnitSummary = {
  id: 'd2',
  code: 'NEGOCIOS',
  name: 'Negócios',
  type: 'DEPARTAMENTO',
  manager: { id: 'g1', name: 'Gil Gerente', avatar: null },
  memberCount: 5,
  vacant: false,
  acting: [],
  delegation: null,
  eligibleDelegates: [],
};

const coverer = person({ org: { coveredUnits: ['MIDIAS'] } });
const assessor = person({ id: 'x9', org: {} });

function mockFetch(status = 200, body: unknown = { success: true }) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('UnitsPanel: vacância e delegação', () => {
  it('mostra "Sem gerente" e o rótulo de exercício separado do cargo oficial', () => {
    render(<UnitsPanel units={[vacantUnit, managedUnit]} actor={assessor} onChanged={() => {}} />);
    const vac = within(document.querySelector('[data-unit="MIDIAS"]') as HTMLElement);
    expect(vac.getByText('Sem gerente')).toBeTruthy();
    expect(vac.getByText(/Gerente em exercício por cobertura hierárquica/)).toBeTruthy();
    const ok = within(document.querySelector('[data-unit="NEGOCIOS"]') as HTMLElement);
    expect(ok.queryByText('Sem gerente')).toBeNull();
    expect(ok.getByText('Gil Gerente')).toBeTruthy();
  });

  it('exibe o rótulo por delegação e a delegação ativa', () => {
    const unit: UnitSummary = {
      ...vacantUnit,
      acting: [{ id: 'a1', name: 'Ana Assessora', capacity: 'DELEGATION' }],
      delegation: { id: 'dg', grantedById: 'u1', grantedAt: '2026-01-10T12:00:00Z', delegate: { id: 'a1', name: 'Ana Assessora' } },
    };
    render(<UnitsPanel units={[unit]} actor={assessor} onChanged={() => {}} />);
    expect(screen.getByText(/Gerente em exercício por delegação/)).toBeTruthy();
    expect(screen.getByText(/Delegado a/)).toBeTruthy();
  });

  it('sem permissão não há Delegar nem Revogar delegação', () => {
    const withDelegation: UnitSummary = {
      ...vacantUnit,
      delegation: { id: 'dg', grantedById: 'u1', grantedAt: '2026-01-10T12:00:00Z', delegate: { id: 'a1', name: 'Ana' } },
    };
    render(<UnitsPanel units={[vacantUnit, { ...withDelegation, code: 'GENTE', id: 'd3', name: 'Gente' }]} actor={assessor} onChanged={() => {}} />);
    expect(screen.queryByRole('button', { name: /Delegar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revogar delegação' })).toBeNull();
  });

  it('quem cobre a vacância delega a um assessor da lista e chama POST', async () => {
    const f = mockFetch(201, { success: true, delegationId: 'dg' });
    const onChanged = vi.fn();
    render(<UnitsPanel units={[vacantUnit]} actor={coverer} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delegar' }));
    const dialog = screen.getByRole('dialog');
    const select = within(dialog).getByLabelText(/Assessor da unidade/) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual(['Ana Assessora', 'Caio Assessor']);
    fireEvent.change(select, { target: { value: 'a2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar delegação' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/units/MIDIAS/delegation');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ userId: 'a2' });
  });

  it('Revogar delegação chama DELETE para quem concedeu', async () => {
    const f = mockFetch();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const unit: UnitSummary = {
      ...vacantUnit,
      delegation: { id: 'dg', grantedById: 'u1', grantedAt: '2026-01-10T12:00:00Z', delegate: { id: 'a1', name: 'Ana' } },
    };
    const onChanged = vi.fn();
    render(<UnitsPanel units={[unit]} actor={coverer} onChanged={onChanged} />);
    expect(screen.queryByRole('button', { name: 'Delegar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Revogar delegação' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/units/MIDIAS/delegation');
    expect(init.method).toBe('DELETE');
  });

  it('503 mostra mensagem temporária e mantém o diálogo aberto', async () => {
    mockFetch(503, { error: 'Não foi possível verificar a hierarquia agora. Tente novamente em instantes.' });
    const onChanged = vi.fn();
    render(<UnitsPanel units={[vacantUnit]} actor={coverer} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delegar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar delegação' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/temporariamente indisponível/);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it('a dica de nomeação só aparece para quem canManageManagers autoriza', () => {
    const appointer = person({ org: { appointableUnits: ['MIDIAS'] } });
    const { unmount } = render(<UnitsPanel units={[vacantUnit]} actor={appointer} onChanged={() => {}} />);
    expect(screen.getByText(/Para nomear o gerente/)).toBeTruthy();
    unmount();
    render(<UnitsPanel units={[vacantUnit]} actor={assessor} onChanged={() => {}} />);
    expect(screen.queryByText(/Para nomear o gerente/)).toBeNull();
  });
});
