'use client';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';

const STORAGE_KEY = 'scitec-sidebar-collapsed';

interface SidebarState {
  /** Há barra lateral nesta página (falso no login e sem sessão). */
  enabled: boolean;
  /** Desktop: faixa só de ícones. */
  collapsed: boolean;
  toggleCollapsed: () => void;
  /** Telas pequenas: painel lateral aberto. */
  mobileOpen: boolean;
  openMobile: () => void;
  closeMobile: () => void;
}

const SidebarContext = createContext<SidebarState | null>(null);

export const SidebarProvider: React.FC<{ enabled: boolean; children: React.ReactNode }> = ({ enabled, children }) => {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // A preferência é por navegador (como o tema); lida depois de montar para não divergir da hidratação.
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      /* armazenamento indisponível: segue aberta */
    }
  }, []);

  useEffect(() => setMobileOpen(false), [pathname]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignorar */
      }
      return next;
    });
  }, []);
  const openMobile = useCallback(() => setMobileOpen(true), []);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const value = useMemo(
    () => ({ enabled, collapsed, toggleCollapsed, mobileOpen, openMobile, closeMobile }),
    [enabled, collapsed, toggleCollapsed, mobileOpen, openMobile, closeMobile],
  );
  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>;
};

const FALLBACK: SidebarState = {
  enabled: false,
  collapsed: false,
  toggleCollapsed: () => {},
  mobileOpen: false,
  openMobile: () => {},
  closeMobile: () => {},
};

/** Fora do `SidebarProvider` (testes, páginas isoladas) devolve um estado inerte. */
export const useSidebar = (): SidebarState => useContext(SidebarContext) ?? FALLBACK;
