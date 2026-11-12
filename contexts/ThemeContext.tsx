'use client';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  THEME_STORAGE_KEY,
  applyTheme,
  parseThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from '@/lib/theme';

interface ThemeContextValue {
  /** O que a pessoa escolheu: claro, escuro ou sistema. */
  preference: ThemePreference;
  /** O tema efetivamente aplicado agora. */
  resolved: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const DARK_QUERY = '(prefers-color-scheme: dark)';

const readStored = (): ThemePreference => {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
};

/**
 * Guarda a preferência de tema e mantém <html> em dia. O estado inicial é neutro ("system"/"dark") para a
 * hidratação bater com o servidor; o valor real é lido do `localStorage` logo após montar. O script do <head>
 * (lib/theme.ts) já aplicou a classe certa antes da primeira pintura, então não há flash.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [systemDark, setSystemDark] = useState(true);
  // Só aplica depois de ler o valor salvo: antes disso o script do <head> já deixou <html> correto.
  const [ready, setReady] = useState(false);

  // Lê a preferência salva e o tema do sistema, e acompanha mudanças (sistema e outras abas).
  useEffect(() => {
    setPreferenceState(readStored());
    const media = window.matchMedia(DARK_QUERY);
    setSystemDark(media.matches);
    setReady(true);
    const onMedia = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) setPreferenceState(parseThemePreference(e.newValue));
    };
    media.addEventListener('change', onMedia);
    window.addEventListener('storage', onStorage);
    return () => {
      media.removeEventListener('change', onMedia);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const resolved = resolveTheme(preference, systemDark);

  useEffect(() => {
    if (ready) applyTheme(document.documentElement, preference, resolved);
  }, [ready, preference, resolved]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* armazenamento bloqueado: a escolha vale só nesta sessão */
    }
  }, []);

  const value = useMemo(() => ({ preference, resolved, setPreference }), [preference, resolved, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme deve ser usado dentro de um ThemeProvider');
  return ctx;
}
