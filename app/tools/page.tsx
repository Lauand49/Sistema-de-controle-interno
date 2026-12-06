'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { useProfile } from '@/contexts/ProfileContext';
import { canUseNegociosTools, canViewUnit } from '@/lib/permissions';
import {
  Briefcase,
  Scale,
  Palette,
  Users,
  Wrench,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Zap,
  Lock,
  Calculator,
  Filter,
  FileSpreadsheet,
  DollarSign,
  Calendar,
  Award,
  Pickaxe,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/Display';

export default function ToolsHubPage() {
  const { currentProfile } = useProfile();
  const router = useRouter();
  const showLeadMiner = canUseNegociosTools(currentProfile);
  const userDept = currentProfile?.departmentCode ?? null;

  const sectorTools = [
    {
      id: 'negocios',
      name: 'Negócios',
      slug: 'negocios',
      deptCode: 'NEGOCIOS',
      color: 'purple',
      icon: Briefcase,
      summary: 'Comercial, Prospecção e Vendas',
      tagline: 'Ferramentas de Simulação, Precificação e Gestão de Leads Comerciais',
      features: [
        'Motor de Precificação Científica de Projetos (Valor/Hora & Modificadores)',
        'Triagem Rápida de Leads Comerciais (Aprovar / Descartar)',
        'Planilha Dinâmica de Importação e Anotação de Leads (Excel / CSV)',
        'Gerador de Propostas Comerciais com IA',
        'Disparador & Automação de WhatsApp SciTec',
        'Minerador de Leads B2B',
      ],
      activeCount: 4,
      totalCount: 6,
      borderColor: 'border-dept-neg/40 hover:border-dept-neg/40',
      badgeColor: 'bg-dept-neg-subtle text-dept-neg-soft border-dept-neg/30',
      btnColor: 'bg-dept-neg hover:bg-dept-neg-hover ',
    },
    {
      id: 'admjurfin',
      name: 'AdmJurFin',
      slug: 'admjurfin',
      deptCode: 'ADMJURFIN',
      color: 'blue',
      icon: Scale,
      summary: 'Administrativo, Jurídico e Financeiro',
      tagline: 'Gestão Orçamentária, Minutas Contratuais e Emissão de Recibos PJ',
      features: [
        'Painel Financeiro & Extrato Operacional em Tempo Real',
        'Gerador de Minutas Contratuais & Termos de Parceria',
        'Emissor de Faturas, Recibos PJ e Comprovantes',
        'Simulador Tributário & Retenções ME / EPP / Simples Nacional',
      ],
      activeCount: 4,
      totalCount: 4,
      borderColor: 'border-dept-adm/40 hover:border-dept-adm/40',
      badgeColor: 'bg-dept-adm-subtle text-dept-adm-soft border-dept-adm/30',
      btnColor: 'bg-dept-adm hover:bg-dept-adm/90 ',
    },
    {
      id: 'midias',
      name: 'Mídias',
      slug: 'midias',
      deptCode: 'MIDIAS',
      color: 'pink',
      icon: Palette,
      summary: 'Marketing, Produção e Design',
      tagline: 'Calendário Editorial, Brand Kit SciTec e Criação de Conteúdo',
      features: [
        'Calendário Editorial e Planejamento de Postagens',
        'Brand Kit & Repositório de Ativos Visuais SciTec',
        'Gerador de Briefings de Conteúdo & Copywriting com IA',
        'Central de Links e Campanhas de Divulgação',
      ],
      activeCount: 4,
      totalCount: 4,
      borderColor: 'border-dept-midias/40 hover:border-dept-midias/40',
      badgeColor: 'bg-dept-midias-subtle text-dept-midias-soft border-dept-midias/30',
      btnColor: 'bg-dept-midias hover:bg-dept-midias/90 ',
    },
    {
      id: 'gente',
      name: 'Gente',
      slug: 'gente',
      deptCode: 'GENTE',
      color: 'emerald',
      icon: Users,
      summary: 'Gestão de Pessoas, RH e Desempenho',
      tagline: 'Ocupação de Equipe, PDI, Avaliações 360° e Banco de Horas',
      features: [
        'Painel de Ocupação & Plano de Desenvolvimento Individual (PDI)',
        'Calculadora de Banco de Horas e Produtividade',
        'Matriz de Avaliação de Desempenho 360°',
        'Emissor de Certificados e Declarações de Membro SciTec',
      ],
      activeCount: 4,
      totalCount: 4,
      borderColor: 'border-dept-gente/40 hover:border-dept-gente/40',
      badgeColor: 'bg-dept-gente-subtle text-dept-gente-soft border-dept-gente/30',
      btnColor: 'bg-dept-gente hover:bg-dept-gente/90 ',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      <SciTecNavbar />

      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        <PageHeader
          icon={Wrench}
          title="Hub de Ferramentas SciTec jr."
          subtitle="As ferramentas são integradas e exclusivas de cada diretoria, acessíveis na aba Ferramentas de cada setor."
        />
        {/* Card ativo: Minerador de Leads (Negócios) */}
        {showLeadMiner && (
          <Link
            href="/tools/lead-miner"
            aria-label="Abrir Minerador de Leads"
            onKeyDown={(e) => {
              // Enter já é nativo em <a>; Espaço precisa ser tratado.
              if (e.key === ' ' || e.key === 'Spacebar') {
                e.preventDefault();
                router.push('/tools/lead-miner');
              }
            }}
            className="group block rounded-card p-6 border border-border bg-surface-raised/80 hover:border-primary/40 hover:shadow-card transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-control border bg-primary-subtle text-primary-soft border-primary/30">
                  <Pickaxe className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h4 className="text-lg font-semibold text-fg group-hover:text-primary-soft transition-colors">
                      Minerador de Leads
                    </h4>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-success-subtle text-success-soft border border-success/40">
                      ● Ativo
                    </span>
                  </div>
                  <p className="text-xs text-fg-muted leading-relaxed max-w-2xl">
                    Negócios · Mineração de empresas por bairro e nicho, análise de presença digital e ranking de prioridade para prospecção.
                  </p>
                </div>
              </div>
              <span className="shrink-0 px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary hover:bg-primary-hover rounded-control shadow-card flex items-center gap-2 transition-all">
                Abrir Minerador <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}
        {/* Grade de Ferramentas por Setor */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-fg-muted flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary-soft" /> Diretórios Operacionais Setoriais
            </h3>
            <span className="text-xs text-fg-muted font-medium">
              4 Diretorias com ferramentas dedicadas
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {sectorTools.map((sector) => {
              const IconComp = sector.icon;
              const isUserSector = userDept === sector.deptCode;
              const hasAccess = canViewUnit(currentProfile, sector.deptCode);

              return (
                <div
                  key={sector.id}
                  className={`group relative rounded-card p-6 border bg-surface-raised/80 transition-all flex flex-col justify-between hover:shadow-card ${
                    sector.borderColor
                  } ${isUserSector ? 'ring-1 ring-focus' : ''}`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={`p-3 rounded-control border ${sector.badgeColor}`}>
                          <IconComp className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-xl font-semibold text-fg group-hover:text-primary-soft transition-colors">
                              {sector.name}
                            </h4>
                            {isUserSector && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-success-subtle text-success-soft border border-success/40">
                                Seu Setor
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-fg-muted font-medium">
                            {sector.summary}
                          </span>
                        </div>
                      </div>

                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full border bg-surface-hover text-fg border-border-strong">
                        {sector.activeCount}/{sector.totalCount} módulos
                      </span>
                    </div>

                    <p className="text-xs text-fg font-medium leading-relaxed">
                      {sector.tagline}
                    </p>

                    {/* Lista de Recursos */}
                    <div className="space-y-1.5 pt-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                        Recursos & Módulos Inclusos:
                      </span>
                      <ul className="space-y-1">
                        {sector.features.map((feature, idx) => (
                          <li
                            key={idx}
                            className="text-xs text-fg flex items-start gap-2"
                          >
                            <span className="text-primary-soft font-semibold shrink-0">•</span>
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-border/80 flex items-center justify-between">
                    <span className="text-xs text-fg-muted font-medium">
                      {hasAccess ? 'Exclusivo no espaço do setor' : 'Apenas membros do departamento e Presidência'}
                    </span>

                    {hasAccess && (
<Link
                      href={`/setores/${sector.slug}?tab=TOOLS`}
                      className={`px-4 py-2.5 text-xs font-semibold text-fg ${sector.btnColor} rounded-control shadow-card flex items-center gap-2 transition-all transform hover:-translate-y-0.5`}
                    >
                      Acessar Ferramentas de {sector.name}{' '}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>
    </div>
  );
}
