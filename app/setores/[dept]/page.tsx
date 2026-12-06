'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { KanbanBoard } from '@/components/kanban/KanbanBoard';
import { CreateCardModal } from '@/components/modals/CreateCardModal';
import { CreateRequestModal } from '@/components/modals/CreateRequestModal';
import { CreatePipeModal, type PhaseDraft } from '@/components/modals/CreatePipeModal';
import { SectorTaskBoard } from '@/components/tasks/SectorTaskBoard';
import { useProfile } from '@/contexts/ProfileContext';
import { Pipe, User, CrossDeptRequest, FinancialTransaction, ProspectLead, getUserCargoTitle } from '@/types';
import { toast } from 'sonner';
import {
  Building2,
  Scale,
  Users,
  Palette,
  Kanban,
  Wrench,
  Send,
  Plus,
  ArrowRight,
  TrendingUp,
  DollarSign,
  Calendar,
  Clock,
  CheckCircle2,
  CheckSquare,
  AlertCircle,
  FileSpreadsheet,
  Calculator,
  ChevronRight,
  Receipt,
  FileText,
  UserCheck,
  Award,
  Sparkles,
  ExternalLink,
  ShieldAlert,
  Target,
  Lock,
  ShieldCheck,
  Eye,
  Filter,
  MessageSquare,
  Pickaxe,
  LayoutDashboard,
  ListChecks,
} from 'lucide-react';
import {
  canAssignLeads,
  canBeLeadAssignee,
  canEditUnit,
  canUseNegociosTools,
  canViewUnitDashboard,
  unitName,
} from '@/lib/permissions';
import { dashboardPages } from '@/lib/dashboards/client-api';
import { formatDueDate } from '@/lib/dashboards/format';
import { Modal } from '@/components/ui/Modal';
import { Field } from '@/components/ui/Field';
import { Badge, PageHeader, StatCard, EmptyState, LoadingState } from '@/components/ui/Display';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Tabs, type TabItem } from '@/components/ui/Tabs';
import { pluralize } from '@/lib/ui/format';
import { SALES_TEMPLATE } from '@/lib/funnel-template';
import { Input, Select } from '@/components/ui/Input';

/** Fases do funil de vendas (a conversão de lead usa a primeira, "Reunião marcada"). */
const SALES_PIPE_PHASES: PhaseDraft[] = SALES_TEMPLATE.map(({ name, stageType, color, isFinal, fields }) => ({ name, stageType, color, isFinal, fields }));

export default function SectorWorkspacePage() {
  const params = useParams();
  const router = useRouter();
  const { currentProfile, profiles } = useProfile();

  const deptParam = (params.dept as string)?.toLowerCase() || 'negocios';

  // Sector Configuration Metadata
  const sectorConfigs: Record<
    string,
    {
      code: string;
      title: string;
      subtitle: string;
      icon: any;
      bannerGradient: string;
      accentBorder: string;
      accentText: string;
      badgeColor: string;
    }
  > = {
    negocios: {
      code: 'NEGOCIOS',
      title: 'Diretoria de Negócios & Comercial',
      subtitle: 'Prospecção B2B, gestão do CRM comercial, diagnóstico técnico e propostas.',
      icon: Building2,
      bannerGradient: 'bg-surface-raised ',
      accentBorder: 'border-dept-neg/30',
      accentText: 'text-dept-neg-soft',
      badgeColor: 'bg-dept-neg-subtle text-dept-neg-soft border-dept-neg/30',
    },
    admjurfin: {
      code: 'ADMJURFIN',
      title: 'Diretoria AdmJurFin',
      subtitle: 'Gestão de contratos, conformidade jurídica, cobranças e fluxo de caixa da SciTec jr.',
      icon: Scale,
      bannerGradient: 'bg-surface-raised ',
      accentBorder: 'border-dept-adm/30',
      accentText: 'text-dept-adm-soft',
      badgeColor: 'bg-dept-adm-subtle text-dept-adm-soft border-dept-adm/30',
    },
    gente: {
      code: 'GENTE',
      title: 'Diretoria de Gente & Gestão',
      subtitle: 'Recrutamento & seleção de trainees, onboarding, PDI e desenvolvimento de liderança.',
      icon: Users,
      bannerGradient: 'bg-surface-raised ',
      accentBorder: 'border-dept-gente/30',
      accentText: 'text-dept-gente-soft',
      badgeColor: 'bg-dept-gente-subtle text-dept-gente-soft border-dept-gente/30',
    },
    midias: {
      code: 'MIDIAS',
      title: 'Diretoria de Mídias & Marketing',
      subtitle: 'Produção de conteúdo, design de criativos, calendário editorial e posicionamento da marca.',
      icon: Palette,
      bannerGradient: 'bg-surface-raised ',
      accentBorder: 'border-dept-midias/30',
      accentText: 'text-dept-midias-soft',
      badgeColor: 'bg-dept-midias-subtle text-dept-midias-soft border-dept-midias/30',
    },
  };

  const currentSector = sectorConfigs[deptParam] || sectorConfigs.negocios;
  const SectorIcon = currentSector.icon;

  // RBAC Permission check: President or sector member can edit; others are read-only
  // Permissões (lib/permissions): membros do departamento e Presidência trabalham aqui.
  const canEditSector = canEditUnit(currentProfile, currentSector.code);
  const canAssign = canAssignLeads(currentProfile);

  // Tabs State
  type SectorTab = 'KANBAN' | 'LEADS' | 'TOOLS' | 'REQUESTS';
  const [activeTab, setActiveTab] = useState<SectorTab>('KANBAN');

  // Support ?tab=TOOLS directly from URL or redirects
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab')?.toUpperCase();
      if (tabParam === 'TOOLS' || tabParam === 'LEADS' || tabParam === 'REQUESTS' || tabParam === 'KANBAN') {
        setActiveTab(tabParam as any);
      }
    }
  }, [deptParam]);

  // Sector Data State
  const [pipes, setPipes] = useState<Pipe[]>([]);
  const [selectedPipeId, setSelectedPipeId] = useState<string>('');
  const [users, setUsers] = useState<User[]>([]);
  const [requests, setRequests] = useState<CrossDeptRequest[]>([]);
  const [negociosLeads, setNegociosLeads] = useState<ProspectLead[]>([]);
  const [leadAssigneeFilter, setLeadAssigneeFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const sectorTabs: TabItem<SectorTab>[] = [
    { id: 'KANBAN', label: 'Funis & Processos', icon: Kanban },
    ...(currentSector.code === 'NEGOCIOS' ? [{ id: 'LEADS' as const, label: 'Leads Designados', icon: Target, count: negociosLeads.length }] : []),
    { id: 'TOOLS', label: `Ferramentas de ${unitName(currentSector.code)}`, icon: Wrench },
    { id: 'REQUESTS', label: 'Solicitações', icon: Send, count: requests.length },
  ];

  // Eligible users for lead assignment (exclusive to Negócios and Presidência)
  const negociosUsers = users.filter((u) => canBeLeadAssignee(u) && u.departmentCode === 'NEGOCIOS');
  const presidenciaUsers = users.filter((u) => canBeLeadAssignee(u) && u.globalRole !== null);
  // Quem não pode atribuir só assume leads sem dono ou libera os seus (o servidor valida de novo).
  const canChangeAssignee = (lead: ProspectLead) =>
    canUseNegociosTools(currentProfile) &&
    (canAssign || !lead.assignedTo || lead.assignedTo === currentProfile?.id);
  const assignOptionsFor = (lead: ProspectLead, list: User[]) =>
    canAssign ? list : list.filter((u) => u.id === currentProfile?.id || u.id === lead.assignedTo);

  // Modals State
  const [isCreateCardModalOpen, setIsCreateCardModalOpen] = useState(false);
  const [isCreateRequestModalOpen, setIsCreateRequestModalOpen] = useState(false);
  const [isCreatePipeModalOpen, setIsCreatePipeModalOpen] = useState(false);

  // Gente Specific View Mode ('KANBAN' or 'TASKS')
  const [genteViewMode, setGenteViewMode] = useState<'KANBAN' | 'TASKS'>('KANBAN');

  // Financial State (for AdmJurFin)
  const [financeData, setFinanceData] = useState<{
    transactions: FinancialTransaction[];
    metrics: {
      totalInflow: number;
      pendingInflow: number;
      totalOutflow: number;
      pendingOutflow: number;
      currentBalance: number;
    };
  }>({
    transactions: [],
    metrics: { totalInflow: 0, pendingInflow: 0, totalOutflow: 0, pendingOutflow: 0, currentBalance: 0 },
  });

  // New Transaction Form Modal State
  const [isNewTransactionModalOpen, setIsNewTransactionModalOpen] = useState(false);
  const [transDesc, setTransDesc] = useState('');
  const [transAmount, setTransAmount] = useState('');
  const [transType, setTransType] = useState<'INFLOW' | 'OUTFLOW'>('INFLOW');
  const [transCategory, setTransCategory] = useState('Projeto');
  const [transStatus, setTransStatus] = useState<'PAID' | 'PENDING'>('PAID');

  const fetchSectorData = async () => {
    setLoading(true);
    try {
      const [pipesRes, usersRes, reqsRes] = await Promise.all([
        fetch(`/api/pipes?department=${currentSector.code}`),
        fetch('/api/users'),
        fetch(`/api/requests?toDept=${currentSector.code}`),
      ]);

      if (pipesRes.ok) {
        const pipesData: Pipe[] = await pipesRes.json();
        setPipes(pipesData);
        if (pipesData.length > 0 && !selectedPipeId) {
          setSelectedPipeId(pipesData[0].id);
        } else if (pipesData.length > 0 && !pipesData.some((p) => p.id === selectedPipeId)) {
          setSelectedPipeId(pipesData[0].id);
        }
      }

      if (usersRes.ok) {
        const usersData = await usersRes.json();
        setUsers(usersData);
      }

      if (reqsRes.ok) {
        const reqsData = await reqsRes.json();
        setRequests(Array.isArray(reqsData) ? reqsData : []);
      }

      // If AdmJurFin, load finance data
      if (currentSector.code === 'ADMJURFIN') {
        const finRes = await fetch('/api/finance');
        if (finRes.ok) {
          const finData = await finRes.json();
          setFinanceData(finData);
        }
      }

      // If Negócios, load leads for the designated leads module
      if (currentSector.code === 'NEGOCIOS') {
        const leadsRes = await fetch('/api/tools/leads');
        if (leadsRes.ok) {
          const leadsData = await leadsRes.json();
          setNegociosLeads(leadsData.leads || []);
        }
      }
    } catch (err: any) {
      toast.error('Erro ao carregar dados do setor.');
    } finally {
      setLoading(false);
    }
  };

  /** Completa o funil de vendas com os campos padrão de cada etapa (idempotente; não duplica campos). */
  const handleApplyDefaultFields = async () => {
    if (!activePipe) return;
    try {
      const res = await fetch(`/api/pipes/${activePipe.id}/default-fields`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não foi possível aplicar os campos padrão.');
      toast.success(data.added?.length ? `${data.added.length} campos padrão adicionados.` : 'O funil já tem todos os campos padrão.');
      if (data.added?.length) fetchSectorData();
    } catch (err: any) {
      toast.error(err.message || 'Não foi possível aplicar os campos padrão.');
    }
  };

  const handleUpdateLeadAssignee = async (leadId: string, assignedTo: string | null) => {
    try {
      const res = await fetch(`/api/tools/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedTo }),
      });
      if (!res.ok) throw new Error('Erro ao atualizar consultor responsável.');
      toast.success('Consultor do lead atualizado!');
      setNegociosLeads((prev) =>
        prev.map((l) => (l.id === leadId ? { ...l, assignedTo } : l))
      );
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar.');
    }
  };

  useEffect(() => {
    setSelectedPipeId('');
    fetchSectorData();
  }, [deptParam]);

  const activePipe = pipes.find((p) => p.id === selectedPipeId) || pipes[0] || null;

  // Filter cards by search query
  const filteredActivePipe = activePipe
    ? {
      ...activePipe,
      phases: activePipe.phases.map((phase) => ({
        ...phase,
        cards: phase.cards.filter((card) => {
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return (
            card.title.toLowerCase().includes(q) ||
            (card.description && card.description.toLowerCase().includes(q))
          );
        }),
      })),
    }
    : null;

  // Handle New Financial Transaction Creation
  const handleCreateTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transDesc.trim() || !transAmount) {
      toast.error('Informe descrição e valor da movimentação.');
      return;
    }

    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: transDesc.trim(),
          amount: Number(transAmount),
          type: transType,
          category: transCategory,
          status: transStatus,
        }),
      });

      if (!res.ok) throw new Error('Erro ao cadastrar transação.');

      toast.success('Movimentação financeira registrada com sucesso!');
      setIsNewTransactionModalOpen(false);
      setTransDesc('');
      setTransAmount('');
      // Reload finance
      const finRes = await fetch('/api/finance');
      if (finRes.ok) setFinanceData(await finRes.json());
    } catch (err: any) {
      toast.error(err.message || 'Erro ao registrar.');
    }
  };

  // Complete Request Action
  const handleUpdateReqStatus = async (id: string, newStatus: string) => {
    try {
      const res = await fetch(`/api/requests/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: newStatus,
          handlerId: currentProfile?.id || null,
        }),
      });

      if (!res.ok) throw new Error('Erro ao atualizar status.');

      toast.success(`Solicitação atualizada para ${newStatus}!`);
      fetchSectorData();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar solicitação.');
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      <SciTecNavbar
        onRefresh={fetchSectorData}
        loading={loading}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onNewCardClick={
          canEditSector && activePipe && activePipe.phases.length > 0
            ? () => setIsCreateCardModalOpen(true)
            : undefined
        }
        pipeName={currentSector.title}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        {/* Breadcrumb Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Trilha de navegação" className="flex items-center gap-2 text-xs text-primary-soft min-w-0">
            <Link href="/" className="hover:text-primary-soft transition-colors">
              Início
            </Link>
            <ChevronRight className="w-3 h-3 text-fg-subtle" />
            <span className="text-fg-muted">Setores</span>
            <ChevronRight className="w-3 h-3 text-fg-subtle" />
            <span className="text-fg font-semibold truncate" title={currentSector.title}>{currentSector.title}</span>
          </nav>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsCreateRequestModalOpen(true)}
              className="px-3.5 min-h-10 text-xs font-semibold rounded-control bg-primary-subtle border border-primary/30 hover:bg-primary-subtle text-primary-soft flex items-center gap-1.5 transition-all shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Send className="w-3.5 h-3.5 text-primary-soft" aria-hidden="true" />
              Nova Solicitação
            </button>
          </div>
        </div>

        <PageHeader
          icon={SectorIcon}
          title={currentSector.title}
          subtitle={currentSector.subtitle}
          actions={
            canViewUnitDashboard(currentProfile, currentSector.code) ? (
              <Link
                href={dashboardPages.unit(currentSector.code)}
                className="inline-flex items-center justify-center gap-2 min-h-10 px-4 text-sm font-semibold text-fg rounded-control from-primary-from to-primary-to hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <LayoutDashboard className="w-4 h-4" aria-hidden="true" /> Ver painel
              </Link>
            ) : undefined
          }
        />
        <div className="grid grid-cols-2 gap-4 max-w-xl">
          <StatCard label={`Workspace ${unitName(currentSector.code)}`} value={pluralize(pipes.length, 'funil', 'funis')} />
          <StatCard
            label="Solicitações"
            tone="warning"
            value={pluralize(requests.filter((r) => r.status === 'PENDING').length, 'pendente', 'pendentes')}
          />
        </div>

        {/* Read-Only Mode Banner */}
        {!canEditSector && (
          <div className="rounded-card bg-warning-subtle border border-warning/30 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-warning-soft shadow-card animate-in fade-in duration-200">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-control bg-warning-subtle text-warning-soft shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-semibold text-warning-soft uppercase tracking-wider">
                    Acesso restrito
                  </h4>
                  <Badge tone="warning">
                    Sem permissão
                  </Badge>
                </div>
                <p className="text-xs text-warning-soft">
                  Você não participa de <strong className="text-fg">{unitName(currentSector.code)}</strong>. Funis, tarefas e
                  ferramentas deste departamento ficam disponíveis apenas para seus membros e para a Presidência.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Tabs Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-3">
          <Tabs<SectorTab>
            ariaLabel="Seções do setor"
            value={activeTab}
            onChange={setActiveTab}
            className="border-b-0 max-w-full"
            tabs={sectorTabs}
          />

          {activeTab === 'KANBAN' && currentSector.code === 'NEGOCIOS' && canEditSector && activePipe && (
            <Button variant="secondary" size="sm" icon={ListChecks} onClick={() => void handleApplyDefaultFields()} title="Adiciona ao funil os campos padrão de cada etapa que ainda não existem">
              Aplicar campos padrão
            </Button>
          )}

          {/* Pipe Switcher (when in Kanban tab and there are multiple pipes) - For non-GENTE sectors */}
          {activeTab === 'KANBAN' && currentSector.code !== 'GENTE' && pipes.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-fg-muted font-medium hidden sm:inline">
                Funil Selecionado:
              </span>
              <Select
                aria-label="Funil selecionado"
                value={selectedPipeId}
                onChange={(e) => setSelectedPipeId(e.target.value)}
                className="w-auto"
              >
                {pipes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        {/* TAB 1: KANBAN WORKSPACE */}
        {activeTab === 'KANBAN' && (
          <div className="space-y-4">
            {/* GENTE Specific: Sub-view Switcher & Funnel Selector/Creator */}
            {currentSector.code === 'GENTE' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-card bg-surface-raised/80 border border-warning/40 shadow-card">
                <div className="flex items-center gap-1.5 bg-surface-sunken/80 p-1 rounded-control border border-border w-fit">
                  <button
                    onClick={() => setGenteViewMode('KANBAN')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${genteViewMode === 'KANBAN'
                      ? 'bg-warning-subtle text-warning-soft border border-warning/40 shadow-sm'
                      : 'text-fg-muted hover:text-fg'
                      }`}
                  >
                    <Kanban className="w-3.5 h-3.5" /> Funis de Processo ({pipes.length})
                  </button>
                  <button
                    onClick={() => setGenteViewMode('TASKS')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${genteViewMode === 'TASKS'
                      ? 'bg-warning-subtle text-warning-soft border border-warning/40 shadow-sm'
                      : 'text-fg-muted hover:text-fg'
                      }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" /> Quadro Livre de Tarefas
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {genteViewMode === 'KANBAN' && pipes.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-fg-muted hidden sm:inline">Funil:</span>
                      <Select
                        value={selectedPipeId}
                        onChange={(e) => setSelectedPipeId(e.target.value)}
                        
                      >
                        {pipes.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                  {canEditSector && (
                    <button
                      onClick={() => setIsCreatePipeModalOpen(true)}
                      className="px-3 py-1.5 rounded-control bg-warning hover:bg-warning/90 text-primary-foreground font-semibold text-xs flex items-center gap-1.5 transition-all shadow-card"
                    >
                      <Plus className="w-3.5 h-3.5" /> Criar Novo Funil
                    </button>
                  )}
                </div>
              </div>
            )}

            {currentSector.code === 'GENTE' && genteViewMode === 'TASKS' ? (
              <SectorTaskBoard
                department={currentSector.code}
                users={users}
                readOnly={!canEditSector}
              />
            ) : filteredActivePipe ? (
              <div className="rounded-card bg-surface-raised/40 border border-border/80 p-1">
                <KanbanBoard
                  pipe={filteredActivePipe}
                  users={users}
                  onRefresh={fetchSectorData}
                  readOnly={!canEditSector}
                />
              </div>
            ) : (
              <EmptyState
                icon={SectorIcon}
                title="Nenhum funil configurado"
                description="Os processos deste setor ainda não foram inicializados."
                action={
                  canEditSector && (currentSector.code === 'GENTE' || currentSector.code === 'NEGOCIOS') ? (
                    <Button icon={Plus} onClick={() => setIsCreatePipeModalOpen(true)}>
                      {currentSector.code === 'NEGOCIOS' ? 'Criar funil de vendas' : 'Criar primeiro funil de Gente'}
                    </Button>
                  ) : undefined
                }
              />
            )}
          </div>
        )}

        {/* TAB: LEADS DESIGNADOS (EXCLUSIVO E INTERNO DO SETOR DE NEGÓCIOS) */}
        {activeTab === 'LEADS' && currentSector.code === 'NEGOCIOS' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            {!canEditSector ? (
              <div className="p-12 rounded-3xl bg-surface-raised/60 border border-border text-center max-w-lg mx-auto space-y-4">
                <div className="w-16 h-16 rounded-card bg-warning-subtle border border-warning/30 text-warning-soft flex items-center justify-center mx-auto shadow-inner">
                  <Lock className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold text-fg">Módulo Exclusivo e Interno de Negócios</h3>
                  <p className="text-xs text-fg-muted leading-relaxed">
                    A carteira de prospecção e a designação nominal de leads são confidenciais e restritas aos membros da Diretoria de Negócios e Presidência.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Header & Quick Navigation to Tools */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-card bg-surface-raised border border-primary/30 shadow-card">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-primary-soft">
                      <Target className="w-4 h-4 text-primary-soft" /> Módulo Interno de Prospecção Comercial
                    </div>
                    <h2 className="text-2xl font-semibold text-fg">
                      Carteira de Leads Designados
                    </h2>
                    <p className="text-xs text-primary-soft">
                      Acompanhe e redistribua nominalmente os leads entre os consultores da equipe de Negócios.
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 flex-wrap">
                    <Link
                      href="/tools/lead-filter"
                      className="px-4 py-2.5 rounded-control bg-primary-subtle hover:bg-primary-subtle border border-primary/40 text-primary-soft font-semibold text-xs flex items-center justify-center gap-2 shadow transition-all hover:scale-[1.02]"
                    >
                      <TrendingUp className="w-4 h-4 text-primary-soft" /> Triagem Rápida
                    </Link>
                    <ButtonLink size="sm" href="/tools/lead-sheet">
                      <FileSpreadsheet className="w-4 h-4" /> Abrir Planilha Completa
                    </ButtonLink>
                  </div>
                </div>

                {/* KPI Metrics */}
                {(() => {
                  const activeLeads = negociosLeads.filter((l) => l.status !== 'DISCARDED');
                  const unassignedLeads = activeLeads.filter((l) => !l.assignedTo);
                  const inTriageLeads = activeLeads.filter((l) => l.status === 'IN_PROGRESS' || l.status === 'PENDING');
                  const meetingLeads = negociosLeads.filter((l) => l.status === 'CONVERTED_TO_PIPE');

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-1">
                        <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block">
                          Total de Leads Ativos
                        </span>
                        <h3 className="text-2xl font-semibold text-fg">{activeLeads.length}</h3>
                        <span className="text-[11px] text-fg-muted">Excluindo descartados</span>
                      </div>

                      <div className="p-5 rounded-card bg-surface-raised/80 border border-warning/30 space-y-1">
                        <span className="text-[11px] font-semibold text-warning-soft uppercase tracking-wider block">
                          Aguardando Designação
                        </span>
                        <h3 className="text-2xl font-semibold text-warning-soft">{unassignedLeads.length}</h3>
                        <span className="text-[11px] text-fg-muted">Sem consultor responsável</span>
                      </div>

                      <div className="p-5 rounded-card bg-surface-raised/80 border border-primary/30 space-y-1">
                        <span className="text-[11px] font-semibold text-primary-soft uppercase tracking-wider block">
                          Em Prospecção / Triagem
                        </span>
                        <h3 className="text-2xl font-semibold text-primary-soft">{inTriageLeads.length}</h3>
                        <span className="text-[11px] text-fg-muted">Contatos sendo qualificados</span>
                      </div>

                      <div className="p-5 rounded-card bg-surface-raised/80 border border-success/30 space-y-1">
                        <span className="text-[11px] font-semibold text-success-soft uppercase tracking-wider block">
                          Reuniões no Funil
                        </span>
                        <h3 className="text-2xl font-semibold text-success-soft">{meetingLeads.length}</h3>
                        <span className="text-[11px] text-fg-muted">Convertidos p/ Card de Vendas</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Filter Pills por Consultor de Negócios */}
                <div className="flex items-center gap-2 overflow-x-auto pb-2">
                  <span className="text-xs font-semibold text-fg-muted whitespace-nowrap">Filtrar por:</span>
                  <button
                    onClick={() => setLeadAssigneeFilter('ALL')}
                    className={`px-3 py-1.5 rounded-control text-xs font-semibold whitespace-nowrap transition-colors ${leadAssigneeFilter === 'ALL'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-surface-raised border border-border text-fg-muted hover:text-fg'
                      }`}
                  >
                    Todos ({negociosLeads.filter((l) => l.status !== 'DISCARDED').length})
                  </button>

                  <button
                    onClick={() => setLeadAssigneeFilter('UNASSIGNED')}
                    className={`px-3 py-1.5 rounded-control text-xs font-semibold whitespace-nowrap transition-colors ${leadAssigneeFilter === 'UNASSIGNED'
                      ? 'bg-warning text-primary-foreground'
                      : 'bg-surface-raised border border-border text-fg-muted hover:text-fg'
                      }`}
                  >
                    Sem Consultor ({negociosLeads.filter((l) => !l.assignedTo && l.status !== 'DISCARDED').length})
                  </button>

                  {negociosUsers.map((u) => {
                    const count = negociosLeads.filter(
                      (l) => l.assignedTo === u.id && l.status !== 'DISCARDED'
                    ).length;
                    return (
                      <button
                        key={u.id}
                        onClick={() => setLeadAssigneeFilter(u.id)}
                        className={`px-3 py-1.5 rounded-control text-xs font-semibold whitespace-nowrap transition-colors ${leadAssigneeFilter === u.id
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-surface-raised border border-border text-fg-muted hover:text-fg'
                          }`}
                      >
                        {u.name} ({count})
                      </button>
                    );
                  })}
                </div>

                {/* Tabela de Leads Designados */}
                {(() => {
                  let filteredLeads = negociosLeads.filter((l) => l.status !== 'DISCARDED');
                  if (leadAssigneeFilter === 'UNASSIGNED') {
                    filteredLeads = filteredLeads.filter((l) => !l.assignedTo);
                  } else if (leadAssigneeFilter !== 'ALL') {
                    filteredLeads = filteredLeads.filter((l) => l.assignedTo === leadAssigneeFilter);
                  }

                  if (filteredLeads.length === 0) {
                    return (
                      <div className="p-12 text-center bg-surface-raised/40 border border-border/80 rounded-card space-y-3">
                        <Target className="w-10 h-10 text-fg-subtle mx-auto" />
                        <h4 className="text-sm font-semibold text-fg">Nenhum lead encontrado neste filtro</h4>
                        <p className="text-xs text-fg-muted max-w-sm mx-auto">
                          Importe uma planilha ou selecione outro consultor para visualizar a carteira de prospecção.
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="border border-border rounded-card bg-surface-raised/60 overflow-hidden shadow-card">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-border bg-surface-sunken/80 text-fg-muted text-[11px] uppercase tracking-wider font-semibold">
                              <th className="p-3.5">Empresa / Lead</th>
                              <th className="p-3.5">Contato</th>
                              <th className="p-3.5 min-w-[200px]">Consultor Designado (Negócios)</th>
                              <th className="p-3.5">Status</th>
                              <th className="p-3.5 min-w-[200px]">Plano de Ação</th>
                              <th className="p-3.5 text-right">Ação</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {filteredLeads.map((lead) => {
                              return (
                                <tr key={lead.id} className="hover:bg-surface-hover/30 transition-colors">
                                  <td className="p-3.5 font-semibold text-fg">
                                    <div>{lead.companyName}</div>
                                    {lead.segment && (
                                      <span className="text-[11px] text-primary-soft font-normal">
                                        {lead.segment}
                                      </span>
                                    )}
                                  </td>

                                  <td className="p-3.5 text-fg">
                                    <div className="font-semibold text-fg">{lead.contactName || 'Sem contato'}</div>
                                    <div className="text-[11px] text-fg-muted truncate max-w-[150px]">{lead.contactInfo || '-'}</div>
                                  </td>

                                  {/* Select de Consultor Designado */}
                                  <td className="p-3.5">
                                    <Select
                                      value={lead.assignedTo || ''}
                                      onChange={(e) => handleUpdateLeadAssignee(lead.id, e.target.value || null)}
                                      disabled={!canChangeAssignee(lead)}
                                      aria-label={`Consultor de ${lead.companyName}`}
                                      className="w-full disabled:opacity-50"
                                    >
                                      <option value="">Aguardando Designação</option>
                                      <optgroup label="Equipe de Negócios">
                                        {assignOptionsFor(lead, negociosUsers).map((u) => (
                                          <option key={u.id} value={u.id}>
                                            {u.name} ({getUserCargoTitle(u)})
                                          </option>
                                        ))}
                                      </optgroup>
                                      {assignOptionsFor(lead, presidenciaUsers).length > 0 && (
                                        <optgroup label="Presidência">
                                          {assignOptionsFor(lead, presidenciaUsers).map((u) => (
                                            <option key={u.id} value={u.id}>
                                              {u.name} ({getUserCargoTitle(u)})
                                            </option>
                                          ))}
                                        </optgroup>
                                      )}
                                    </Select>
                                  </td>

                                  <td className="p-3.5">
                                    <span
                                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${lead.status === 'CONVERTED_TO_PIPE'
                                        ? 'bg-success-subtle text-success-soft border-success/30'
                                        : lead.status === 'IN_PROGRESS'
                                          ? 'bg-primary-subtle text-primary-soft border-primary/30'
                                          : 'bg-warning-subtle text-warning-soft border-warning/30'
                                        }`}
                                    >
                                      {lead.status === 'CONVERTED_TO_PIPE'
                                        ? 'Reunião Marcada'
                                        : lead.status === 'IN_PROGRESS'
                                          ? 'Em Triagem'
                                          : 'Pendente'}
                                    </span>
                                  </td>

                                  <td className="p-3.5 text-fg-muted text-xs truncate max-w-[250px]">
                                    {lead.actionPlan || <span className="text-fg-subtle italic">Sem plano</span>}
                                  </td>

                                  <td className="p-3.5 text-right">
                                    {lead.pipeCardId ? (
                                      <Link
                                        href={`/pipe?openCard=${lead.pipeCardId}`}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-subtle hover:bg-primary/50 text-primary-soft font-semibold text-[11px] border border-primary/40 transition-colors"
                                      >
                                        <span>No Funil</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </Link>
                                    ) : (
                                      <Link
                                        href="/tools/lead-sheet"
                                        className="inline-flex items-center gap-1 text-[11px] text-primary-soft hover:text-primary-soft font-semibold"
                                      >
                                        <span>Gerenciar</span>
                                        <ArrowRight className="w-3 h-3" />
                                      </Link>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SPECIALIZED TOOLS PER SECTOR */}
        {activeTab === 'TOOLS' && (
          <div className="space-y-6">
            {/* ADMJURFIN TOOLS: FLUXO DE CAIXA & CONTRATOS */}
            {currentSector.code === 'ADMJURFIN' && (
              <div className="space-y-6">
                {/* Sector Tools Banner */}
                <div className="p-6 rounded-card bg-surface-raised border border-dept-adm/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-card">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-dept-adm-subtle text-dept-adm-soft border border-dept-adm/30">
                      <Scale className="w-3 h-3 text-dept-adm-soft" /> Utilitários Exclusivos de AdmJurFin
                    </div>
                    <h3 className="text-xl font-semibold text-fg flex items-center gap-2">
                      Central de Ferramentas Administrativas, Jurídicas & Financeiras
                    </h3>
                    <p className="text-xs text-dept-adm-soft max-w-2xl leading-relaxed">
                      Gestão de fluxo de caixa em tempo real, conciliação de receitas/despesas de projetos, minutas contratuais e conformidade jurídica da SciTec jr.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold px-3 py-1.5 rounded-control bg-dept-adm-subtle border border-dept-adm/30 text-dept-adm-soft">
                      Painel Financeiro Ativo
                    </span>
                  </div>
                </div>

                {/* Financial KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-1">
                    <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block">
                      Saldo Operacional SciTec
                    </span>
                    <h3 className="text-2xl font-semibold text-success-soft">
                      {financeData.metrics.currentBalance.toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      })}
                    </h3>
                    <span className="text-[11px] text-fg-muted">Receitas pagas - Despesas pagas</span>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-1">
                    <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block">
                      Total Receitas (Entradas)
                    </span>
                    <h3 className="text-2xl font-semibold text-dept-adm-soft">
                      {financeData.metrics.totalInflow.toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      })}
                    </h3>
                    <span className="text-[11px] text-fg-muted">
                      +{' '}
                      {financeData.metrics.pendingInflow.toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      })}{' '}
                      a receber
                    </span>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-1">
                    <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block">
                      Total Despesas (Saídas)
                    </span>
                    <h3 className="text-2xl font-semibold text-danger-soft">
                      {financeData.metrics.totalOutflow.toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      })}
                    </h3>
                    <span className="text-[11px] text-fg-muted">Infraestrutura, ferramentas e reembolsos</span>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised border border-dept-adm/30 flex flex-col justify-between">
                    <div>
                      <span className="text-[11px] font-semibold text-dept-adm-soft uppercase tracking-wider block">
                        Ação Financeira
                      </span>
                      <p className="text-[11px] text-fg-muted mt-1">
                        Registrar entrada de sinal ou despesa de projeto
                      </p>
                    </div>
                    {canEditSector ? (
                      <Button size="sm" onClick={() => setIsNewTransactionModalOpen(true)} className="mt-3 w-full">
                        <Plus className="w-3.5 h-3.5" /> Nova Movimentação
                      </Button>
                    ) : (
                      <div className="mt-3 py-2 px-3 rounded-control bg-surface-sunken/80 border border-border text-center text-xs text-fg-muted font-medium">
                        <Lock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" aria-hidden="true" />Registro restrito ao AdmJurFin
                      </div>
                    )}
                  </div>
                </div>

                {/* Financial Transactions List */}
                <div className="rounded-card bg-surface-raised/80 border border-border p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-fg flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-dept-adm-soft" /> Extrato Financeiro & Lançamentos
                    </h3>
                    <span className="text-xs text-fg-muted">
                      {financeData.transactions.length} registros
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-fg-muted font-semibold uppercase tracking-wider text-[11px]">
                          <th className="pb-3">Descrição</th>
                          <th className="pb-3">Tipo</th>
                          <th className="pb-3">Categoria</th>
                          <th className="pb-3">Status</th>
                          <th className="pb-3">Data</th>
                          <th className="pb-3 text-right">Valor (R$)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {financeData.transactions.map((t) => (
                          <tr key={t.id} className="hover:bg-surface-hover/30 transition-colors">
                            <td className="py-3 font-medium text-fg">{t.description}</td>
                            <td className="py-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${t.type === 'INFLOW'
                                  ? 'bg-success-subtle text-success-soft border border-success/40'
                                  : 'bg-danger-subtle text-danger-soft border border-danger/40'
                                  }`}
                              >
                                {t.type === 'INFLOW' ? 'Receita' : 'Despesa'}
                              </span>
                            </td>
                            <td className="py-3 text-fg">{t.category}</td>
                            <td className="py-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${t.status === 'PAID'
                                  ? 'bg-info-subtle text-info-soft'
                                  : 'bg-warning-subtle text-warning-soft'
                                  }`}
                              >
                                {t.status === 'PAID' ? 'Liquidado' : 'Pendente'}
                              </span>
                            </td>
                            <td className="py-3 text-fg-muted">
                              {t.paymentDate
                                ? new Date(t.paymentDate).toLocaleDateString('pt-BR')
                                : t.dueDate
                                  ? `Venc: ${new Date(t.dueDate).toLocaleDateString('pt-BR')}`
                                  : '-'}
                            </td>
                            <td
                              className={`py-3 text-right font-semibold ${t.type === 'INFLOW' ? 'text-success-soft' : 'text-danger-soft'
                                }`}
                            >
                              {t.type === 'INFLOW' ? '+' : '-'}{' '}
                              {t.amount.toLocaleString('pt-BR', {
                                style: 'currency',
                                currency: 'BRL',
                              })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* AdmJurFin Specialized Tools Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-adm/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-adm-subtle border border-dept-adm/30 text-dept-adm-soft">
                        <FileText className="w-5 h-5" />
                      </div>
                      <Badge tone="info">
                        Minutas Ativas
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Gerador de Minutas & Contratos</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Modelos contratuais de prestação de serviços de TI, termos aditivos e acordos de confidencialidade (NDA) da SciTec jr.
                      </p>
                    </div>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-adm/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-adm-subtle border border-dept-adm/30 text-dept-adm-soft">
                        <Receipt className="w-5 h-5" />
                      </div>
                      <Badge tone="info">
                        Disponível
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Emissor de Faturas & Recibos PJ</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Emissão de comprovantes de pagamento e faturas personalizadas com dados cadastrais e CNPJ da Empresa Júnior.
                      </p>
                    </div>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-adm/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-adm-subtle border border-dept-adm/30 text-dept-adm-soft">
                        <Scale className="w-5 h-5" />
                      </div>
                      <Badge tone="info">
                        Disponível
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Simulador Tributário & Fiscal</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Conformidade com enquadramento de entidade sem fins lucrativos e cálculo de alíquotas incidentes sobre projetos.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MIDIAS TOOLS: CALENDÁRIO EDITORIAL & BRANDING */}
            {currentSector.code === 'MIDIAS' && (
              <div className="space-y-6">
                <div className="p-6 rounded-card bg-surface-raised border border-dept-midias/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-card">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-dept-midias-subtle text-dept-midias-soft border border-dept-midias/30">
                      <Palette className="w-3 h-3 text-dept-midias-soft" /> Utilitários Exclusivos de Mídias
                    </div>
                    <h3 className="text-xl font-semibold text-fg flex items-center gap-2">
                      Central de Ferramentas de Mídias, Marketing & Criação
                    </h3>
                    <p className="text-xs text-dept-midias-soft max-w-2xl leading-relaxed">
                      Planejamento editorial, governança da marca SciTec jr., produção de criativos e campanhas de atração institucional.
                    </p>
                  </div>
                  {canEditSector ? (
                    <button
                      onClick={() => {
                        if (activePipe && activePipe.phases.length > 0) {
                          setIsCreateCardModalOpen(true);
                        }
                      }}
                      className="px-4 py-2 rounded-control bg-dept-midias hover:bg-dept-midias/90 text-primary-foreground font-semibold text-xs shadow-card flex items-center gap-1.5 transition-all shrink-0"
                    >
                      <Plus className="w-4 h-4" /> Agendar Nova Pauta
                    </button>
                  ) : (
                    <div className="px-3.5 py-1.5 rounded-control bg-surface-sunken/80 border border-border text-xs text-fg-muted font-medium shrink-0">
                      <Lock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" aria-hidden="true" />Pauta restrita a Mídias
                    </div>
                  )}
                </div>

                {/* Editorial Schedule Cards */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-fg flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-dept-midias-soft" /> Pautas Editoriais da Semana
                    </h4>
                    <span className="text-xs text-fg-muted">Instagram, LinkedIn e TikTok</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                      {
                        date: '18/09 (Sexta)',
                        title: 'Carrossel: Por que sua empresa precisa de um Sistema Sob Medida?',
                        channel: 'Instagram',
                        status: 'Agendado/Postado',
                        color: 'border-success/40 bg-success-subtle text-success-soft',
                      },
                      {
                        date: '23/09 (Quarta)',
                        title: 'Reels: Bastidores da Imersão Técnica SciTec jr.',
                        channel: 'Instagram & TikTok',
                        status: 'Em Design & Edição',
                        color: 'border-primary/40 bg-primary-subtle text-primary-soft',
                      },
                      {
                        date: '26/09 (Sábado)',
                        title: 'Artigo: Como a IA Transforma Pequenos Negócios',
                        channel: 'LinkedIn',
                        status: 'Aprovação Interna',
                        color: 'border-warning/40 bg-warning-subtle text-warning-soft',
                      },
                    ].map((post, i) => (
                      <div
                        key={i}
                        className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-3 hover:border-dept-midias/30 transition-all flex flex-col justify-between"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-dept-midias-soft flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5" /> {post.date}
                            </span>
                            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${post.color}`}>
                              {post.status}
                            </span>
                          </div>
                          <h4 className="text-sm font-semibold text-fg">{post.title}</h4>
                        </div>

                        <div className="pt-3 border-t border-border/80 flex items-center justify-between text-xs text-fg-muted">
                          <span>Canal: <strong className="text-fg">{post.channel}</strong></span>
                          <span className="text-dept-midias-soft hover:text-dept-midias-soft font-semibold cursor-pointer">
                            Ver Detalhes →
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Mídias Specialized Tools Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-midias/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-midias-subtle border border-dept-midias/30 text-dept-midias-soft">
                        <Palette className="w-5 h-5" />
                      </div>
                      <Badge tone="primary">
                        Brand Kit
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Identidade Visual & Ativos de Marca</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Logos oficiais em alta resolução (SVG, PNG), paleta de cores corporativa da SciTec e manual de aplicação de marca.
                      </p>
                    </div>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-midias/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-midias-subtle border border-dept-midias/30 text-dept-midias-soft">
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <Badge tone="primary">
                        Copywriting
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Gerador de Briefings de Conteúdo</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Estruturação de roteiros, ganchos (hooks) para reels e carrosséis com foco em atração de novos clientes para o comercial.
                      </p>
                    </div>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-midias/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-midias-subtle border border-dept-midias/30 text-dept-midias-soft">
                        <ExternalLink className="w-5 h-5" />
                      </div>
                      <Badge tone="primary">
                        Canais
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Central de Links de Divulgação</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Gestão dos links da bio do Instagram, formulários de prospecção e redirecionamento para o funil comercial.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* GENTE TOOLS: GESTÃO DE PESSOAS & DHO */}
            {currentSector.code === 'GENTE' && (
              <div className="space-y-6">
                <div className="p-6 rounded-card bg-surface-raised border border-dept-gente/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-card">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-dept-gente-subtle text-dept-gente-soft border border-dept-gente/30">
                      <Users className="w-3 h-3 text-dept-gente-soft" /> Utilitários Exclusivos de Gente
                    </div>
                    <h3 className="text-xl font-semibold text-fg flex items-center gap-2">
                      Central de Ferramentas de Gente, Gestão & DHO
                    </h3>
                    <p className="text-xs text-dept-gente-soft max-w-2xl leading-relaxed">
                      Acompanhamento da jornada dos membros, taxa de alocação técnica, ciclos de feedback e planos de desenvolvimento individual.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold px-3 py-1.5 rounded-control bg-dept-gente-subtle border border-dept-gente/30 text-dept-gente-soft">
                      Ciclo PDI Ativo
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-1">
                    <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block">
                      Membros Cadastrados
                    </span>
                    <h3 className="text-2xl font-semibold text-fg">{users.length} membros</h3>
                    <span className="text-[11px] text-fg-muted">Distribuídos nas 4 diretorias</span>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-1">
                    <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block">
                      Taxa de Alocação em Projetos
                    </span>
                    <h3 className="text-2xl font-semibold text-dept-gente-soft">83.3%</h3>
                    <span className="text-[11px] text-fg-muted">Membros ativos em clientes ou demandas</span>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-border space-y-1">
                    <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block">
                      Ciclo de PDI Vigente
                    </span>
                    <h3 className="text-2xl font-semibold text-primary-soft">2026.2</h3>
                    <span className="text-[11px] text-fg-muted">Checkpoints mensais em andamento</span>
                  </div>
                </div>

                {/* Team Members Allocation List */}
                <div className="rounded-card bg-surface-raised/80 border border-border p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-fg flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-dept-gente-soft" /> Alocação & Cargos da Equipe
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {users.map((u) => (
                      <div
                        key={u.id}
                        className="p-4 rounded-control bg-surface-sunken/70 border border-border flex items-center gap-3"
                      >
                        <img
                          src={
                            u.avatar ||
                            `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=6d28d9&color=fff`
                          }
                          alt={u.name}
                          className="w-10 h-10 rounded-full object-cover border border-primary/40"
                        />
                        <div className="flex-1 min-w-0">
                          <h4 className="text-xs font-semibold text-fg truncate">{u.name}</h4>
                          <span className="text-[11px] font-medium text-primary-soft block">
                            {getUserCargoTitle(u)} • {unitName(u.departmentCode)}
                          </span>
                          <span className="text-[11px] text-fg-muted truncate block">
                            {u.email}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Gente Specialized Tools Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-gente/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-gente-subtle border border-dept-gente/30 text-dept-gente-soft">
                        <Clock className="w-5 h-5" />
                      </div>
                      <Badge tone="warning">
                        Ativo
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Banco de Horas & Dedicação Semanal</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Acompanhamento das horas dedicadas pelos membros em projetos comerciais, núcleos técnicos e rotinas internas.
                      </p>
                    </div>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-gente/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-gente-subtle border border-dept-gente/30 text-dept-gente-soft">
                        <Award className="w-5 h-5" />
                      </div>
                      <Badge tone="warning">
                        Ciclo 2026.2
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Matriz de Avaliação 360° & PDI</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Avaliação de competências técnicas e comportamentais para promoção de assessores, gerentes e lideranças.
                      </p>
                    </div>
                  </div>

                  <div className="p-5 rounded-card bg-surface-raised/80 border border-dept-gente/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="p-2.5 rounded-control bg-dept-gente-subtle border border-dept-gente/30 text-dept-gente-soft">
                        <UserCheck className="w-5 h-5" />
                      </div>
                      <Badge tone="warning">
                        Disponível
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-fg">Emissor de Certificados de Membro</h4>
                      <p className="text-xs text-fg-muted mt-1 leading-relaxed">
                        Emissão de certificados comprobatórios de atuação júnior para validação de horas de extensão e atividades complementares.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* NEGOCIOS TOOLS: CENTRAL COMERCIAL COMPLETA */}
            {currentSector.code === 'NEGOCIOS' && (
              <div className="space-y-6">
                <div className="p-6 rounded-card bg-surface-raised border border-dept-neg/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-card">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-dept-neg-subtle text-dept-neg-soft border border-dept-neg/30">
                      <Wrench className="w-3 h-3 text-dept-neg-soft" /> Utilitários Exclusivos de Negócios
                    </div>
                    <h3 className="text-xl font-semibold text-fg flex items-center gap-2">
                      Central de Ferramentas Comerciais & Prospecção
                    </h3>
                    <p className="text-xs text-dept-neg-soft max-w-2xl leading-relaxed">
                      Ferramentas científicas e de automação para simulação de orçamentos, importação de planilhas de prospecção e triagem ágil de oportunidades da SciTec jr.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold px-3 py-1.5 rounded-control bg-dept-neg-subtle border border-dept-neg/30 text-dept-neg-soft">
                      {canUseNegociosTools(currentProfile) ? 4 : 3} Ferramentas Ativas
                    </span>
                  </div>
                </div>

                {/* Grid com todas as ferramentas de Negócios */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {/* Ferramenta 1: Simulador de Precificação */}
                  <div className="p-6 rounded-card bg-surface-raised/80 border border-primary/40 hover:border-primary/40 hover:shadow-card flex flex-col justify-between space-y-4 transition-all group">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="p-3 rounded-control bg-primary-subtle border border-primary/30 text-primary-soft">
                          <Calculator className="w-6 h-6" />
                        </div>
                        <Badge tone="success">
                          ● Ativo
                        </Badge>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold text-primary-soft uppercase tracking-wider">
                          Precificação & Propostas
                        </span>
                        <h4 className="text-base font-semibold text-fg mt-0.5 group-hover:text-primary-soft transition-colors">
                          Motor de Simulação & Precificação
                        </h4>
                        <p className="text-xs text-fg-muted mt-2 leading-relaxed">
                          Cálculo científico de preço de venda e custos de equipe técnica baseado nas taxas horárias dos núcleos, modificadores de porte, urgência e complexidade.
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border/80 flex items-center justify-between">
                      <span className="text-[11px] text-fg-muted">Pronto para uso</span>
                      <ButtonLink size="sm" href="/tools/pricing">
                        Abrir Simulador <ArrowRight className="w-3.5 h-3.5" />
                      </ButtonLink>
                    </div>
                  </div>

                  {/* Ferramenta 2: Triagem Rápida */}
                  <div className="p-6 rounded-card bg-surface-raised/80 border border-primary/40 hover:border-primary/40 hover:shadow-card flex flex-col justify-between space-y-4 transition-all group">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="p-3 rounded-control bg-primary-subtle border border-primary/30 text-primary-soft">
                          <Filter className="w-6 h-6" />
                        </div>
                        <Badge tone="primary">
                          ● Ativo
                        </Badge>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold text-primary-soft uppercase tracking-wider">
                          Prospecção & Qualificação
                        </span>
                        <h4 className="text-base font-semibold text-fg mt-0.5 group-hover:text-primary-soft transition-colors">
                          Triagem Rápida (Decisão Ágil)
                        </h4>
                        <p className="text-xs text-fg-muted mt-2 leading-relaxed">
                          Qualificação preliminar ágil com cartões de decisão individual com atalhos de teclado (Aprovar para carteira ou Descartar com justificativa).
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border/80 flex items-center justify-between">
                      <span className="text-[11px] text-fg-muted">Pronto para uso</span>
                      <ButtonLink size="sm" href="/tools/lead-filter">
                        Abrir Decisão Ágil <ArrowRight className="w-3.5 h-3.5" />
                      </ButtonLink>
                    </div>
                  </div>

                  {/* Ferramenta 3: Planilha de Leads */}
                  <div className="p-6 rounded-card bg-surface-raised/80 border border-primary/40 hover:border-primary/40 hover:shadow-card flex flex-col justify-between space-y-4 transition-all group">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="p-3 rounded-control bg-primary-subtle border border-primary/30 text-primary-soft">
                          <FileSpreadsheet className="w-6 h-6" />
                        </div>
                        <Badge tone="success">
                          ● Ativo
                        </Badge>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold text-primary-soft uppercase tracking-wider">
                          Prospecção & Conversão
                        </span>
                        <h4 className="text-base font-semibold text-fg mt-0.5 group-hover:text-primary-soft transition-colors">
                          Anotação e Triagem de Leads (.xlsx/.csv)
                        </h4>
                        <p className="text-xs text-fg-muted mt-2 leading-relaxed">
                          Importação inteligente de planilhas de prospecção, mapeamento de colunas, plano de ação e conversão direta para o Funil de Vendas.
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border/80 flex items-center justify-between">
                      <span className="text-[11px] text-fg-muted">Pronto para uso</span>
                      <ButtonLink size="sm" href="/tools/lead-sheet">
                        Abrir Planilha <ArrowRight className="w-3.5 h-3.5" />
                      </ButtonLink>
                    </div>
                  </div>

                  {/* Ferramenta 4: Gerador de Propostas AI */}
                  <div className="p-6 rounded-card bg-surface-raised/40 border border-border/80 flex flex-col justify-between space-y-4 opacity-75">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="p-3 rounded-control bg-primary-subtle border border-primary/30 text-primary-soft">
                          <FileText className="w-6 h-6" />
                        </div>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border bg-surface-hover text-fg-muted border-border-strong">
                          Em breve
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold text-primary-soft uppercase tracking-wider">
                          Vendas & Contratos
                        </span>
                        <h4 className="text-base font-semibold text-fg mt-0.5">
                          Gerador de Propostas Comerciais AI
                        </h4>
                        <p className="text-xs text-fg-muted mt-2 leading-relaxed">
                          Geração automática de propostas comerciais e técnicas em PDF a partir das necessidades levantadas na reunião de diagnóstico.
                        </p>
                      </div>
                    </div>
                    <div className="pt-3 border-t border-border/80 flex items-center justify-between">
                      <span className="text-[11px] text-fg-muted">Em desenvolvimento</span>
                      <button disabled className="px-3.5 py-1.5 rounded-control bg-surface-hover/60 text-fg-muted text-xs font-semibold cursor-not-allowed">
                        Em breve
                      </button>
                    </div>
                  </div>

                  {/* Ferramenta 5: WhatsApp Bot */}
                  <div className="p-6 rounded-card bg-surface-raised/40 border border-border/80 flex flex-col justify-between space-y-4 opacity-75">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="p-3 rounded-control bg-info-subtle border border-info/30 text-info-soft">
                          <MessageSquare className="w-6 h-6" />
                        </div>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border bg-surface-hover text-fg-muted border-border-strong">
                          Em breve
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold text-info-soft uppercase tracking-wider">
                          Comunicação Comercial
                        </span>
                        <h4 className="text-base font-semibold text-fg mt-0.5">
                          Disparador & Follow-up WhatsApp SciTec
                        </h4>
                        <p className="text-xs text-fg-muted mt-2 leading-relaxed">
                          Mensagens personalizadas e lembretes pré-reunião para reduzir taxas de no-show em diagnósticos comerciais.
                        </p>
                      </div>
                    </div>
                    <div className="pt-3 border-t border-border/80 flex items-center justify-between">
                      <span className="text-[11px] text-fg-muted">Em desenvolvimento</span>
                      <button disabled className="px-3.5 py-1.5 rounded-control bg-surface-hover/60 text-fg-muted text-xs font-semibold cursor-not-allowed">
                        Em breve
                      </button>
                    </div>
                  </div>

                  {/* Ferramenta 6: Minerador de Leads */}
                  {canUseNegociosTools(currentProfile) && (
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
                      className="p-6 rounded-card bg-surface-raised/80 border border-primary/40 hover:border-primary/40 hover:shadow-card flex flex-col justify-between space-y-4 transition-all group focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="p-3 rounded-control bg-primary-subtle border border-primary/30 text-primary-soft">
                            <Pickaxe className="w-6 h-6" aria-hidden="true" />
                          </div>
                          <Badge tone="success">
                            ● Ativo
                          </Badge>
                        </div>
                        <div>
                          <span className="text-[11px] font-semibold text-primary-soft uppercase tracking-wider">
                            Inteligência de Mercado
                          </span>
                          <h4 className="text-base font-semibold text-fg mt-0.5 group-hover:text-primary-soft transition-colors">
                            Minerador de Leads
                          </h4>
                          <p className="text-xs text-fg-muted mt-2 leading-relaxed">
                            Mineração de empresas por bairro e nicho, análise de presença digital, classificação por oportunidade e ranking de prioridade para prospecção.
                          </p>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-border/80 flex items-center justify-between">
                        <span className="text-[11px] text-fg-muted">Pronto para uso</span>
                        <span className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:bg-primary-hover rounded-control shadow-card flex items-center gap-1.5 transition-all">
                          Abrir Minerador <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SECTOR REQUESTS */}
        {activeTab === 'REQUESTS' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-fg flex items-center gap-2">
                  <Send className="w-4 h-4 text-primary-soft" /> Solicitações recebidas por {unitName(currentSector.code)}
                </h3>
                <p className="text-xs text-fg-muted mt-0.5">
                  Solicitações que outros setores abriram para esta diretoria executar.
                </p>
              </div>

              <Button size="sm" onClick={() => setIsCreateRequestModalOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Abrir Solicitação
              </Button>
            </div>

            {requests.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="Nenhuma solicitação pendente"
                description="Todas as solicitações deste setor foram atendidas ou arquivadas."
              />
            ) : (
              <div className="space-y-3">
                {requests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-card bg-surface-raised/80 border border-border hover:border-border-strong transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${req.priority === 'URGENT'
                            ? 'bg-danger-subtle text-danger-soft border-danger/40'
                            : req.priority === 'HIGH'
                              ? 'bg-warning-subtle text-warning-soft border-warning/40'
                              : 'bg-surface-hover text-fg border-border-strong'
                            }`}
                        >
                          {req.priority}
                        </span>

                        <span className="text-xs font-semibold text-primary-soft">
                          De: Setor {req.fromDept}
                        </span>

                        <span
                          className={`text-[11px] font-semibold px-2 py-0.2 rounded-full ${req.status === 'COMPLETED'
                            ? 'bg-success-subtle text-success-soft'
                            : req.status === 'IN_PROGRESS'
                              ? 'bg-info-subtle text-info-soft'
                              : 'bg-warning-subtle text-warning-soft'
                            }`}
                        >
                          ● {req.status}
                        </span>
                      </div>

                      <h4 className="text-sm font-semibold text-fg">{req.title}</h4>
                      <p className="text-xs text-fg-muted line-clamp-2">{req.description}</p>

                      <div className="flex items-center gap-3 text-[11px] text-fg-muted pt-1">
                        <span>Solicitante: <strong className="text-fg">{req.requester?.name || 'Membro'}</strong></span>
                        {req.dueDate && (
                          <span>
                            SLA:{' '}
                            <strong className="text-warning-soft">
                              {formatDueDate(req.dueDate)}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {req.status === 'PENDING' && (
                        <Button size="sm" onClick={() => handleUpdateReqStatus(req.id, 'IN_PROGRESS')}>
                          Iniciar Atendimento
                        </Button>
                      )}

                      {req.status === 'IN_PROGRESS' && (
                        <button
                          onClick={() => handleUpdateReqStatus(req.id, 'COMPLETED')}
                          className="px-3 py-1.5 rounded-lg bg-success hover:bg-success/90 text-primary-foreground font-semibold text-xs transition-colors flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Concluir
                        </button>
                      )}

                      {req.linkedCardId && (
                        <Link
                          href={`/setores/${deptParam}?openCard=${req.linkedCardId}`}
                          className="p-1.5 text-fg-muted hover:text-fg rounded-lg bg-surface-hover transition-colors"
                          title="Ver card gerado no funil"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Create Card Modal for Active Pipe */}
      {isCreateCardModalOpen && activePipe && activePipe.phases.length > 0 && (
        <CreateCardModal
          phaseId={activePipe.phases[0].id}
          phases={activePipe.phases}
          users={users}
          onClose={() => setIsCreateCardModalOpen(false)}
          onCardCreated={() => {
            fetchSectorData();
            setIsCreateCardModalOpen(false);
          }}
        />
      )}

      {/* Global Create Request Modal */}
      <CreateRequestModal
        isOpen={isCreateRequestModalOpen}
        onClose={() => setIsCreateRequestModalOpen(false)}
        defaultToDept={currentSector.code}
        onSuccess={fetchSectorData}
      />

      {/* Create Custom Pipe Modal for GENTE */}
      <CreatePipeModal
        isOpen={isCreatePipeModalOpen}
        onClose={() => setIsCreatePipeModalOpen(false)}
        defaultDepartment={currentSector.code}
        {...(currentSector.code === 'NEGOCIOS'
          ? { initialName: 'Funil de Vendas & Negociação', initialPhases: SALES_PIPE_PHASES }
          : {})}
        onSuccess={(newPipe) => {
          setPipes((prev) => [...prev, newPipe]);
          setSelectedPipeId(newPipe.id);
          setGenteViewMode('KANBAN');
        }}
      />

      {/* AdmJurFin: Modal Nova Movimentação Financeira */}
      {isNewTransactionModalOpen && (
        <Modal
          title="Nova Movimentação Financeira"
          onClose={() => setIsNewTransactionModalOpen(false)}
          size="sm"
          closeOnBackdrop={false}
          footer={
            <>
              <Button variant="secondary" onClick={() => setIsNewTransactionModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" form="transaction-form">
                Salvar Lançamento
              </Button>
            </>
          }
        >
          <form id="transaction-form" onSubmit={handleCreateTransaction} className="space-y-3 text-xs">
            <Field label="Descrição" required>
              <Input
                type="text"
                value={transDesc}
                onChange={(e) => setTransDesc(e.target.value)}
                placeholder="Ex: Parcela 1/2 Projeto X ou Hospedagem Cloud"
                required
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Valor (R$)" required>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={transAmount}
                  onChange={(e) => setTransAmount(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </Field>
              <Field label="Tipo">
                <Select value={transType} onChange={(e) => setTransType(e.target.value as any)}>
                  <option value="INFLOW">Receita (Entrada)</option>
                  <option value="OUTFLOW">Despesa (Saída)</option>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Categoria">
                <Select value={transCategory} onChange={(e) => setTransCategory(e.target.value)}>
                  <option value="Projeto">Projeto</option>
                  <option value="Ferramenta">Ferramenta / Software</option>
                  <option value="Reembolso">Reembolso</option>
                  <option value="Evento">Evento / Treinamento</option>
                  <option value="Outros">Outros</option>
                </Select>
              </Field>
              <Field label="Status">
                <Select value={transStatus} onChange={(e) => setTransStatus(e.target.value as any)}>
                  <option value="PAID">Liquidado / Pago</option>
                  <option value="PENDING">Pendente</option>
                </Select>
              </Field>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
