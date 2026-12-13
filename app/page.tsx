'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { useProfile } from '@/contexts/ProfileContext';
import {
  Wrench,
  Users,
  Building2,
  ArrowRight,
  Zap,
  CheckSquare,
  Scale,
  Palette,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/Display';
import { PeriodSelector, usePeriodo } from '@/components/dashboards/PeriodSelector';
import { HomeOverview } from '@/components/home/HomeOverview';

export default function HomeDashboard() {
  return (
    <Suspense fallback={null}>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const { currentProfile } = useProfile();
  const { periodo, ready } = usePeriodo();

  const sectorWorkspaces = [
    {
      id: 'negocios',
      name: 'Negócios & Comercial',
      desc: 'CRM de Vendas, Prospecção B2B, Diagnóstico Técnico e Precificação de Projetos.',
      icon: Building2,
      href: '/setores/negocios',
      badge: 'Comercial & Vendas',
      color: 'bg-surface-raised border-dept-neg/30 hover:border-dept-neg/40',
      iconColor: 'bg-dept-neg-subtle border-dept-neg/30 text-dept-neg-soft',
    },
    {
      id: 'admjurfin',
      name: 'AdmJurFin',
      desc: 'Emissão de Contratos, Minutas, Faturamento, Cobranças e Fluxo de Caixa Integrado.',
      icon: Scale,
      href: '/setores/admjurfin',
      badge: 'Jurídico & Financeiro',
      color: 'bg-surface-raised border-dept-adm/30 hover:border-dept-adm/40',
      iconColor: 'bg-dept-adm-subtle border-dept-adm/30 text-dept-adm-soft',
    },
    {
      id: 'gente',
      name: 'Gente & Gestão',
      desc: 'Processo Seletivo de Trainees, Onboarding, Ciclos de PDI e Acompanhamento 360.',
      icon: Users,
      href: '/setores/gente',
      badge: 'Gestão de Pessoas & RH',
      color: 'bg-surface-raised border-dept-gente/30 hover:border-dept-gente/40',
      iconColor: 'bg-dept-gente-subtle border-dept-gente/30 text-dept-gente-soft',
    },
    {
      id: 'midias',
      name: 'Mídias & Marketing',
      desc: 'Produção de Conteúdo, Criação de Artes/Copy, Calendário Editorial e Redes.',
      icon: Palette,
      href: '/setores/midias',
      badge: 'Marketing & Design',
      color: 'bg-surface-raised border-dept-midias/30 hover:border-dept-midias/40',
      iconColor: 'bg-dept-midias-subtle border-dept-midias/30 text-dept-midias-soft',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      <SciTecNavbar />

      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        <PageHeader
          title="ScitecJr"
          subtitle="O que precisa da sua atenção hoje: reuniões, propostas, tarefas e projetos."
          actions={
            <>
              <PeriodSelector />
              <img src="/brand/mascote.png" alt="Mascote SciTec jr." className="hidden h-16 w-auto object-contain sm:block" />
            </>
          }
        />

        <HomeOverview periodo={ready ? periodo : null} />

        {/* WORKSPACES POR DIRETORIA / SETOR */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-primary-soft flex items-center gap-2">
              <Zap className="w-4 h-4 text-primary-soft" /> Diretorias & Workspaces Especializados
            </h3>
            <span className="text-xs text-fg-muted font-medium">4 Setores Ativos</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {sectorWorkspaces.map((sec) => {
              const Icon = sec.icon;
              return (
                <Link key={sec.id} href={sec.href} className="group block h-full">
                  <div
                    className={`h-full rounded-card p-6 border ${sec.color} transition-all duration-300 relative overflow-hidden flex flex-col justify-between shadow-card group-hover:shadow-overlay`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className={`p-3 rounded-control border ${sec.iconColor}`}>
                          <Icon className="w-6 h-6" />
                        </div>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-surface-sunken/80 border border-border-strong text-fg">
                          {sec.badge}
                        </span>
                      </div>

                      <div>
                        <h4 className="text-lg font-semibold text-fg group-hover:text-primary-soft transition-colors">
                          {sec.name}
                        </h4>
                        <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                          {sec.desc}
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 pt-3 border-t border-border/80 flex items-center justify-between text-xs text-fg-muted group-hover:text-fg transition-colors">
                      <span className="font-medium text-[11px]">Acessar Workspace</span>
                      <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Global Quick Utilities */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <Link
            href="/tasks"
            className="p-4 rounded-control bg-surface-raised/40 border border-border hover:border-success/40 flex items-center gap-3 transition-all"
          >
            <div className="p-2 rounded-lg bg-success-subtle text-success-soft">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <h5 className="text-xs font-semibold text-fg">Minhas Tarefas</h5>
              <p className="text-[11px] text-fg-muted">Tarefas atribuídas nominalmente</p>
            </div>
          </Link>

          {(() => {
            const userDept = currentProfile?.departmentCode ?? null;
            const isSectorUser = Boolean(userDept);
            const toolsHref = userDept ? `/setores/${userDept.toLowerCase()}?tab=TOOLS` : '/tools';
            const sectorName =
              userDept === 'NEGOCIOS'
                ? 'Negócios'
                : userDept === 'ADMJURFIN'
                ? 'AdmJurFin'
                : userDept === 'MIDIAS'
                ? 'Mídias'
                : userDept === 'GENTE'
                ? 'Gente'
                : null;

            return (
              <Link
                href={toolsHref}
                className="p-4 rounded-control bg-surface-raised/40 border border-border hover:border-primary/40 flex items-center gap-3 transition-all"
              >
                <div className="p-2 rounded-lg bg-primary-subtle text-primary-soft">
                  <Wrench className="w-5 h-5" />
                </div>
                <div>
                  <h5 className="text-xs font-semibold text-fg">
                    {sectorName ? `Ferramentas de ${sectorName}` : 'Ferramentas dos Setores'}
                  </h5>
                  <p className="text-[11px] text-fg-muted">
                    {sectorName ? 'Utilitários exclusivos do seu setor' : 'Módulos operacionais de cada diretoria'}
                  </p>
                </div>
              </Link>
            );
          })()}

          <Link
            href="/team"
            className="p-4 rounded-control bg-surface-raised/40 border border-border hover:border-info/40 flex items-center gap-3 transition-all"
          >
            <div className="p-2 rounded-lg bg-info-subtle text-info-soft">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h5 className="text-xs font-semibold text-fg">Equipe & Membros</h5>
              <p className="text-[11px] text-fg-muted">Perfis internos e diretoria</p>
            </div>
          </Link>
        </div>
      </main>
    </div>
  );
}
