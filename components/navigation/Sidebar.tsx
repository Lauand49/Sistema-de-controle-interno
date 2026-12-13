'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, PanelLeftClose, PanelLeftOpen, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ModalFrame } from '@/components/ui/Modal';
import { cn } from '@/lib/ui/format';
import { containsActive, type NavNode } from '@/lib/navigation/build';
import { DEFAULT_NAV_CONFIG } from '@/lib/navigation/config';
import { ProfileSwitcher } from './ProfileSwitcher';
import { useSidebar } from './SidebarContext';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';
const ROW = 'flex items-center gap-2.5 min-h-10 rounded-control text-sm font-medium transition-colors';
const IDLE = 'text-fg-muted hover:bg-surface-hover hover:text-fg';
const ACTIVE = 'bg-primary-subtle text-primary-soft';

function Badge({ count }: { count: number }) {
  return (
    <span className="shrink-0 bg-warning-subtle text-warning-soft text-[11px] font-semibold px-1.5 rounded-full border border-warning/40">
      {count}
    </span>
  );
}

/** Rótulo acessível do item (inclui a contagem que, no modo faixa, só aparece como ponto). */
function accessibleLabel(n: NavNode): string {
  return n.badge ? `${n.label}, ${n.badge} pendente${n.badge === 1 ? '' : 's'}` : n.label;
}

interface ItemProps {
  node: NavNode;
  activeId: string | null;
  rail: boolean;
  nested?: boolean;
  open?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}

/** Item sem filhos (ou filho de um grupo). */
const NavLinkItem: React.FC<ItemProps> = ({ node, activeId, rail, nested, onNavigate }) => {
  const Icon = node.icon;
  const active = node.id === activeId;
  if (rail) {
    return (
      <Link
        href={node.href!}
        aria-label={accessibleLabel(node)}
        title={node.label}
        aria-current={active ? 'page' : undefined}
        onClick={onNavigate}
        className={cn(ROW, FOCUS, 'relative justify-center w-full', active ? ACTIVE : IDLE)}
      >
        <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
        {node.badge ? <span aria-hidden="true" className="absolute top-1.5 right-2.5 w-2 h-2 rounded-full bg-warning" /> : null}
      </Link>
    );
  }
  return (
    <Link
      href={node.href!}
      title={node.label}
      aria-label={node.badge ? accessibleLabel(node) : undefined}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      className={cn(ROW, FOCUS, 'px-2.5 w-full min-w-0', active ? ACTIVE : IDLE)}
    >
      <Icon className={cn('shrink-0', nested ? 'w-4 h-4' : 'w-[18px] h-[18px]')} aria-hidden="true" />
      <span className="truncate flex-1">{node.label}</span>
      {node.primary && (
        <span className="shrink-0 text-[11px] font-medium text-fg-muted">{DEFAULT_NAV_CONFIG.labels.primaryUnit}</span>
      )}
      {node.badge ? <Badge count={node.badge} /> : null}
    </Link>
  );
};

/** Grupo expansível: a linha inteira é um único botão que abre/fecha a lista (não navega). */
const NavGroupItem: React.FC<ItemProps> = ({ node, activeId, rail, open, onToggle, onNavigate }) => {
  const Icon = node.icon;
  const hasActiveChild = containsActive(node, activeId);
  const listId = `nav-group-${node.id.replace(/[^a-z0-9]/gi, '-')}`;
  const children = node.children ?? [];

  if (rail) {
    // Faixa de ícones: o ícone do grupo é só rótulo; os filhos aparecem logo abaixo, só com ícone.
    return (
      <li>
        <div title={node.label} className={cn(ROW, 'justify-center w-full text-fg-muted')}>
          <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
          <span className="sr-only">{node.label}</span>
        </div>
        <ul aria-label={node.label} className="mt-1 mb-1 space-y-1 border-t border-border pt-1">
          {children.map((c) => (
            <li key={c.id}>
              <NavLinkItem node={c} activeId={activeId} rail nested onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      </li>
    );
  }

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={listId}
        title={node.label}
        className={cn(ROW, FOCUS, 'w-full min-w-0 px-2.5', hasActiveChild ? 'text-fg hover:bg-surface-hover' : IDLE)}
      >
        <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
        <span className={cn('truncate flex-1 text-left', hasActiveChild && 'font-semibold')}>{node.label}</span>
        <ChevronDown aria-hidden="true" className={cn('shrink-0 w-4 h-4 text-fg-muted transition-transform', open ? '' : '-rotate-90')} />
      </button>
      {open && (
        <ul id={listId} className="mt-1 ml-[1.375rem] pl-2 space-y-1 border-l border-border">
          {children.map((c) => (
            <li key={c.id}>
              <NavLinkItem node={c} activeId={activeId} rail={false} nested onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

export interface SidebarContentProps {
  nodes: NavNode[];
  activeId: string | null;
  /** Faixa de ícones (só desktop). */
  rail: boolean;
  onNavigate?: () => void;
  /** Botão de fechar do painel em telas pequenas. */
  onClose?: () => void;
  /** Alterna recolher/expandir (só desktop). */
  onToggleRail?: () => void;
  /** As unidades não carregaram (`/api/units`): mostra o erro com "Tentar novamente". */
  unitsError?: boolean;
  onRetryUnits?: () => void;
}

/** Aviso compacto de falha ao carregar as unidades (departamentos e setores). */
const UnitsError: React.FC<{ rail: boolean; onRetry?: () => void }> = ({ rail, onRetry }) => {
  if (rail) {
    return (
      <li>
        <button
          type="button"
          onClick={onRetry}
          aria-label="Não foi possível carregar as unidades. Tentar novamente"
          title="Não foi possível carregar as unidades. Tentar novamente"
          className={cn(ROW, FOCUS, 'justify-center w-full text-danger-soft hover:bg-surface-hover')}
        >
          <TriangleAlert className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      </li>
    );
  }
  return (
    <li role="alert" className="rounded-control border border-danger/40 bg-danger-subtle p-3">
      <p className="flex items-center gap-2 text-xs font-semibold text-fg">
        <TriangleAlert className="w-4 h-4 shrink-0 text-danger-soft" aria-hidden="true" />
        Não foi possível carregar as unidades.
      </p>
      <Button type="button" variant="secondary" size="sm" className="mt-2 w-full" icon={RefreshCw} onClick={onRetry}>
        Tentar novamente
      </Button>
    </li>
  );
};

export const SidebarContent: React.FC<SidebarContentProps> = ({ nodes, activeId, rail, onNavigate, onClose, onToggleRail, unitsError, onRetryUnits }) => {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ departments: true, sectors: true });

  // Abre o grupo que contém a página atual.
  useEffect(() => {
    const parent = nodes.find((n) => n.children && containsActive(n, activeId) && n.id !== activeId);
    if (parent) setOpenGroups((prev) => (prev[parent.id] ? prev : { ...prev, [parent.id]: true }));
  }, [nodes, activeId]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn('shrink-0 border-b border-border', rail ? 'flex flex-col items-center gap-2 px-2 py-3' : 'flex items-center gap-2 px-4 py-3')}>
        <Link
          href="/"
          onClick={onNavigate}
          aria-label="SciTec jr. OS, ir para o início"
          className={cn('flex items-center gap-3 min-w-0 rounded-control', FOCUS, !rail && 'flex-1')}
        >
          <span className="w-9 h-9 shrink-0 rounded-control bg-surface-sunken border border-border p-1.5 flex items-center justify-center overflow-hidden">
            <img src="/brand/scitec-icon.png" alt="" className="w-full h-full object-contain" />
          </span>
          {!rail && (
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-fg tracking-tight truncate">SciTec jr.</span>
              <span className="block text-[11px] text-fg-muted truncate">Sistema interno</span>
            </span>
          )}
        </Link>
        {onToggleRail && (
          <button
            type="button"
            onClick={onToggleRail}
            aria-label={rail ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            aria-expanded={!rail}
            aria-controls="app-sidebar"
            title={rail ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            className={cn('shrink-0 w-10 h-10 inline-flex items-center justify-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg', FOCUS)}
          >
            {rail ? <PanelLeftOpen className="w-[18px] h-[18px]" aria-hidden="true" /> : <PanelLeftClose className="w-[18px] h-[18px]" aria-hidden="true" />}
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar navegação"
            className={cn('shrink-0 w-10 h-10 inline-flex items-center justify-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg', FOCUS)}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <nav aria-label="Navegação principal" className="flex-1 min-h-0 overflow-y-auto px-3 py-3">
        <ul className="space-y-1">
          {nodes.map((n) =>
            n.children ? (
              <NavGroupItem
                key={n.id}
                node={n}
                activeId={activeId}
                rail={rail}
                open={!!openGroups[n.id]}
                onToggle={() => setOpenGroups((p) => ({ ...p, [n.id]: !p[n.id] }))}
                onNavigate={onNavigate}
              />
            ) : (
              <li key={n.id}>
                <NavLinkItem node={n} activeId={activeId} rail={rail} onNavigate={onNavigate} />
              </li>
            ),
          )}
          {unitsError && <UnitsError rail={rail} onRetry={onRetryUnits} />}
        </ul>
      </nav>

      <div className="shrink-0 border-t border-border p-3">
        <ProfileSwitcher compact={rail} />
      </div>
    </div>
  );
};

/** Barra lateral fixa (desktop) e painel lateral (telas pequenas). */
export const Sidebar: React.FC<{ nodes: NavNode[]; activeId: string | null; unitsError?: boolean; onRetryUnits?: () => void }> = ({
  nodes,
  activeId,
  unitsError,
  onRetryUnits,
}) => {
  const { collapsed, toggleCollapsed, mobileOpen, closeMobile } = useSidebar();
  return (
    <>
      <aside
        id="app-sidebar"
        aria-label="Barra lateral"
        className={cn(
          'hidden lg:block fixed inset-y-0 left-0 z-40 bg-surface-raised border-r border-border transition-[width] duration-200',
          collapsed ? 'w-[4.5rem]' : 'w-64',
        )}
      >
        <SidebarContent nodes={nodes} activeId={activeId} rail={collapsed} onToggleRail={toggleCollapsed} unitsError={unitsError} onRetryUnits={onRetryUnits} />
      </aside>
      {mobileOpen && (
        <ModalFrame onClose={closeMobile} label="Menu de navegação" className="fixed inset-0 z-50 flex lg:hidden bg-scrim/70">
          <div aria-hidden="true" className="absolute inset-0" onClick={closeMobile} />
          <div className="relative w-[18rem] max-w-[85vw] h-full bg-surface-raised border-r border-border shadow-overlay">
            <SidebarContent nodes={nodes} activeId={activeId} rail={false} onNavigate={closeMobile} onClose={closeMobile} unitsError={unitsError} onRetryUnits={onRetryUnits} />
          </div>
        </ModalFrame>
      )}
    </>
  );
};
