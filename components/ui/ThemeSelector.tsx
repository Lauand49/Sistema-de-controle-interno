'use client';
import React from 'react';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { cn } from '@/lib/ui/format';
import type { ThemePreference } from '@/lib/theme';

const OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string; hint: string; icon: LucideIcon }> = [
  { value: 'light', label: 'Claro', hint: 'Tema claro', icon: Sun },
  { value: 'dark', label: 'Escuro', hint: 'Tema escuro', icon: Moon },
  { value: 'system', label: 'Sistema', hint: 'Usar configuração do sistema', icon: Monitor },
];

/**
 * Escolha de aparência: Claro, Escuro ou Usar configuração do sistema. Grupo de opções (radiogroup) navegável
 * por setas; a escolha é aplicada na hora e guardada no navegador (ver contexts/ThemeContext.tsx).
 */
export const ThemeSelector: React.FC<{ className?: string; label?: string }> = ({ className, label = 'Aparência' }) => {
  const { preference, setPreference } = useTheme();
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = OPTIONS.findIndex((o) => o.value === preference);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % OPTIONS.length;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + OPTIONS.length) % OPTIONS.length;
    if (next >= 0) {
      e.preventDefault();
      setPreference(OPTIONS[next].value);
      (e.currentTarget.querySelectorAll('[role="radio"]')[next] as HTMLElement | undefined)?.focus();
    }
  };
  return (
    <div className={className}>
      <p className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">{label}</p>
      <div
        role="radiogroup"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="grid grid-cols-3 gap-1 rounded-control bg-surface-sunken p-1 border border-border"
      >
        {OPTIONS.map(({ value, label: text, hint, icon: Icon }) => {
          const active = preference === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              title={hint}
              aria-label={value === 'system' ? hint : undefined}
              onClick={() => setPreference(value)}
              className={cn(
                'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                active ? 'bg-surface-raised text-fg shadow-card border border-border' : 'border border-transparent text-fg-muted hover:text-fg hover:bg-surface-hover',
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
