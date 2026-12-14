'use client';
import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useProfile } from '@/contexts/ProfileContext';
import { canViewPanelGeral, canViewPanelNegocios, canViewPanelProjetos } from '@/lib/permissions';
import { cn } from '@/lib/ui/format';

export const PANEL_LINKS = {
  geral: '/paineis',
  negocios: '/paineis/negocios',
  projetos: '/paineis/projetos',
  diretorio: '/paineis/diretorio',
} as const;

const LINK_BASE =
  'inline-flex min-h-10 items-center rounded-control px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/** Diretório também vale para as páginas de unidade e de membro, que são acessadas a partir dele. */
function isDiretorio(pathname: string): boolean {
  return (
    pathname.startsWith(PANEL_LINKS.diretorio) ||
    pathname.startsWith('/paineis/unidades') ||
    pathname.startsWith('/paineis/membros')
  );
}

/**
 * Navegação entre as visões da área de análise. A interface só orienta: mostra a visão de Negócios a quem passa
 * em `canViewPanelNegocios`, e a API decide o acesso de novo (403) mesmo por URL direta. O Diretório (departamentos,
 * setores e membros) fica num link discreto à direita.
 */
export function PanelNav() {
  const pathname = usePathname() ?? '';
  const { currentProfile } = useProfile();
  const items = [
    { href: PANEL_LINKS.geral, label: 'Geral', show: canViewPanelGeral(currentProfile) || !currentProfile },
    { href: PANEL_LINKS.negocios, label: 'Negócios', show: canViewPanelNegocios(currentProfile) },
    { href: PANEL_LINKS.projetos, label: 'Projetos', show: canViewPanelProjetos(currentProfile) || !currentProfile },
  ].filter((i) => i.show);
  const current = (href: string) => (href === PANEL_LINKS.geral ? pathname === href : pathname.startsWith(href));
  return (
    <nav aria-label="Visões dos painéis" className="border-b border-border bg-surface-raised">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-4 py-1.5 md:px-6">
        <ul className="flex min-w-0 flex-wrap items-center gap-1">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current(item.href) ? 'page' : undefined}
                className={cn(
                  LINK_BASE,
                  current(item.href) ? 'bg-primary-subtle text-primary-soft' : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                )}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <Link
          href={PANEL_LINKS.diretorio}
          aria-current={isDiretorio(pathname) ? 'page' : undefined}
          className={cn(
            LINK_BASE,
            'shrink-0 text-xs',
            isDiretorio(pathname) ? 'text-primary-soft' : 'text-fg-muted hover:text-fg',
          )}
        >
          Diretório
        </Link>
      </div>
    </nav>
  );
}
