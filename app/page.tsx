'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { useProfile } from '@/contexts/ProfileContext';
import {
  LayoutDashboard,
  Kanban,
  Wrench,
  TrendingUp,
  Users,
  Building2,
  ArrowRight,
  Zap,
  CheckSquare,
  Scale,
  Palette,
  Send,
  Calendar,
  DollarSign,
  Receipt,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Pipe, CrossDeptRequest } from '@/types';
import { PageHeader, StatCard } from '@/components/ui/Display';

export default function HomeDashboard() {
  const { currentProfile } = useProfile();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    activeCards: 0,
    proposals: 0,
    won: 0,
    pendingLeads: 0,
    pendingRequests: 0,
  });
  const [recentRequests, setRecentRequests] = useState<CrossDeptRequest[]>([]);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const [pipesRes, leadsRes, reqsRes] = await Promise.all([
          fetch('/api/pipes'),
          fetch('/api/tools/leads'),
          fetch('/api/requests?status=PENDING'),
        ]);

        let activeCards = 0;
        let proposals = 0;
        let won = 0;

        if (pipesRes.ok) {
          const pipesData: Pipe[] = await pipesRes.json();
          pipesData.forEach((pipe) => {
            pipe.phases.forEach((phase) => {
              activeCards += phase.cards.length;
              if (phase.name.toLowerCase().includes('proposta')) {
                proposals += phase.cards.length;
              }
              if (
                phase.name.toLowerCase().includes('ganho') ||
                phase.name.toLowerCase().includes('fechado')
              ) {
                won += phase.cards.length;
              }
            });
          });
        }

        let pendingLeads = 0;
        if (leadsRes.ok) {
          const leadsData = await leadsRes.json();
          pendingLeads = leadsData.stats?.pending || 0;
        }

        let pendingRequests = 0;
        if (reqsRes.ok) {
          const reqsData = await reqsRes.json();
          if (Array.isArray(reqsData)) {
            pendingRequests = reqsData.length;
            setRecentRequests(reqsData.slice(0, 3));
          }
        }

        setMetrics({
          activeCards,
          proposals,
          won,
          pendingLeads,
          pendingRequests,
        });
      } catch (error) {
        console.error('Erro ao carregar métricas:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();
  }, []);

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
          subtitle="Visão geral dos processos, leads e solicitações da empresa júnior."
          actions={<img src="/brand/mascote.png" alt="Mascote SciTec jr." className="h-16 w-auto object-contain" />}
        />
        {/* Global Metrics Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <StatCard label="Cards Ativos" icon={Kanban} tone="default" value={loading ? '--' : metrics.activeCards} />
          <StatCard label="Propostas" icon={TrendingUp} tone="default" value={loading ? '--' : metrics.proposals} />
          <StatCard label="Fechado/Ganho" icon={Building2} tone="success" value={loading ? '--' : metrics.won} />
          <StatCard label="Leads Triagem" icon={Users} tone="default" value={loading ? '--' : metrics.pendingLeads} />
          <StatCard label="Solicitações entre setores" icon={Send} tone="danger" value={loading ? '--' : metrics.pendingRequests} className="col-span-2 lg:col-span-1" />
        </div>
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

        {/* RECENT CROSS-DEPT REQUESTS PREVIEW */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-primary-soft flex items-center gap-2">
              <Send className="w-4 h-4 text-primary-soft" /> Central de Solicitações Intersetoriais
            </h3>
            <Link
              href="/requests"
              className="text-xs font-semibold text-primary-soft hover:text-primary-soft flex items-center gap-1 transition-colors"
            >
              Ver Todas as Solicitações <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="rounded-card bg-surface-raised/60 border border-border p-4 space-y-3">
            {recentRequests.length === 0 ? (
              <div className="p-6 text-center text-xs text-fg-muted">
                Nenhuma solicitação pendente no momento.
              </div>
            ) : (
              recentRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3.5 rounded-control bg-surface-sunken/80 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-fg">{req.title}</span>
                      <span className="text-[11px] text-primary-soft font-semibold">
                        {req.fromDept} <ArrowRight className="inline w-3 h-3" aria-label="para" /> {req.toDept}
                      </span>
                    </div>
                    <p className="text-fg-muted text-[11px] line-clamp-1">{req.description}</p>
                  </div>

                  <Link
                    href="/requests"
                    className="px-3 py-1.5 rounded-lg bg-surface-hover hover:bg-primary-subtle text-primary-soft text-[11px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    Atender <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              ))
            )}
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
