'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Kanban,
  Plus,
  Search,
  RefreshCw,
  Users,
  CheckSquare,
  Building2,
  Scale,
  Palette,
  Send,
  ChevronDown,
  Layers,
  LayoutDashboard,
  Menu,
  X,
  Home,
  MoreHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { ProfileSwitcher } from './ProfileSwitcher';
import { CreateRequestModal } from '../modals/CreateRequestModal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';

interface SciTecNavbarProps {
  onRefresh?: () => void;
  loading?: boolean;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  onNewCardClick?: () => void;
  pipeName?: string;
}

interface NavLinkProps {
  href: string;
  active: boolean;
  label: string;
  /** Rótulo curto exibido entre xl e 2xl (ex.: "Tarefas"). */
  shortLabel?: string;
  icon: LucideIcon;
  badge?: number;
  /** Visível inline só a partir de 2xl (abaixo disso fica no menu "Mais"). */
  only2xl?: boolean;
}

/** Item da barra principal: rótulo visível a partir de xl, só ícone abaixo (aria-label e title sempre). */
export const NavLink: React.FC<NavLinkProps> = ({ href, active, label, shortLabel, icon: Icon, badge, only2xl }) => (
  <Link
    href={href}
    aria-label={label}
    title={label}
    aria-current={active ? 'page' : undefined}
    className={`px-2 2xl:px-3 min-h-10 text-xs font-semibold rounded-lg ${only2xl ? 'hidden 2xl:flex' : 'flex'} items-center gap-1.5 whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
      active
        ? 'bg-primary-subtle text-primary-soft'
        : 'text-fg-muted hover:text-fg hover:bg-surface-hover'
    }`}
  >
    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
    {shortLabel ? (
      <>
        <span className="hidden xl:inline 2xl:hidden">{shortLabel}</span>
        <span className="hidden 2xl:inline">{label}</span>
      </>
    ) : (
      <span className="hidden xl:inline">{label}</span>
    )}
    {badge !== undefined && (
      <span className="bg-warning-subtle text-warning-soft text-[11px] px-1.5 rounded-full border border-warning/40">{badge}</span>
    )}
  </Link>
);

export const SciTecNavbar: React.FC<SciTecNavbarProps> = ({
  onRefresh,
  loading = false,
  searchQuery = '',
  onSearchChange,
  onNewCardClick,
  pipeName,
}) => {
  const pathname = usePathname();
  const [isSectorDropdownOpen, setIsSectorDropdownOpen] = useState(false);
  const [isCreateRequestOpen, setIsCreateRequestOpen] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  // Close mobile menu on route change
  useEffect(() => {
    setIsMobileMenuOpen(false);
    setIsSectorDropdownOpen(false);
    setIsMoreOpen(false);
  }, [pathname]);

  const isHomeActive = pathname === '/';
  const isTasksActive = pathname.startsWith('/tasks');
  const isTeamActive = pathname.startsWith('/team');
  const isRequestsActive = pathname.startsWith('/requests');
  const isPaineisActive = pathname.startsWith('/paineis');

  const isNegociosActive = pathname === '/setores/negocios' || pathname === '/pipe';
  const isAdmJurFinActive = pathname === '/setores/admjurfin';
  const isGenteActive = pathname === '/setores/gente';
  const isMidiasActive = pathname === '/setores/midias';
  const isAnySectorActive = pathname.startsWith('/setores') || isNegociosActive;

  // Fetch pending requests count
  useEffect(() => {
    const fetchPending = async () => {
      try {
        const res = await fetch('/api/requests?status=PENDING');
        if (res.ok) {
          const data = await res.json();
          setPendingRequestsCount(Array.isArray(data) ? data.length : 0);
        }
      } catch {
        // silent fallback
      }
    };
    fetchPending();
  }, []);

  const sectors = [
    {
      id: 'negocios',
      name: 'Negócios & Comercial',
      href: '/setores/negocios',
      icon: Building2,
      desc: 'Funil CRM, Leads e Precificação',
      color: 'text-dept-neg-soft',
    },
    {
      id: 'admjurfin',
      name: 'AdmJurFin',
      href: '/setores/admjurfin',
      icon: Scale,
      desc: 'Contratos, Faturamento & Fluxo de Caixa',
      color: 'text-dept-adm-soft',
    },
    {
      id: 'gente',
      name: 'Gente & Gestão',
      href: '/setores/gente',
      icon: Users,
      desc: 'Processo Seletivo, Onboarding & PDI',
      color: 'text-dept-gente-soft',
    },
    {
      id: 'midias',
      name: 'Mídias & Marketing',
      href: '/setores/midias',
      icon: Palette,
      desc: 'Produção de Conteúdo & Calendário Editorial',
      color: 'text-dept-midias-soft',
    },
  ];

  return (
    <>
      <header className=" bg-surface-raised border-b border-border sticky top-0 z-30">
        <div className="px-4 lg:px-6 py-2.5 flex items-center justify-between gap-4">
          {/* Brand Logo & Title */}
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/" className="flex items-center gap-3 group min-w-0 shrink-0">
              <div className="w-9 h-9 rounded-control bg-surface-sunken border border-border p-1.5 flex items-center justify-center overflow-hidden">
                <img src="/brand/scitec-icon.png" alt="SciTec jr." className="w-full h-full object-contain" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">SciTec jr. OS</p>
                <p title={pipeName || undefined} className="text-sm lg:text-base font-semibold text-fg tracking-tight mt-0.5 truncate max-w-[140px] sm:max-w-[160px] 2xl:max-w-[260px]">
                  {pipeName || 'Sistema Integrado da EJ'}
                </p>
              </div>
            </Link>

            {/* Navigation Tabs (Desktop xl+) */}
            <nav className="hidden xl:flex items-center gap-0.5 2xl:gap-1 bg-surface-sunken p-1 rounded-control border border-border">
              {/* Abas principais (xl+): rótulos a partir de xl; "Tarefas" curto entre 1280 e 1535px; Equipe e Painéis só inline a partir de 2xl */}
              <NavLink href="/" active={isHomeActive} label="Início" icon={Home} />

              {/* Workspaces / Setores Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  aria-label="Setores"
                  title="Setores"
                  aria-expanded={isSectorDropdownOpen}
                  onClick={() => setIsSectorDropdownOpen(!isSectorDropdownOpen)}
                  className={`px-2 2xl:px-3 min-h-10 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${isAnySectorActive
                    ? 'bg-primary-subtle text-primary-soft'
                    : 'text-fg-muted hover:text-fg hover:bg-surface-hover'
                    }`}
                >
                  <Layers className="w-3.5 h-3.5 text-fg-muted" aria-hidden="true" />
                  <span className="hidden xl:inline">Setores</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${isSectorDropdownOpen ? 'rotate-180' : ''
                      }`}
                  />
                </button>

                {isSectorDropdownOpen && (
                  <div
                    onMouseLeave={() => setIsSectorDropdownOpen(false)}
                    className="absolute left-0 mt-2 w-72 bg-surface-raised border border-border rounded-card shadow-overlay p-2 z-50 animate-fadeIn"
                  >
                    <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-muted border-b border-border mb-1">
                      Diretorias & Áreas de Trabalho
                    </div>

                    {sectors.map((sec) => {
                      const Icon = sec.icon;
                      const isActive =
                        (sec.id === 'negocios' && isNegociosActive) ||
                        (sec.id === 'admjurfin' && isAdmJurFinActive) ||
                        (sec.id === 'gente' && isGenteActive) ||
                        (sec.id === 'midias' && isMidiasActive);

                      return (
                        <Link
                          key={sec.id}
                          href={sec.href}
                          onClick={() => setIsSectorDropdownOpen(false)}
                          className={`flex items-start gap-2.5 p-2.5 rounded-control transition-all ${isActive
                            ? 'bg-primary-subtle text-primary-soft border border-border'
                            : 'hover:bg-surface-hover text-fg-muted hover:text-fg'
                            }`}
                        >
                          <div className={`p-1.5 rounded-lg bg-surface border border-border ${sec.color}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-semibold text-xs text-fg">{sec.name}</div>
                            <div className="text-[11px] text-fg-muted leading-tight mt-0.5">
                              {sec.desc}
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>

              <NavLink
                href="/requests"
                active={isRequestsActive}
                label="Solicitações"
                icon={Send}
                badge={pendingRequestsCount > 0 ? pendingRequestsCount : undefined}
              />
              <NavLink href="/tasks" active={isTasksActive} label="Minhas Tarefas" shortLabel="Tarefas" icon={CheckSquare} />
              <NavLink href="/team" active={isTeamActive} label="Equipe" icon={Users} only2xl />
              <NavLink href="/paineis" active={isPaineisActive} label="Painéis" icon={LayoutDashboard} only2xl />

              {/* Itens de menor uso: só abaixo de 2xl */}
              <div className="relative 2xl:hidden">
                <button
                  type="button"
                  aria-label="Mais"
                  title="Mais"
                  aria-expanded={isMoreOpen}
                  onClick={() => setIsMoreOpen(!isMoreOpen)}
                  className={`px-2 min-h-10 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                    isTeamActive || isPaineisActive ? 'bg-primary-subtle text-primary-soft' : 'text-fg-muted hover:text-fg hover:bg-surface-hover'
                  }`}
                >
                  <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Mais</span>
                </button>
                {isMoreOpen && (
                  <div className="absolute right-0 mt-2 w-44 bg-surface-raised border border-border rounded-card shadow-overlay p-1.5 z-50">
                    <Link href="/team" onClick={() => setIsMoreOpen(false)} className="flex items-center gap-2.5 px-3 min-h-10 rounded-control text-xs font-semibold text-fg hover:bg-surface-hover">
                      <Users className="w-4 h-4" aria-hidden="true" /> Equipe
                    </Link>
                    <Link href="/paineis" onClick={() => setIsMoreOpen(false)} className="flex items-center gap-2.5 px-3 min-h-10 rounded-control text-xs font-semibold text-fg hover:bg-surface-hover">
                      <LayoutDashboard className="w-4 h-4" aria-hidden="true" /> Painéis
                    </Link>
                  </div>
                )}
              </div>
            </nav>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {onSearchChange && (
              <div className="relative hidden md:block">
                <Search className="w-3.5 h-3.5 text-fg-muted absolute left-3 top-3" aria-hidden="true" />
                <Input
                  type="text"
                  aria-label="Buscar no funil" placeholder="Buscar no funil..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className="pl-8 pr-3 w-28 2xl:w-44"
                />
              </div>
            )}

            {onRefresh && (
              <button
                onClick={onRefresh}
                title="Atualizar dados"
                aria-label="Atualizar dados"
                className="min-w-10 min-h-10 inline-flex items-center justify-center p-1.5 text-fg-muted hover:text-fg rounded-control bg-surface-raised hover:bg-surface-hover border border-border transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-fg-muted' : ''}`} />
              </button>
            )}

            {/* Global Button: Nova Solicitação (hidden on small screens, accessible via mobile menu) */}
            <button
              onClick={() => setIsCreateRequestOpen(true)}
              className="hidden sm:flex min-h-10 px-3 py-1.5 text-xs font-semibold text-fg bg-surface-raised hover:bg-surface-hover border border-border-strong rounded-control items-center gap-1.5 transition-all"
              title="Criar solicitação entre diretorias"
              aria-label="Nova solicitação"
            >
              <Send className="w-3.5 h-3.5 text-fg-muted" />
              <span className="hidden 2xl:inline">Nova solicitação</span>
            </button>

            {/* Optional New Card Button */}
            {onNewCardClick && (
              <Button size="sm" onClick={onNewCardClick} aria-label="Novo card" title="Novo card">
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Novo Card</span>
              </Button>
            )}

            {/* Profile Switcher */}
            <div className="pl-1 border-l border-border">
              <ProfileSwitcher />
            </div>

            {/* Mobile & Tablet Hamburger Toggle */}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label={isMobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
              aria-expanded={isMobileMenuOpen}
              className="min-w-10 min-h-10 inline-flex items-center justify-center p-1.5 text-fg-muted hover:text-fg rounded-control bg-surface-raised hover:bg-surface-hover border border-border transition-colors xl:hidden relative"
            >
              {isMobileMenuOpen ? (
                <X className="w-4 h-4 text-fg-muted" />
              ) : (
                <Menu className="w-4 h-4 text-fg-muted" />
              )}
              {pendingRequestsCount > 0 && !isMobileMenuOpen && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-warning ring-2 ring-border-strong" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Slide-down Navigation Menu */}
        {isMobileMenuOpen && (
          <div className="xl:hidden bg-surface border-b border-border px-4 py-3 space-y-3 animate-fadeIn shadow-overlay">
            {onSearchChange && (
              <div className="relative md:hidden pb-1">
                <Search className="w-3.5 h-3.5 text-fg-muted absolute left-3 top-3" aria-hidden="true" />
                <Input
                  type="text"
                  aria-label="Buscar no funil" placeholder="Buscar no funil..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className="w-full pl-8 pr-3"
                />
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <Link
                href="/"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 text-xs font-semibold rounded-control flex items-center gap-2 transition-all ${isHomeActive
                  ? 'bg-primary-subtle text-primary-soft'
                  : 'bg-surface-raised text-fg-muted hover:text-fg hover:bg-surface-hover border border-border'
                  }`}
              >
                <Home className="w-3.5 h-3.5" /> Início
              </Link>

              <Link
                href="/requests"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 text-xs font-semibold rounded-control flex items-center justify-between gap-1 transition-all ${isRequestsActive
                  ? 'bg-primary-subtle text-primary-soft'
                  : 'bg-surface-raised text-fg-muted hover:text-fg hover:bg-surface-hover border border-border'
                  }`}
              >
                <div className="flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-fg-muted" /> Solicitações
                </div>
                {pendingRequestsCount > 0 && (
                  <span className="bg-warning-subtle text-warning-soft text-[11px] px-1.5 py-0.2 rounded-full border border-warning/40">
                    {pendingRequestsCount}
                  </span>
                )}
              </Link>

              <Link
                href="/tasks"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 text-xs font-semibold rounded-control flex items-center gap-2 transition-all ${isTasksActive
                  ? 'bg-primary-subtle text-primary-soft'
                  : 'bg-surface-raised text-fg-muted hover:text-fg hover:bg-surface-hover border border-border'
                  }`}
              >
                <CheckSquare className="w-3.5 h-3.5 text-fg-muted" /> Tarefas
              </Link>

              <Link
                href="/team"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 text-xs font-semibold rounded-control flex items-center gap-2 transition-all ${isTeamActive
                  ? 'bg-primary-subtle text-primary-soft'
                  : 'bg-surface-raised text-fg-muted hover:text-fg hover:bg-surface-hover border border-border'
                  }`}
              >
                <Users className="w-3.5 h-3.5 text-fg-muted" /> Equipe
              </Link>

              <Link
                href="/paineis"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 text-xs font-semibold rounded-control flex items-center gap-2 transition-all ${isPaineisActive
                    ? 'bg-primary-subtle text-primary-soft'
                    : 'bg-surface-raised text-fg-muted hover:text-fg hover:bg-surface-hover border border-border'
                  }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5 text-fg-muted" /> Painéis
              </Link>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsCreateRequestOpen(true);
                }}
                className="px-3 py-2 text-xs font-semibold rounded-control bg-surface-raised border border-border text-fg-muted hover:text-fg hover:bg-surface-hover flex items-center gap-1.5 transition-all text-left"
              >
                <Send className="w-3.5 h-3.5 text-fg-muted" /> Nova Solicitação
              </button>
            </div>

            {/* Mobile Workspaces list */}
            <div className="pt-2 border-t border-border/80">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted mb-1.5 px-1">
                Workspaces por Diretoria
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {sectors.map((sec) => {
                  const Icon = sec.icon;
                  return (
                    <Link
                      key={sec.id}
                      href={sec.href}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="p-2 rounded-control bg-surface-raised border border-border hover:bg-surface-hover flex items-center gap-2 text-xs text-fg-muted hover:text-fg transition-all"
                    >
                      <Icon className={`w-3.5 h-3.5 ${sec.color}`} />
                      <span className="truncate">{sec.name}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Global Create Request Modal */}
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
