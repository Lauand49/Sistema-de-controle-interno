'use client';

import React from 'react';
import { LayoutDashboard, type LucideIcon } from 'lucide-react';
import { PeriodSelector } from './PeriodSelector';
import { PageHeader } from '@/components/ui/Display';

/**
 * Moldura das Telas_Paineis: `h1` do painel (a barra superior e a navegação entre visões vêm de `app/paineis/layout.tsx`) e, opcionalmente, o seletor de Periodo.
 * Com `showPeriod`, a página precisa estar dentro de `<Suspense>` (usa `useSearchParams`).
 */
export function DashboardShell({
  title,
  subtitle,
  icon: Icon = LayoutDashboard,
  showPeriod = true,
  actions,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: LucideIcon;
  showPeriod?: boolean;
  /** Conteúdo extra no cabeçalho (ex.: links). */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col bg-surface text-fg">
      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        <PageHeader
          icon={Icon}
          title={title}
          subtitle={subtitle}
          actions={
            showPeriod || actions ? (
              <>
                {actions}
                {showPeriod ? <PeriodSelector /> : null}
              </>
            ) : undefined
          }
        />
        {children}
      </main>
    </div>
  );
}
