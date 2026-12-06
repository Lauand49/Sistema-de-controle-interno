'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useProfile } from '@/contexts/ProfileContext';
import { buildNavigation, resolveActiveId } from '@/lib/navigation/build';
import type { NavUnit } from '@/lib/navigation/config';
import { cn } from '@/lib/ui/format';
import { Sidebar } from './Sidebar';
import { SidebarProvider, useSidebar } from './SidebarContext';

/** Aceita só o formato esperado de `/api/units`; o que vier fora disso é ignorado. */
function parseUnits(data: unknown): NavUnit[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter((u): u is NavUnit => !!u && typeof u.code === 'string' && typeof u.name === 'string' && (u.type === 'DEPARTAMENTO' || u.type === 'SETOR'))
    .map((u) => ({ code: u.code, name: u.name, type: u.type }));
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { currentProfile, loading } = useProfile();
  const { enabled, collapsed } = useSidebar();
  const [units, setUnits] = useState<NavUnit[]>([]);
  const [pending, setPending] = useState(0);
  const profileId = currentProfile?.id;

  // Unidades (nomes e tipos vêm dos dados). Se falhar, a barra usa as unidades do próprio perfil.
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    fetch('/api/units')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => !cancelled && setUnits(parseUnits(d)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [profileId]);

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
  const activeId = useMemo(() => resolveActiveId(nodes, pathname ?? '/'), [nodes, pathname]);

  if (!enabled) return <>{children}</>;
  return (
    <>
      {/* Enquanto o perfil carrega, reserva o espaço da barra para o conteúdo não pular. */}
      {loading || !currentProfile ? (
        <div aria-hidden="true" className="hidden lg:block fixed inset-y-0 left-0 z-40 w-64 bg-surface-raised border-r border-border" />
      ) : (
        <Sidebar nodes={nodes} activeId={activeId} />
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
