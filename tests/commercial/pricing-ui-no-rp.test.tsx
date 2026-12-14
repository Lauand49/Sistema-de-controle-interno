// @vitest-environment jsdom
/** Precificação: funil classificado sem Etapa RP mostra orientação, permite salvar só a precificação e liga à configuração do funil. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const w = vi.hoisted(() => ({ profile: null as any }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ profiles: [], currentProfile: w.profile }) }));
vi.mock('@/components/navigation/SciTecNavbar', () => ({ SciTecNavbar: () => <nav aria-label="Navegação principal" /> }));

import ProjectPricingPage from '@/app/tools/pricing/page';

const MSG = 'O funil de vendas não tem uma Etapa de proposta (RP) configurada.';
const bodies: any[] = [];

const profile = (over: Record<string, unknown>) => ({
  id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [], ...over,
});

beforeEach(() => {
  bodies.length = 0;
  w.profile = profile({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
    if (String(url).startsWith('/api/tools/pricing/proposals')) return new Response('[]', { status: 200 });
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (body.saveOnly) return new Response(JSON.stringify({ success: true, card: null, proposal: { id: 'p1' } }), { status: 200 });
    return new Response(JSON.stringify({ error: MSG, code: 'NO_RP_STAGE' }), { status: 422 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function clickCreate() {
  render(<ProjectPricingPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Criar Card' }));
  await waitFor(() => expect(bodies.length).toBeGreaterThan(0));
  return screen.findByRole('alert');
}

describe('Precificação sem Etapa RP', () => {
  it('mostra a orientação em role="alert" e oferece salvar só a precificação', async () => {
    const alert = await clickCreate();
    expect(alert.textContent).toContain(MSG);
    expect(bodies[0].createCard).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar só a precificação' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].saveOnly).toBe(true);
    expect(bodies[1].createCard).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('quem pode editar Negócios vê o link para configurar o funil (/pipe)', async () => {
    const alert = await clickCreate();
    const link = alert.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/pipe');
  });

  it('quem não pode editar Negócios não vê o link, mas vê a orientação e salvar só a precificação', async () => {
    w.profile = profile({ departmentCode: 'GENTE' });
    const alert = await clickCreate();
    expect(alert.querySelector('a')).toBeNull();
    expect(screen.getByRole('button', { name: 'Salvar só a precificação' })).toBeTruthy();
  });
});
