// @vitest-environment jsdom
/** paineis-analise T4.5 (R8.10): "Pular para o conteúdo" é o primeiro item do Tab em /paineis, antes da barra lateral. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
let pathname = '/paineis';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO' }, loading: false }) }));
vi.mock('@/components/navigation/useNavUnits', () => ({ useNavUnits: () => ({ units: [], failed: false, retry: () => {} }) }));
vi.mock('@/components/navigation/Sidebar', () => ({ Sidebar: () => <a href="/">Início da barra</a> }));
vi.mock('@/lib/navigation/build', () => ({ buildNavigation: () => [], resolveActiveId: () => '' }));
vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [] })));
import { AppShell } from '@/components/navigation/AppShell';
afterEach(() => cleanup());
describe('Pular para o conteúdo', () => {
  it('é o primeiro foco possível em /paineis e aponta para #conteudo', () => {
    pathname = '/paineis/projetos';
    const { container } = render(<AppShell><main /></AppShell>);
    const first = container.querySelector('a,button') as HTMLAnchorElement;
    expect(first.textContent).toBe('Pular para o conteúdo');
    expect(first.getAttribute('href')).toBe('#conteudo');
  });
  it('não aparece fora de /paineis (não há alvo)', () => {
    pathname = '/tasks';
    const { container } = render(<AppShell><main /></AppShell>);
    expect(container.textContent).not.toContain('Pular para o conteúdo');
  });
});
