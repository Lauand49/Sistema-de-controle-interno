// @vitest-environment jsdom
/**
 * home-paineis-demo 2.6/2.7 (R4.3): em `/paineis`, Presidência e Vice veem a seção "Visão da Presidência" com os
 * indicadores comerciais e a execução de projetos (mesmas APIs dos painéis, mesmo período); os demais perfis não
 * veem a seção nem disparam essas leituras.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({ profile: null as any }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams('periodo=7d'),
  usePathname: () => '/paineis',
}));
vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/components/navigation/SciTecNavbar', () => ({ SciTecNavbar: () => <nav aria-label="Navegação principal" /> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: state.profile, loading: false }) }));

import PaineisHubPage from '@/app/paineis/diretorio/page';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';

const SALES = COMMERCIAL_CONFIG.salesUnitCode;
const person = (over: Record<string, unknown>) => ({
  id: 'u1',
  name: 'Pessoa',
  status: 'ATIVO',
  globalRole: null,
  departmentCode: null,
  departmentRole: null,
  sectors: [],
  ...over,
});
const PROFILES = {
  presidente: person({ globalRole: 'PRESIDENTE' }),
  vice: person({ globalRole: 'VICE_PRESIDENTE' }),
  gerenteVendas: person({ departmentCode: SALES, departmentRole: 'GERENTE' }),
  assessorGente: person({ departmentCode: 'GENTE', departmentRole: 'ASSESSOR' }),
};

const HUB = { me: { id: 'u1' }, departments: [], sectors: [], members: null };
const UNIT = {
  unit: { code: SALES, name: 'Negócios', type: 'DEPARTAMENTO' },
  period: { key: '7d', from: '2026-10-04T03:00:00.000Z', to: '2026-10-10T15:00:00.000Z' },
  commercial: { wins: 2, reopened: 0, cancelled: 0, lost: 1, proposalsCompleted: 4, proposalsOpenNow: 3, wonSeries: [{ weekStart: '2026-10-04', count: 2 }] },
};
const EXEC = {
  statusCounts: { aguardando_alocacao: 1, em_andamento: 2, atrasado: 0, concluido: 0, cancelado: 0 },
  total: 3,
  completedValue: { total: '0.00', projects: 0 },
  detail: null,
};

function stubFetch() {
  const fn = vi.fn(async (url: string) => {
    const u = String(url);
    const body = u.startsWith('/api/dashboards/execucao') ? EXEC : u.startsWith('/api/dashboards/units/') ? UNIT : HUB;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/paineis: Visão da Presidência', () => {
  it.each(['presidente', 'vice'] as const)('%s vê comercial e execução no mesmo período', async (who) => {
    state.profile = PROFILES[who];
    const fn = stubFetch();
    render(<PaineisHubPage />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Visão da Presidência' })).toBeTruthy();
    expect(await screen.findByRole('heading', { level: 2, name: 'Funil comercial' })).toBeTruthy();
    expect(await screen.findByRole('heading', { level: 2, name: 'Execução de projetos' })).toBeTruthy();
    expect(await screen.findByText('Ganhos comerciais por semana')).toBeTruthy();
    expect(screen.getByLabelText('Período')).toBeTruthy();
    const urls = fn.mock.calls.map((c) => String(c[0]));
    expect(urls).toContain(`/api/dashboards/units/${SALES}?periodo=7d`);
    expect(urls).toContain('/api/dashboards/execucao?periodo=7d');
  });

  it.each(['gerenteVendas', 'assessorGente'] as const)('%s não vê a seção nem dispara as leituras dela', async (who) => {
    state.profile = PROFILES[who];
    const fn = stubFetch();
    render(<PaineisHubPage />);
    await screen.findByRole('heading', { level: 2, name: 'Departamentos' });
    expect(screen.queryByRole('heading', { name: 'Visão da Presidência' })).toBeNull();
    await waitFor(() => expect(fn).toHaveBeenCalled());
    expect(fn.mock.calls.map((c) => String(c[0]))).toEqual(['/api/dashboards']);
  });
});
