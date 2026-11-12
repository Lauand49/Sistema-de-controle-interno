// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { THEME_INIT_SCRIPT, THEME_STORAGE_KEY, parseThemePreference, resolveTheme } from '@/lib/theme';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ThemeSelector } from '@/components/ui/ThemeSelector';

let systemDark = false;
const listeners = new Set<(e: { matches: boolean }) => void>();
function mockMatchMedia() {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('dark') ? systemDark : false,
    media: query,
    addEventListener: (_: string, cb: (e: { matches: boolean }) => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: (e: { matches: boolean }) => void) => listeners.delete(cb),
  })) as unknown as typeof window.matchMedia;
}
const root = () => document.documentElement;

beforeEach(() => {
  localStorage.clear();
  root().className = '';
  systemDark = false;
  listeners.clear();
  mockMatchMedia();
});
afterEach(cleanup);

describe('lib/theme', () => {
  it('valores desconhecidos viram "system"; o resultado respeita o sistema só nesse modo', () => {
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('roxo')).toBe('system');
    expect(parseThemePreference(null)).toBe('system');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('o script do <head> aplica a preferência salva antes da hidratação (sem flash)', () => {
    const run = () => new Function(THEME_INIT_SCRIPT)();
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    run();
    expect(root().classList.contains('dark')).toBe(true);
    expect(root().style.colorScheme).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    systemDark = true;
    run();
    expect(root().classList.contains('dark')).toBe(false);
    expect(root().classList.contains('light')).toBe(true);
    localStorage.removeItem(THEME_STORAGE_KEY);
    run();
    expect(root().classList.contains('dark')).toBe(true); // sistema escuro
    expect(root().getAttribute('data-theme-preference')).toBe('system');
  });

  it('o script não quebra com armazenamento indisponível', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    expect(() => new Function(THEME_INIT_SCRIPT)()).not.toThrow();
    spy.mockRestore();
  });
});

describe('ThemeSelector + ThemeProvider', () => {
  const setup = () =>
    render(
      <ThemeProvider>
        <ThemeSelector />
      </ThemeProvider>,
    );

  it('oferece Claro, Escuro e Usar configuração do sistema', () => {
    setup();
    expect(screen.getByRole('radiogroup', { name: 'Aparência' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Claro' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Escuro' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Usar configuração do sistema' })).toBeTruthy();
  });

  it('trocar o tema atualiza <html> na hora e salva a preferência', async () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: 'Escuro' }));
    await waitFor(() => expect(root().classList.contains('dark')).toBe(true));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    fireEvent.click(screen.getByRole('radio', { name: 'Claro' }));
    await waitFor(() => expect(root().classList.contains('dark')).toBe(false));
    expect(root().style.colorScheme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('a preferência salva é lida ao reabrir', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    setup();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Escuro' }).getAttribute('aria-checked')).toBe('true'));
    expect(root().classList.contains('dark')).toBe(true);
  });

  it('modo sistema acompanha prefers-color-scheme, inclusive quando muda', async () => {
    systemDark = true;
    setup();
    await waitFor(() => expect(root().classList.contains('dark')).toBe(true));
    expect(screen.getByRole('radio', { name: 'Usar configuração do sistema' }).getAttribute('aria-checked')).toBe('true');
    listeners.forEach((cb) => cb({ matches: false }));
    await waitFor(() => expect(root().classList.contains('dark')).toBe(false));
  });

  it('escolha explícita ignora o sistema', async () => {
    systemDark = true;
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    setup();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Claro' }).getAttribute('aria-checked')).toBe('true'));
    expect(root().classList.contains('dark')).toBe(false);
  });

  it('setas do teclado trocam a opção', async () => {
    setup();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Usar configuração do sistema' }).getAttribute('aria-checked')).toBe('true'));
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowLeft' });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Escuro' }).getAttribute('aria-checked')).toBe('true'));
  });
});
