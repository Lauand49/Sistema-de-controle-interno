'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useProfile } from '@/contexts/ProfileContext';
import { buildNavigation, resolveActiveId } from '@/lib/navigation/build';
import { cn } from '@/lib/ui/format';
import { Sidebar } from './Sidebar';
import { SidebarProvider, useSidebar } from './SidebarContext';
import { useNavUnits } from './useNavUnits';

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { currentProfile, loading } = useProfile();
  const { enabled, collapsed } = useSidebar();
  const [pending, setPending] = useState(0);
  const profileId = currentProfile?.id;

  // Unidades (nomes e tipos vêm dos dados). Falha e lista vazia são tratadas de forma diferente.
  const { units, failed, retry } = useNavUnits(profileId);
  // Solicitações pendentes (selo do item "Solicitações"); atualizado a cada navegação.
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    fetch('/api/requests?status=PENDING')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => !cancelled && setPending(Array.isArray(d) ? d.length : 0))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [profileId, pathname]);

  const nodes = useMemo(
    () => buildNavigation({ profile: currentProfile, units, pendingRequests: pending }),
    [currentProfile, units, pending],
  );
  const unitsError = failed;
  const activeId = useMemo(() => resolveActiveId(nodes, pathname ?? '/'), [nodes, pathname]);

  if (!enabled) return <>{children}</>;
  return (
    <>
      {/* Primeiro item do Tab, antes da barra lateral; o alvo (#conteudo) existe no layout de /paineis. */}
      {pathname?.startsWith('/paineis') && (
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-focus focus:ring-offset-2"
        >
          Pular para o conteúdo
        </a>
      )}
      {/* Enquanto o perfil carrega, reserva o espaço da barra para o conteúdo não pular. */}
      {loading || !currentProfile ? (
        <div aria-hidden="true" className="hidden lg:block fixed inset-y-0 left-0 z-40 w-64 bg-surface-raised border-r border-border" />
      ) : (
        <Sidebar nodes={nodes} activeId={activeId} unitsError={unitsError} onRetryUnits={retry} />
      )}
      <div className={cn('min-w-0 transition-[padding] duration-200', collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-64')}>{children}</div>
    </>
  );
}

/**
 * Moldura global: barra lateral à esquerda + conteúdo. Sem barra no login nem sem sessão.
 * (Perfis pendentes/inativos não chegam aqui: o ProfileProvider mostra a tela de status.)
 */
export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const { currentProfile, loading } = useProfile();
  const enabled = pathname !== '/login' && (loading || !!currentProfile);
  return (
    <SidebarProvider enabled={enabled}>
      <Shell>{children}</Shell>
    </SidebarProvider>
  );
};
