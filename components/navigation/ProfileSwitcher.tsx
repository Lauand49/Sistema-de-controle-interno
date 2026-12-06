'use client';
import React, { useState, useRef, useEffect } from 'react';
import { ButtonLink } from '@/components/ui/Button';
import { useProfile } from '@/contexts/ProfileContext';
import { ChevronsUpDown, LogOut, LogIn } from 'lucide-react';
import { PersonTypeBadge } from '@/components/ui/PersonTypeBadge';
import { getUserCargoTitle } from '@/types';
import { toast } from 'sonner';
import { ThemeSelector } from '@/components/ui/ThemeSelector';
import { cn } from '@/lib/ui/format';

/**
 * Perfil no rodapé da barra lateral: avatar, nome e cargo; o menu traz a aparência (tema) e "Sair da conta".
 * `compact` = faixa de ícones (só o avatar; o menu abre ao lado).
 */
export const ProfileSwitcher: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { currentProfile, logout, loading } = useProfile();
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-2 rounded-control bg-surface-sunken border border-border animate-pulse">
        <div className="w-8 h-8 rounded-lg bg-surface-hover" />
        {!compact && <div className="w-24 h-3 bg-surface-hover rounded" />}
      </div>
    );
  }

  if (!currentProfile) {
    return (
      <ButtonLink size="sm" href="/login">
        <LogIn className="w-3.5 h-3.5" aria-hidden="true" /> {!compact && 'Entrar'}
      </ButtonLink>
    );
  }

  const avatar =
    currentProfile.avatar ||
    `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(currentProfile.name)}`;
  const cargo = getUserCargoTitle(currentProfile);

  return (
    <div className="relative" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((o) => !o)}
        aria-label={`Menu do perfil de ${currentProfile.name}`}
        aria-haspopup="true"
        aria-expanded={isOpen}
        title={`${currentProfile.name} · ${cargo}`}
        className={cn(
          'flex items-center gap-2.5 w-full min-h-12 p-2 rounded-control text-left transition-colors',
          'border border-border bg-surface-sunken hover:bg-surface-hover hover:border-border-strong',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
          compact && 'justify-center',
        )}
      >
        <img src={avatar} alt="" className="w-8 h-8 shrink-0 rounded-lg object-cover border border-border-strong" />
        {!compact && (
          <>
            <span className="flex flex-col min-w-0 flex-1 text-xs leading-tight">
              <span className="font-semibold text-fg truncate">{currentProfile.name}</span>
              <span className="text-[11px] text-fg-muted truncate">{cargo}</span>
            </span>
            <ChevronsUpDown aria-hidden="true" className="shrink-0 w-3.5 h-3.5 text-fg-muted" />
          </>
        )}
      </button>

      {isOpen && (
        <div
          className={cn(
            'absolute z-50 w-64 max-w-[calc(100vw-2rem)] rounded-card bg-surface-overlay border border-border shadow-overlay p-2',
            compact ? 'left-full bottom-0 ml-2' : 'bottom-full left-0 mb-2',
          )}
        >
          <div className="p-3 border-b border-border bg-surface-sunken/60 rounded-control mb-1">
            <div className="flex items-center gap-2.5">
              <img src={avatar} alt={currentProfile.name} className="w-10 h-10 shrink-0 rounded-control object-cover border border-border-strong" />
              <div className="min-w-0">
                <div className="font-semibold text-xs text-fg truncate">{currentProfile.name}</div>
                <div className="text-[11px] text-fg-muted truncate">{currentProfile.email}</div>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  <PersonTypeBadge type={currentProfile.personType} />
                  <span className="text-[11px] font-semibold text-fg">{cargo}</span>
                </div>
              </div>
            </div>
          </div>
          <div className="py-2 px-1 border-b border-border">
            <ThemeSelector />
          </div>
          <div className="pt-1.5">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                toast.info('Encerrando sessão...');
                logout();
              }}
              className="flex items-center gap-2.5 w-full min-h-10 px-3 text-xs font-semibold text-danger-soft hover:bg-danger-subtle rounded-control transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" /> Sair da conta
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
