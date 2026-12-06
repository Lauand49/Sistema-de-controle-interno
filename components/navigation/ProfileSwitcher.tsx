'use client';
import { ButtonLink } from '@/components/ui/Button';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useProfile } from '@/contexts/ProfileContext';
import { ChevronDown, Users, LogOut, CheckSquare, LogIn } from 'lucide-react';
import { PersonTypeBadge } from '@/components/ui/PersonTypeBadge';
import { getUserCargoTitle } from '@/types';
import { toast } from 'sonner';
import { ThemeSelector } from '@/components/ui/ThemeSelector';

export const ProfileSwitcher: React.FC = () => {
  const { currentProfile, logout, loading } = useProfile();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-control bg-surface-raised/60 border border-border animate-pulse">
        <div className="w-7 h-7 rounded-lg bg-surface-hover" />
        <div className="w-20 h-3 bg-surface-hover rounded" />
      </div>
    );
  }

  if (!currentProfile) {
    return (
      <ButtonLink size="sm" href="/login">
        <LogIn className="w-3.5 h-3.5" /> Entrar
      </ButtonLink>
    );
  }

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label={`Menu do perfil de ${currentProfile.name}`}
        aria-expanded={isOpen}
        className="flex items-center gap-2.5 px-2 sm:px-3 min-h-10 max-w-[10rem] xl:max-w-[11rem] 2xl:max-w-[20rem] rounded-control bg-surface-raised/90 hover:bg-surface-hover border border-border hover:border-border-strong transition-all text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        title={`${currentProfile.name} · ${getUserCargoTitle(currentProfile)}`}
      >
        <div className="relative shrink-0">
          <img
            src={
              currentProfile.avatar ||
              `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                currentProfile.name
              )}`
            }
            alt={currentProfile.name}
            className="w-8 h-8 rounded-lg object-cover border border-border-strong"
          />
          <div className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-success ring-2 ring-border-strong" />
        </div>

        <div className="hidden lg:flex flex-col min-w-0 text-xs leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-fg min-w-0 truncate" title={currentProfile.name}>
              {currentProfile.name}
            </span>
            <PersonTypeBadge type={currentProfile.personType} className="hidden 2xl:inline-flex shrink-0" />
          </div>
          <span className="text-[11px] text-fg-muted truncate font-medium">
            {getUserCargoTitle(currentProfile)}
          </span>
        </div>

        <ChevronDown
          aria-hidden="true"
          className={`shrink-0 w-3.5 h-3.5 text-fg-muted transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-card bg-surface-raised border border-border shadow-overlay p-2 z-50">
          {/* User Details Header */}
          <div className="p-3 border-b border-border bg-surface-sunken/60 rounded-control mb-1">
            <div className="flex items-center gap-2.5">
              <img
                src={
                  currentProfile.avatar ||
                  `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                    currentProfile.name
                  )}`
                }
                alt={currentProfile.name}
                className="w-10 h-10 shrink-0 rounded-control object-cover border border-border-strong"
              />
              <div className="min-w-0">
                <div className="font-semibold text-xs text-fg truncate">{currentProfile.name}</div>
                <div className="text-[11px] text-fg-muted truncate">{currentProfile.email}</div>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  <PersonTypeBadge type={currentProfile.personType} />
                  <span className="text-[11px] font-semibold text-fg">
                    {getUserCargoTitle(currentProfile)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="py-1 space-y-1">
            <Link
              href="/tasks"
              onClick={() => setIsOpen(false)}
              className="w-full flex items-center gap-2.5 px-3 min-h-10 rounded-control text-xs text-fg-muted hover:text-fg hover:bg-surface-hover/80 transition-colors min-h-10"
            >
              <CheckSquare className="w-4 h-4 shrink-0 text-fg-muted" aria-hidden="true" /> Minhas Tarefas
            </Link>

            <Link
              href="/team"
              onClick={() => setIsOpen(false)}
              className="w-full flex items-center gap-2.5 px-3 min-h-10 rounded-control text-xs text-fg-muted hover:text-fg hover:bg-surface-hover/80 transition-colors"
            >
              <Users className="w-4 h-4 shrink-0 text-info" aria-hidden="true" /> Equipe & Membros
            </Link>
          </div>

          <div className="py-2 px-1 border-t border-border mt-1">
            <ThemeSelector />
          </div>
          <div className="pt-1.5 border-t border-border mt-1">
            <button
              onClick={() => {
                setIsOpen(false);
                toast.info('Encerrando sessão...');
                logout();
              }}
              className="flex items-center gap-2.5 w-full min-h-10 px-3 text-xs font-semibold text-danger-soft hover:text-danger-soft hover:bg-danger-subtle rounded-control transition-colors text-left"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" /> Sair da conta
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
