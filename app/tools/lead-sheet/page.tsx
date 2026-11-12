'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as XLSX from 'xlsx';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { ProspectLead, LeadProspectStatus, User, getUserCargoTitle } from '@/types';
import { ConvertLeadModal } from '@/components/modals/ConvertLeadModal';
import { useProfile } from '@/contexts/ProfileContext';
import {
  FileSpreadsheet,
  Upload,
  Search,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Filter,
  Trash2,
  Save,
  Sparkles,
  ExternalLink,
  RefreshCw,
  Zap,
  Download,
  Calendar,
  User as UserIcon,
  Phone,
  Users,
  EyeOff,
  Eye,
  ChevronDown,
  RotateCcw,
  Ban,
  Building2,
  Clock,
  Briefcase,
  ShieldAlert,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { canAssignLeads, canBeLeadAssignee, canUseNegociosTools } from '@/lib/permissions';
import { LoadingState, EmptyState, Badge } from '@/components/ui/Display';
import { Field } from '@/components/ui/Field';
import { PageHeader } from '@/components/ui/Display';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Button, IconButton, ButtonLink } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Display';

type TabType = 'TRIAGE' | 'MEETING';

function formatMeetingDate(dateStr?: string | null) {
  if (!dateStr) return 'Data a definir';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

export default function LeadSheetPage() {
  const router = useRouter();
  const { currentProfile } = useProfile();

  // Permission: Only Negócios members and President can manage leads
  const canManageLeads = canUseNegociosTools(currentProfile);
  const canAssign = canAssignLeads(currentProfile);

  const [leads, setLeads] = useState<ProspectLead[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  // Responsáveis possíveis: Negócios + Presidência (lib/permissions: canBeLeadAssignee)
  const negociosUsers = users.filter((u) => canBeLeadAssignee(u) && u.departmentCode === 'NEGOCIOS');
  const presidenciaUsers = users.filter((u) => canBeLeadAssignee(u) && u.globalRole !== null);
  // Quem não pode atribuir só assume leads sem dono ou libera os seus (o servidor valida de novo).
  const canChangeAssignee = (lead: ProspectLead) =>
    canManageLeads && (canAssign || !lead.assignedTo || lead.assignedTo === currentProfile?.id);
  const assignOptionsFor = (lead: ProspectLead, list: User[]) =>
    canAssign ? list : list.filter((u) => u.id === currentProfile?.id || u.id === lead.assignedTo);
  const [activeTab, setActiveTab] = useState<TabType>('TRIAGE');
  const [showDiscardedDrawer, setShowDiscardedDrawer] = useState<boolean>(false);
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    inProgress: 0,
    converted: 0,
    discarded: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Convert Lead Modal State
  const [convertingLead, setConvertingLead] = useState<ProspectLead | null>(null);

  // File Upload & Mapping State
  const [isUploading, setIsUploading] = useState(false);
  const [parsedPreview, setParsedPreview] = useState<any[] | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState({
    companyName: '',
    contactName: '',
    contactInfo: '',
    segment: '',
    actionPlan: '',
    notes: '',
  });

  const fetchData = async () => {
    if (!canManageLeads) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const url = new URL('/api/tools/leads', window.location.origin);
      if (statusFilter !== 'ALL') url.searchParams.set('status', statusFilter);
      if (searchQuery) url.searchParams.set('q', searchQuery);

      const [leadsRes, usersRes] = await Promise.all([
        fetch(url.toString()),
        fetch('/api/users'),
      ]);

      if (!leadsRes.ok || !usersRes.ok) throw new Error('Erro ao carregar dados do servidor.');

      const leadsData = await leadsRes.json();
      const usersData = await usersRes.json();

      setLeads(leadsData.leads || []);
      setUsers(usersData || []);
      setStats(
        leadsData.stats || {
          total: 0,
          pending: 0,
          inProgress: 0,
          converted: 0,
          discarded: 0,
        }
      );
    } catch (err: any) {
      toast.error(err.message || 'Erro ao carregar dados.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  // canManageLeads: recarrega quando o perfil chega depois do primeiro render (F5)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, searchQuery, canManageLeads]);

  // Handle Excel File Drop / Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'array' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const rawData = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });

        if (rawData.length === 0) {
          toast.error('A planilha importada está vazia.');
          setIsUploading(false);
          return;
        }

        const detectedCols = Object.keys(rawData[0]);
        setColumns(detectedCols);

        // Auto-match columns based on header keywords
        const newMap = {
          companyName:
            detectedCols.find((c) =>
              /empresa|nome|company|cliente|razao/i.test(c)
            ) || detectedCols[0] || '',
          contactName:
            detectedCols.find((c) => /contato|decisor|responsavel/i.test(c)) || '',
          contactInfo:
            detectedCols.find((c) => /telefone|email|whatsapp|celular|phone/i.test(c)) || '',
          segment:
            detectedCols.find((c) => /segmento|nicho|setor|industria/i.test(c)) || '',
          actionPlan:
            detectedCols.find((c) => /acao|abordagem|plano|fazer|action/i.test(c)) || '',
          notes:
            detectedCols.find((c) => /obs|observac|notas|contexto/i.test(c)) || '',
        };

        setMapping(newMap);
        setParsedPreview(rawData);
        toast.success(`Planilha "${file.name}" lida com sucesso! ${rawData.length} linhas encontradas.`);
      } catch (err: any) {
        toast.error('Erro ao processar planilha. Verifique o formato do arquivo.');
      } finally {
        setIsUploading(false);
      }
    };

    reader.readAsArrayBuffer(file);
  };

  // Save Parsed Batch to Database
  const handleSaveBatch = async () => {
    if (!parsedPreview || !mapping.companyName) {
      toast.error('Selecione a coluna correspondente ao Nome da Empresa.');
      return;
    }

    const formattedLeads = parsedPreview.map((row) => ({
      companyName: String(row[mapping.companyName] || 'Empresa Sem Nome'),
      contactName: mapping.contactName ? String(row[mapping.contactName] || '') : '',
      contactInfo: mapping.contactInfo ? String(row[mapping.contactInfo] || '') : '',
      segment: mapping.segment ? String(row[mapping.segment] || '') : '',
      actionPlan: mapping.actionPlan
        ? String(row[mapping.actionPlan] || '')
        : 'Qualificar interesse e agendar reunião de diagnóstico',
      notes: mapping.notes ? String(row[mapping.notes] || '') : '',
    }));

    try {
      const res = await fetch('/api/tools/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leads: formattedLeads }),
      });

      if (!res.ok) throw new Error('Erro ao salvar lote de leads.');

      const result = await res.json();
      toast.success(`${result.count} leads importados com sucesso!`);
      setParsedPreview(null);
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao importar.');
    }
  };

  // Update Lead Details
  const handleUpdateLead = async (id: string, updates: Partial<ProspectLead>) => {
    try {
      const res = await fetch(`/api/tools/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });

      if (!res.ok) throw new Error('Erro ao atualizar lead.');

      setLeads((prev) =>
        prev.map((l) => (l.id === id ? { ...l, ...updates } : l))
      );
      toast.success('Lead atualizado.');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar.');
    }
  };

  // Discard Lead (Send to hidden list)
  const handleDiscardLead = async (id: string) => {
    try {
      const res = await fetch(`/api/tools/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'DISCARDED' }),
      });

      if (!res.ok) throw new Error('Erro ao descartar lead.');

      setLeads((prev) =>
        prev.map((l) => (l.id === id ? { ...l, status: 'DISCARDED' as LeadProspectStatus } : l))
      );
      setStats((prev) => ({
        ...prev,
        pending: Math.max(0, prev.pending - 1),
        discarded: prev.discarded + 1,
      }));

      toast.success('Lead descartado e movido para a lista oculta.', {
        action: {
          label: 'Desfazer',
          onClick: () => handleRestoreLead(id),
        },
        duration: 5000,
      });
    } catch (err: any) {
      toast.error(err.message || 'Erro ao descartar.');
    }
  };

  // Restore Lead from Discarded (Return to active triage)
  const handleRestoreLead = async (id: string) => {
    try {
      const res = await fetch(`/api/tools/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'PENDING' }),
      });

      if (!res.ok) throw new Error('Erro ao restaurar lead.');

      setLeads((prev) =>
        prev.map((l) => (l.id === id ? { ...l, status: 'PENDING' as LeadProspectStatus } : l))
      );
      setStats((prev) => ({
        ...prev,
        pending: prev.pending + 1,
        discarded: Math.max(0, prev.discarded - 1),
      }));

      toast.success('Lead restaurado para a triagem ativa!');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao restaurar.');
    }
  };

  // Revert Conversion back to Triage
  const handleRevertLead = async (id: string) => {
    if (!confirm('Deseja reverter este lead de volta para a lista de triagem?')) return;
    try {
      const res = await fetch(`/api/tools/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'IN_PROGRESS' }),
      });

      if (!res.ok) throw new Error('Erro ao reverter lead.');

      setLeads((prev) =>
        prev.map((l) => (l.id === id ? { ...l, status: 'IN_PROGRESS' as LeadProspectStatus } : l))
      );
      setStats((prev) => ({
        ...prev,
        inProgress: prev.inProgress + 1,
        converted: Math.max(0, prev.converted - 1),
      }));

      toast.success('Lead revertido para a triagem ativa.');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao reverter.');
    }
  };

  // Callback when lead is converted via modal -> Automatically switch to Meeting tab
  const handleConversionSuccess = (newCardId: string) => {
    setActiveTab('MEETING');
    toast.success('Lead convertido! Nova plaquinha gerada na aba "Reunião Marcada".', {
      action: {
        label: 'Ver no Funil',
        onClick: () => router.push(`/pipe?openCard=${newCardId}`),
      },
      duration: 7000,
    });
    fetchData();
  };

  // Delete Lead permanently
  const handleDeleteLead = async (id: string) => {
    if (!confirm('Deseja excluir permanentemente este lead?')) return;

    try {
      const res = await fetch(`/api/tools/leads/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Erro ao excluir.');

      toast.success('Lead removido.');
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao excluir.');
    }
  };

  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');

  // Partition leads for views
  let triageLeads = leads.filter(
    (l) => l.status === 'PENDING' || l.status === 'IN_PROGRESS'
  );

  if (assigneeFilter !== 'ALL') {
    if (assigneeFilter === 'UNASSIGNED') {
      triageLeads = triageLeads.filter((l) => !l.assignedTo);
    } else {
      triageLeads = triageLeads.filter((l) => l.assignedTo === assigneeFilter);
    }
  }

  const meetingLeads = leads.filter((l) => l.status === 'CONVERTED_TO_PIPE');
  const discardedLeads = leads.filter((l) => l.status === 'DISCARDED');

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      <SciTecNavbar />

      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        {/* Header & Stats Banner */}
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-4 bg-surface-raised border border-primary/30 p-6 rounded-card shadow-card">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-primary-soft pb-1">
              <Link href="/setores/negocios?tab=TOOLS" className="hover:underline flex items-center gap-1">
                <ArrowLeft className="w-3.5 h-3.5" /> Ferramentas de Negócios
              </Link>
              <span className="text-fg-subtle">/</span>
              <span className="text-fg">Planilha de Leads</span>
            </div>
            <PageHeader icon={FileSpreadsheet} title="Anotação e Triagem de Leads via Planilha" subtitle="Importe listas de prospecção em Excel/CSV, anote o plano de ação de cada lead e converta direto para a fase Reunião marcada do Funil SciTec." />
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <Link
              href="/tools/lead-filter"
              className="px-4 py-2.5 rounded-control bg-primary-subtle hover:bg-primary-subtle border border-primary/40 text-primary-soft font-semibold text-xs flex items-center justify-center gap-2 shadow transition-all hover:scale-[1.02]"
              title="Abrir modo de decisão rápida individual de leads"
            >
              <Filter className="w-4 h-4 text-primary-soft" /> Triagem Rápida
            </Link>

            <a
              href="/planilha_teste_leads_scitec.xlsx"
              download="planilha_teste_leads_scitec.xlsx"
              className="px-4 py-2.5 rounded-control bg-primary-subtle hover:bg-primary-subtle border border-primary/30 text-primary-soft font-semibold text-xs flex items-center justify-center gap-2 shadow transition-colors"
              title="Baixar planilha de teste com 5 leads reais da SciTec"
            >
              <Download className="w-4 h-4 text-primary-soft" /> Baixar Planilha Teste (.xlsx)
            </a>

            {canManageLeads ? (
              <label className="cursor-pointer px-5 py-2.5 rounded-control bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-xs flex items-center justify-center gap-2 shadow-card transition-all transform hover:-translate-y-0.5">
                <Upload className="w-4 h-4" /> Importar Planilha (.xlsx/.csv)
                <input
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            ) : (
              <div className="px-4 py-2.5 rounded-control bg-surface-raised/90 border border-border text-xs text-fg-muted font-medium flex items-center justify-center gap-2">
                <Lock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" aria-hidden="true" />Importação restrita a Negócios
              </div>
            )}
          </div>
        </div>

        {/* Módulo Exclusivo: Bloqueio Total para Outros Setores */}
        {!canManageLeads ? (
          <ErrorState
            icon={Lock}
            tone="warning"
            title="Acesso restrito: módulo exclusivo de Negócios"
            description="A anotação, triagem e designação de leads é confidencial e de uso interno da Diretoria de Negócios. Membros de outros setores (Mídias, Gente ou AdmJurFin) não têm autorização para visualizar ou manipular a carteira de prospecção da SciTec jr."
            action={
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link
                  href="/setores/negocios"
                  className="inline-flex items-center min-h-10 px-5 rounded-control bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  Ir para o Setor de Negócios
                </Link>
                <Link
                  href="/"
                  className="inline-flex items-center min-h-10 px-5 rounded-control bg-surface-hover hover:bg-surface-hover text-fg font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  Voltar à Página Inicial
                </Link>
              </div>
            }
            className="max-w-lg mx-auto"
          />
        ) : (
          <>

        {/* Stats Quick Overview (Clickable Tabs/Filters) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div className="bg-surface-raised/80 border border-border p-3.5 rounded-control flex items-center justify-between">
            <span className="text-fg-muted font-medium">Total de Leads:</span>
            <span className="font-semibold text-fg text-sm">{stats.total}</span>
          </div>

          <button
            onClick={() => setActiveTab('TRIAGE')}
            className={`p-3.5 rounded-control flex items-center justify-between transition-all text-left border ${
              activeTab === 'TRIAGE'
                ? 'bg-primary-subtle border-primary/40 shadow-card'
                : 'bg-surface-raised/80 border-primary/30 hover:border-primary/30'
            }`}
          >
            <span className="text-primary-soft font-medium">Leads em Triagem:</span>
            <span className="font-semibold text-primary-soft text-sm">{triageLeads.length}</span>
          </button>

          <button
            onClick={() => setActiveTab('MEETING')}
            className={`p-3.5 rounded-control flex items-center justify-between transition-all text-left border ${
              activeTab === 'MEETING'
                ? 'bg-primary-subtle border-primary/40 shadow-card'
                : 'bg-surface-raised/80 border-primary/30 hover:border-primary/30'
            }`}
          >
            <span className="text-primary-soft font-medium">Reunião Marcada:</span>
            <span className="font-semibold text-primary-soft text-sm">{meetingLeads.length}</span>
          </button>

          <button
            onClick={() => setShowDiscardedDrawer((prev) => !prev)}
            className={`p-3.5 rounded-control flex items-center justify-between transition-all text-left border ${
              showDiscardedDrawer
                ? 'bg-danger-subtle border-danger/40 shadow-card'
                : 'bg-surface-raised/80 border-danger/30 hover:border-danger/30'
            }`}
          >
            <span className="text-danger-soft font-medium">Lista Oculta (Descartados):</span>
            <span className="font-semibold text-danger-soft text-sm">{discardedLeads.length}</span>
          </button>
        </div>

        {/* Excel Import Mapping Modal / Preview */}
        {parsedPreview && (
          <div className="bg-surface-raised border border-primary/40 p-6 rounded-card space-y-6 shadow-overlay animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h3 className="font-semibold text-lg text-fg flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-primary-soft" /> Mapeamento de Colunas da Planilha
                </h3>
                <p className="text-xs text-fg-muted">
                  {parsedPreview.length} linhas detectadas. Confirme quais colunas da sua planilha correspondem a cada atributo do lead.
                </p>
              </div>
              <button
                onClick={() => setParsedPreview(null)}
                className="text-xs text-fg-muted hover:text-fg px-3 py-1.5 rounded-lg border border-border-strong"
              >
                Cancelar
              </button>
            </div>

            {/* Select Mappers Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label htmlFor="page-1" className="block font-semibold text-primary-soft mb-1">
                  Nome da Empresa / Cliente <span className="text-danger-soft">*</span>
                </label>
                <Select id="page-1"
                  value={mapping.companyName}
                  onChange={(e) => setMapping({ ...mapping, companyName: e.target.value })}
                  className="w-full"
                >
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="ls-2" className="block font-semibold text-fg mb-1">
                  Contato Principal (Nome)
                </label>
                <Select id="ls-2"
                  value={mapping.contactName}
                  onChange={(e) => setMapping({ ...mapping, contactName: e.target.value })}
                  className="w-full"
                >
                  <option value="">-- Ignorar ou Nenhum --</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="ls-3" className="block font-semibold text-fg mb-1">
                  Telefone / E-mail / WhatsApp
                </label>
                <Select id="ls-3"
                  value={mapping.contactInfo}
                  onChange={(e) => setMapping({ ...mapping, contactInfo: e.target.value })}
                  className="w-full"
                >
                  <option value="">-- Ignorar ou Nenhum --</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="ls-4" className="block font-semibold text-fg mb-1">
                  Segmento / Nicho
                </label>
                <Select id="ls-4"
                  value={mapping.segment}
                  onChange={(e) => setMapping({ ...mapping, segment: e.target.value })}
                  className="w-full"
                >
                  <option value="">-- Ignorar ou Nenhum --</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="ls-5" className="block font-semibold text-fg mb-1">
                  Plano de Ação / Recomendação
                </label>
                <Select id="ls-5"
                  value={mapping.actionPlan}
                  onChange={(e) => setMapping({ ...mapping, actionPlan: e.target.value })}
                  className="w-full"
                >
                  <option value="">-- Ignorar ou Valor Padrão --</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="ls-6" className="block font-semibold text-fg mb-1">
                  Observações / Contexto
                </label>
                <Select id="ls-6"
                  value={mapping.notes}
                  onChange={(e) => setMapping({ ...mapping, notes: e.target.value })}
                  className="w-full"
                >
                  <option value="">-- Ignorar ou Nenhum --</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Preview First 3 Rows */}
            <div className="border border-border rounded-control overflow-hidden bg-surface-sunken/60 p-3 space-y-2">
              <span className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">
                Pré-visualização dos 3 primeiros registros:
              </span>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs text-fg">
                  <thead className="border-b border-border text-primary-soft">
                    <tr>
                      <th className="p-2">Empresa</th>
                      <th className="p-2">Contato</th>
                      <th className="p-2">Info</th>
                      <th className="p-2">Segmento</th>
                      <th className="p-2">Plano de Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedPreview.slice(0, 3).map((row, idx) => (
                      <tr key={idx} className="border-b border-border/40">
                        <td className="p-2 font-semibold text-fg">{row[mapping.companyName] || '-'}</td>
                        <td className="p-2">{mapping.contactName ? row[mapping.contactName] : '-'}</td>
                        <td className="p-2">{mapping.contactInfo ? row[mapping.contactInfo] : '-'}</td>
                        <td className="p-2">{mapping.segment ? row[mapping.segment] : '-'}</td>
                        <td className="p-2">{mapping.actionPlan ? row[mapping.actionPlan] : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={handleSaveBatch}
                className="px-6 py-2.5 text-xs font-semibold text-primary-foreground bg-primary hover:bg-primary-hover rounded-control shadow-card transition-colors flex items-center gap-2"
              >
                <Save className="w-4 h-4" /> Confirmar & Salvar {parsedPreview.length} Leads
              </button>
            </div>
          </div>
        )}

        {/* Main Navigation Tabs Bar */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('TRIAGE')}
              className={`px-4 py-2.5 rounded-control font-semibold text-xs flex items-center gap-2 transition-all ${
                activeTab === 'TRIAGE'
                  ? 'bg-primary text-primary-foreground shadow-card'
                  : 'bg-surface-raised/80 text-fg-muted hover:text-fg border border-border hover:bg-surface-hover'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Leads em Triagem</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  activeTab === 'TRIAGE' ? 'bg-primary-subtle text-fg' : 'bg-surface-hover text-primary-soft'
                }`}
              >
                {triageLeads.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('MEETING')}
              className={`px-4 py-2.5 rounded-control font-semibold text-xs flex items-center gap-2 transition-all ${
                activeTab === 'MEETING'
                  ? 'bg-primary text-primary-foreground shadow-card'
                  : 'bg-surface-raised/80 text-fg-muted hover:text-fg border border-border hover:bg-surface-hover'
              }`}
            >
              <Calendar className="w-4 h-4" />
              <span>Reunião Marcada</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  activeTab === 'MEETING' ? 'bg-primary-subtle text-fg' : 'bg-surface-hover text-primary-soft'
                }`}
              >
                {meetingLeads.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end flex-wrap">
            {/* Filter by Member / Assignee */}
            <Select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              
            >
              <option value="ALL">Todos os Responsáveis</option>
              <option value="UNASSIGNED">Sem Responsável</option>
              <optgroup label="Equipe de Negócios">
                {negociosUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({getUserCargoTitle(u)})
                  </option>
                ))}
              </optgroup>
              {presidenciaUsers.length > 0 && (
                <optgroup label="Presidência">
                  {presidenciaUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({getUserCargoTitle(u)})
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-primary-soft absolute left-3 top-2.5" />
              <Input
                type="text"
                placeholder="Buscar por empresa, contato..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 placeholder:text-fg-muted"
              />
            </div>

            <button
              onClick={() => setShowDiscardedDrawer((prev) => !prev)}
              className={`px-3 py-1.5 rounded-control text-xs font-semibold border flex items-center gap-1.5 transition-colors shrink-0 ${
                showDiscardedDrawer
                  ? 'bg-danger-subtle text-danger-soft border-danger/30 shadow'
                  : 'bg-surface-raised/70 text-fg-muted hover:text-fg border-border'
              }`}
              title="Alternar visibilidade da lista oculta de descartados"
            >
              <EyeOff className="w-3.5 h-3.5 text-danger-soft" />
              <span className="hidden md:inline">Descartados</span>
              <span className="px-1.5 py-0.2 rounded-full bg-danger-subtle text-danger-soft text-[11px] font-semibold">
                {discardedLeads.length}
              </span>
            </button>
          </div>
        </div>

        {/* TAB 1: Leads em Triagem Ativa */}
        {activeTab === 'TRIAGE' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {loading ? (
              <LoadingState label="Carregando lista de leads…" />
            ) : triageLeads.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="Nenhum lead pendente nesta lista de triagem!"
                description='Todos os leads foram convertidos em reuniões ou descartados. Importe uma nova planilha ou confira a aba "Reunião Marcada".'
              />
            ) : (
              <ul className="space-y-3">
                {triageLeads.map((lead) => (
                  <li key={lead.id} className="rounded-card border border-border bg-surface-raised p-4 md:p-5 shadow-card space-y-4">
                    {/* Cabeçalho do lead: empresa, segmento, status e ações */}
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-fg break-words">{lead.companyName}</h3>
                          {lead.segment && <Badge tone="primary">{lead.segment}</Badge>}
                        </div>
                        <p className="text-xs text-fg-muted">
                          Importado em {new Date(lead.createdAt).toLocaleDateString('pt-BR')}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                          <span className="text-fg">
                            <span className="text-fg-muted">Contato: </span>
                            <span className="font-semibold">{lead.contactName || 'Sem nome'}</span>
                          </span>
                          <span className="text-primary-soft break-all">{lead.contactInfo || '-'}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                        <Select
                          value={lead.status}
                          disabled={!canManageLeads}
                          aria-label={`Status de ${lead.companyName}`}
                          onChange={(e) => {
                            const newStatus = e.target.value as LeadProspectStatus;
                            if (newStatus === 'DISCARDED') {
                              handleDiscardLead(lead.id);
                            } else {
                              handleUpdateLead(lead.id, { status: newStatus });
                            }
                          }}
                          className={`w-40 font-semibold ${
                            lead.status === 'IN_PROGRESS' ? 'text-primary-soft border-primary/60' : 'text-warning-soft border-warning/50'
                          }`}
                        >
                          <option value="PENDING">Pendente</option>
                          <option value="IN_PROGRESS">Em Triagem</option>
                          <option value="DISCARDED">Descartado</option>
                        </Select>
                        {!canManageLeads ? (
                          <Badge>Somente Leitura</Badge>
                        ) : (
                          <>
                            <Button size="sm" onClick={() => setConvertingLead(lead)} title="Agendar reunião e criar Card no Funil de Vendas">
                              <Zap className="w-3.5 h-3.5 text-warning-soft" aria-hidden="true" /> Converter p/ Card
                            </Button>
                            <IconButton variant="danger-ghost" icon={Ban} onClick={() => handleDiscardLead(lead.id)} aria-label="Descartar lead (mover para lista escondida)" />
                            <IconButton variant="danger-ghost" icon={Trash2} onClick={() => handleDeleteLead(lead.id)} aria-label="Excluir permanentemente" />
                          </>
                        )}
                      </div>
                    </div>

                    {/* Atributos editáveis */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <Field label="Responsável">
                        <Select
                          value={lead.assignedTo || ''}
                          onChange={(e) => {
                            const val = e.target.value || null;
                            handleUpdateLead(lead.id, { assignedTo: val });
                          }}
                          disabled={!canChangeAssignee(lead)}
                        >
                          <option value="">Não atribuído</option>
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
                      </Field>
                      <Field label="Plano de ação / abordagem">
                        <Textarea
                          defaultValue={lead.actionPlan}
                          disabled={!canManageLeads}
                          onBlur={(e) => {
                            if (e.target.value !== lead.actionPlan) {
                              handleUpdateLead(lead.id, { actionPlan: e.target.value });
                            }
                          }}
                          placeholder={canManageLeads ? 'Digite o plano de abordagem...' : 'Sem plano de abordagem definido'}
                        />
                      </Field>
                      <Field label="Observações">
                        <Textarea
                          defaultValue={lead.notes || ''}
                          disabled={!canManageLeads}
                          onBlur={(e) => {
                            if (e.target.value !== (lead.notes || '')) {
                              handleUpdateLead(lead.id, { notes: e.target.value });
                            }
                          }}
                          placeholder={canManageLeads ? 'Anotações livres...' : 'Nenhuma anotação'}
                        />
                      </Field>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* TAB 2: Reunião Marcada (Plaquinhas Visuais) */}
        {activeTab === 'MEETING' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {meetingLeads.length === 0 ? (
              <div className="p-12 text-center bg-surface-raised/40 border border-border/80 rounded-card space-y-3">
                <Calendar className="w-10 h-10 text-primary-soft mx-auto" />
                <h4 className="text-base font-semibold text-fg">Nenhuma reunião marcada ainda</h4>
                <p className="text-xs text-fg-muted max-w-md mx-auto">
                  Converta leads na aba "Leads em Triagem" definindo a data da reunião e o consultor. Eles se transformarão automaticamente em plaquinhas aqui e entrarão no Funil de Vendas!
                </p>
                <button
                  onClick={() => setActiveTab('TRIAGE')}
                  className="px-4 py-2 bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-xs rounded-control shadow-card transition-colors inline-flex items-center gap-2"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Ir para Leads em Triagem
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {meetingLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="p-5 rounded-card bg-surface-raised border border-primary/30 hover:border-primary/40 transition-all duration-200 shadow-card flex flex-col justify-between group"
                  >
                    {/* Header da Plaquinha */}
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-primary-soft flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-primary-soft" /> Reunião Marcada
                          </span>
                          <h4 className="text-base font-semibold text-fg group-hover:text-primary-soft transition-colors">
                            {lead.companyName}
                          </h4>
                        </div>

                        {lead.pipeCard && (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border shadow-sm shrink-0"
                            style={{
                              borderColor: lead.pipeCard.phaseColor ? `${lead.pipeCard.phaseColor}60` : '#6366f160',
                              backgroundColor: lead.pipeCard.phaseColor ? `${lead.pipeCard.phaseColor}20` : '#6366f120',
                              color: lead.pipeCard.phaseColor || '#6670c9',
                            }}
                          >
                            <span
                              className="w-2 h-2 rounded-full animate-pulse"
                              style={{ backgroundColor: lead.pipeCard.phaseColor || '#6670c9' }}
                            />
                            {lead.pipeCard.phaseName}
                          </span>
                        )}
                      </div>

                      {/* Box Destaque de Agendamento da Reunião */}
                      <div className="flex items-center gap-2.5 p-2.5 rounded-control bg-primary-subtle border border-primary/30 text-primary-soft text-xs">
                        <Clock className="w-4 h-4 text-primary-soft shrink-0" />
                        <div>
                          <span className="text-[11px] text-primary-soft uppercase block font-semibold">Data da Reunião:</span>
                          <strong className="text-fg font-semibold text-xs">
                            {formatMeetingDate(lead.pipeCard?.meetingDate)}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Informações da Plaquinha */}
                    <div className="my-4 space-y-2 text-xs text-fg">
                      <div className="flex items-center gap-2">
                        <UserIcon className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                        <span className="font-semibold text-fg">{lead.contactName || 'Contato a qualificar'}</span>
                      </div>

                      {lead.contactInfo && (
                        <div className="flex items-center gap-2 text-fg-muted">
                          <Phone className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                          <span className="truncate">{lead.contactInfo}</span>
                        </div>
                      )}

                      {lead.pipeCard?.assigneeName && (
                        <div className="flex items-center gap-2 text-primary-soft">
                          <Users className="w-3.5 h-3.5 text-primary-soft shrink-0" />
                          <span>Consultor: <strong className="text-fg">{lead.pipeCard.assigneeName}</strong></span>
                        </div>
                      )}

                      {lead.segment && (
                        <div className="pt-1">
                          <span className="px-2 py-0.5 rounded-md bg-surface-hover border border-border-strong text-[11px] font-semibold text-primary-soft">
                            {lead.segment}
                          </span>
                        </div>
                      )}

                      {lead.actionPlan && (
                        <div className="p-2.5 rounded-control bg-surface-sunken/80 border border-border/80 text-[11px] text-fg-muted line-clamp-2">
                          <strong className="text-fg not-italic block mb-0.5">Plano de Ação:</strong>
                          {lead.actionPlan}
                        </div>
                      )}
                    </div>

                    {/* Rodapé da Plaquinha com Ações */}
                    <div className="pt-3 border-t border-border/80 flex items-center justify-between gap-2">
                      {canManageLeads && (
                        <button
                          onClick={() => handleRevertLead(lead.id)}
                          className="text-[11px] font-medium text-fg-muted hover:text-fg transition-colors"
                          title="Reverter este lead para a lista de triagem"
                        >
                          Reverter p/ Triagem
                        </button>
                      )}

                      {lead.pipeCardId && (
                        <ButtonLink
                          href={`/pipe?openCard=${encodeURIComponent(lead.pipeCardId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          size="sm"
                          icon={ExternalLink}
                          aria-label={`Abrir ${lead.companyName} no funil (nova aba)`}
                        >
                          Abrir no Funil
                        </ButtonLink>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SEÇÃO ESCONDIDA: Leads Descartados */}
        <div className="mt-8 border border-border/80 rounded-card bg-surface-sunken/70 overflow-hidden shadow-card transition-all">
          <button
            onClick={() => setShowDiscardedDrawer(!showDiscardedDrawer)}
            className="w-full px-6 py-4 flex items-center justify-between text-left text-xs font-semibold text-fg-muted hover:text-fg hover:bg-surface-raised/50 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <EyeOff className="w-4 h-4 text-danger-soft" />
              <span>Lista Oculta de Leads Descartados</span>
              <span className="px-2 py-0.5 rounded-full bg-danger-subtle text-danger-soft border border-danger/30 text-[11px] font-semibold">
                {discardedLeads.length} descartados
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] text-fg-muted">
              <span>{showDiscardedDrawer ? 'Ocultar lista' : 'Exibir lista escondida'}</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${
                  showDiscardedDrawer ? 'rotate-180 text-primary-soft' : ''
                }`}
              />
            </div>
          </button>

          {showDiscardedDrawer && (
            <div className="p-6 border-t border-border bg-surface-raised/40 space-y-4 animate-in fade-in duration-200">
              {discardedLeads.length === 0 ? (
                <p className="text-center py-6 text-xs text-fg-muted">
                  Nenhum lead descartado nesta lista oculta.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {discardedLeads.map((lead) => (
                    <div
                      key={lead.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-fg line-through opacity-70">
                            {lead.companyName}
                          </span>
                          {lead.segment && (
                            <span className="text-[11px] px-2 py-0.5 rounded bg-surface-hover text-fg-muted">
                              {lead.segment}
                            </span>
                          )}
                        </div>
                        <div className="text-fg-muted text-[11px]">
                          {lead.contactName || 'Sem contato'} {lead.contactInfo ? `• ${lead.contactInfo}` : ''}
                        </div>
                        {lead.notes && (
                          <p className="text-[11px] text-danger-soft italic">
                            Obs: {lead.notes}
                          </p>
                        )}
                      </div>

                      {canManageLeads ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => handleRestoreLead(lead.id)}
                            className="px-3 py-1.5 rounded-control bg-primary-subtle hover:bg-primary-subtle border border-primary/30 text-primary-soft font-semibold text-xs flex items-center gap-1.5 transition-colors"
                            title="Restaurar lead de volta para a triagem ativa"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-primary-soft" />
                            Restaurar Lead
                          </button>
                          <IconButton variant="danger-ghost" icon={Trash2} onClick={() => handleDeleteLead(lead.id)} aria-label="Excluir definitivamente" />
                        </div>
                      ) : (
                        <span className="text-[11px] text-fg-muted italic shrink-0">Descartado</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </>
    )}
  </main>

      {/* Convert Lead to Funnel Card Modal */}
      {convertingLead && (
        <ConvertLeadModal
          lead={convertingLead}
          users={users}
          onClose={() => setConvertingLead(null)}
          onSuccess={handleConversionSuccess}
        />
      )}
    </div>
  );
}
