'use client';
import React, { useState } from 'react';
import Link from 'next/link';
import { Plus, Search, RefreshCw, Send, Menu } from 'lucide-react';
import { CreateRequestModal } from '../modals/CreateRequestModal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { NotificationsDrawer } from '@/components/execucao/NotificationsDrawer';
import { useSidebar } from './SidebarContext';

interface SciTecNavbarProps {
  onRefresh?: () => void;
  loading?: boolean;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  onNewCardClick?: () => void;
  pipeName?: string;
}

/**
 * Barra superior da página: contexto (nome do funil) e ações globais (busca, atualizar, nova solicitação,
 * novo card). Os destinos de navegação ficam na barra lateral (`Sidebar`); aqui só há o botão que abre
 * o painel lateral em telas pequenas.
 */
export const SciTecNavbar: React.FC<SciTecNavbarProps> = ({
  onRefresh,
  loading = false,
  searchQuery = '',
  onSearchChange,
  onNewCardClick,
  pipeName,
}) => {
  const { enabled, mobileOpen, openMobile } = useSidebar();
  const [isCreateRequestOpen, setIsCreateRequestOpen] = useState(false);

  return (
    <>
      <header className="bg-surface-raised border-b border-border sticky top-0 z-30">
        <div className="px-4 lg:px-6 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          {enabled && (
            <button
              type="button"
              onClick={openMobile}
              aria-label="Abrir menu de navegação"
              aria-haspopup="dialog"
              aria-expanded={mobileOpen}
              className="lg:hidden min-w-10 min-h-10 inline-flex items-center justify-center rounded-control text-fg-muted hover:text-fg bg-surface-raised hover:bg-surface-hover border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {/* Marca (só telas pequenas, onde a barra lateral está fechada) e contexto da página */}
          <Link
            href="/"
            className="lg:hidden flex items-center gap-2 min-w-0 rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <span className="w-8 h-8 shrink-0 rounded-control bg-surface-sunken border border-border p-1 flex items-center justify-center overflow-hidden">
              <img src="/brand/scitec-icon.png" alt="" className="w-full h-full object-contain" />
            </span>
            <span className="text-sm font-semibold text-fg truncate">SciTec jr.</span>
          </Link>
          {pipeName && (
            <p title={pipeName} className="text-sm lg:text-base font-semibold text-fg tracking-tight truncate min-w-0 max-w-[16rem] 2xl:max-w-[24rem]">
              {pipeName}
            </p>
          )}

          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {onSearchChange && (
              <div className="relative order-last w-full md:order-none md:w-44 2xl:w-64">
                <Search className="w-3.5 h-3.5 text-fg-muted absolute left-3 top-3" aria-hidden="true" />
                <Input
                  type="text"
                  aria-label="Buscar no funil"
                  placeholder="Buscar no funil..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className="w-full pl-8 pr-3"
                />
              </div>
            )}
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                title="Atualizar dados"
                aria-label="Atualizar dados"
                className="min-w-10 min-h-10 inline-flex items-center justify-center p-1.5 text-fg-muted hover:text-fg rounded-control bg-surface-raised hover:bg-surface-hover border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            )}
            <NotificationsDrawer />
            <button
              type="button"
              onClick={() => setIsCreateRequestOpen(true)}
              className="min-h-10 px-3 py-1.5 text-xs font-semibold text-fg bg-surface-raised hover:bg-surface-hover border border-border-strong rounded-control inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              title="Criar solicitação entre diretorias"
              aria-label="Nova solicitação"
            >
              <Send className="w-3.5 h-3.5 text-fg-muted" aria-hidden="true" />
              <span className="hidden xl:inline">Nova solicitação</span>
            </button>
            {onNewCardClick && (
              <Button size="sm" onClick={onNewCardClick} aria-label="Novo card" title="Novo card">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden lg:inline">Novo Card</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      <CreateRequestModal
        isOpen={isCreateRequestOpen}
        onClose={() => setIsCreateRequestOpen(false)}
        onSuccess={() => {
          onRefresh?.();
        }}
      />
    </>
  );
};
