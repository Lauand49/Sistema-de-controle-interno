'use client';
import { Button, IconButton } from '@/components/ui/Button';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { useProfile } from '@/contexts/ProfileContext';
import { canEditUnit } from '@/lib/permissions';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import {
  calculateProjectPricing,
  ROLES_RATES,
  CLIENT_SIZE_MODIFIERS,
  URGENCY_MODIFIERS,
  EXPERIENCE_MODIFIERS,
  COMPLEXITY_MODIFIERS,
  BASE_TEAM_SIZE,
  ServiceAllocation,
  ExtraCost,
  ProjectHeader,
} from '@/lib/pricing';
import { toast } from 'sonner';
import {
  Calculator,
  Clock,
  DollarSign,
  Users,
  Flame,
  Layers,
  Award,
  Percent,
  Plus,
  Trash2,
  Copy,
  Check,
  Send,
  Sparkles,
  ArrowLeft,
  Building2,
  FileSpreadsheet,
  Zap,
  Info,
  ChevronRight,
  TrendingUp,
} from 'lucide-react';
import { PageHeader, EmptyState } from '@/components/ui/Display';
import { Input, Select } from '@/components/ui/Input';

interface SavedProposal {
  id: string;
  clientName: string;
  projectName: string;
  input: { projeto: ProjectHeader; servicos: ServiceAllocation[]; custos_extras: ExtraCost[] };
  finalPrice: number;
  cardId: string | null;
  createdAt: string;
  createdBy: { name: string };
}

export default function ProjectPricingPage() {
  const { profiles, currentProfile } = useProfile();
  const canConfigureFunnel = canEditUnit(currentProfile, COMMERCIAL_CONFIG.salesUnitCode);

  // Project Header State
  const [cliente, setCliente] = useState('Cliente Exemplo');
  const [nomeProjeto, setNomeProjeto] = useState('Sistema Web & Dashboard');
  const [porteCliente, setPorteCliente] = useState('MEDIA');
  const [urgencia, setUrgencia] = useState('Média');
  const [nivelExperiencia, setNivelExperiencia] = useState<number>(3);
  const [nivelComplexidade, setNivelComplexidade] = useState<number>(3);
  const [numPessoas, setNumPessoas] = useState<number>(4);
  const [descontoFidelidade, setDescontoFidelidade] = useState<boolean>(false);
  const [descontoComercialPct, setDescontoComercialPct] = useState<number>(0);

  // Dynamic Service Allocations State
  const [servicos, setServicos] = useState<ServiceAllocation[]>([
    { cargo: 'Desenvolvedor (a) Front End', horas: 30, descricao: 'Interface e telas responsivas' },
    { cargo: 'Desenvolvedor Back End', horas: 40, descricao: 'Arquitetura e banco de dados' },
  ]);

  // Dynamic Extra Costs State
  const [custosExtras, setCustosExtras] = useState<ExtraCost[]>([
    { descricao: 'Hospedagem em Nuvem e Domínio (6 meses)', valor_total: 450, categoria: 'Infraestrutura' },
  ]);

  // Funnel Card Creation State
  const [selectedAssignee, setSelectedAssignee] = useState<string>(currentProfile?.id || '');
  const [isSendingToPipe, setIsSendingToPipe] = useState(false);
  const [noRpMessage, setNoRpMessage] = useState<string | null>(null);
  const [copiedProposal, setCopiedProposal] = useState(false);
  const [savedProposals, setSavedProposals] = useState<SavedProposal[]>([]);
  const [loadingSavedProposals, setLoadingSavedProposals] = useState(true);

  const refreshSavedProposals = useCallback(async () => {
    setLoadingSavedProposals(true);
    try {
      const response = await fetch('/api/tools/pricing/proposals', { cache: 'no-store' });
      if (!response.ok) throw new Error('Falha ao carregar propostas salvas.');
      setSavedProposals(await response.json());
    } catch {
      toast.error('Não foi possível carregar as propostas salvas.');
    } finally {
      setLoadingSavedProposals(false);
    }
  }, []);

  useEffect(() => {
    void refreshSavedProposals();
  }, [refreshSavedProposals]);

  // Real-time calculation using pure function
  const pricingResult = useMemo(() => {
    const header: ProjectHeader = {
      cliente,
      nome_projeto: nomeProjeto,
      porte_cliente: porteCliente,
      nivel_experiencia: nivelExperiencia,
      nivel_complexidade: nivelComplexidade,
      urgencia,
      num_pessoas: Number(numPessoas) || 4,
      desconto_fidelidade: descontoFidelidade,
      desconto_comercial: (Number(descontoComercialPct) || 0) / 100,
    };

    return calculateProjectPricing({
      projeto: header,
      servicos,
      custos_extras: custosExtras,
    });
  }, [
    cliente,
    nomeProjeto,
    porteCliente,
    urgencia,
    nivelExperiencia,
    nivelComplexidade,
    numPessoas,
    descontoFidelidade,
    descontoComercialPct,
    servicos,
    custosExtras,
  ]);

  // Helpers for Services
  const addServiceRow = () => {
    setServicos([
      ...servicos,
      { cargo: 'Desenvolvedor Full Stack', horas: 20, descricao: '' },
    ]);
  };

  const updateServiceRow = (index: number, field: keyof ServiceAllocation, value: any) => {
    const updated = [...servicos];
    updated[index] = {
      ...updated[index],
      [field]: field === 'horas' ? Math.max(0, Number(value) || 0) : value,
    };
    setServicos(updated);
  };

  const removeServiceRow = (index: number) => {
    if (servicos.length <= 1) {
      toast.info('O projeto precisa ter pelo menos um papel técnico alocado.');
      return;
    }
    setServicos(servicos.filter((_, i) => i !== index));
  };

  // Helpers for Extra Costs
  const addExtraCostRow = () => {
    setCustosExtras([
      ...custosExtras,
      { descricao: 'Licença / Serviço de Terceiros', valor_total: 150, categoria: 'Outros' },
    ]);
  };

  const updateExtraCostRow = (index: number, field: keyof ExtraCost, value: any) => {
    const updated = [...custosExtras];
    updated[index] = {
      ...updated[index],
      [field]: field === 'valor_total' ? Math.max(0, Number(value) || 0) : value,
    };
    setCustosExtras(updated);
  };

  const removeExtraCostRow = (index: number) => {
    setCustosExtras(custosExtras.filter((_, i) => i !== index));
  };

  // Pre-fill Section 5 Test Specification Case
  const loadSpecificationExample = () => {
    setCliente('Empresa Inovação Ltda');
    setNomeProjeto('Plataforma Web Especializada');
    setPorteCliente('MEDIA');
    setUrgencia('Média');
    setNivelExperiencia(3);
    setNivelComplexidade(3);
    setNumPessoas(4);
    setDescontoFidelidade(false);
    setDescontoComercialPct(0);
    setServicos([
      { cargo: 'Desenvolvedor (a) Front End', horas: 30, descricao: 'Desenvolvimento de telas e UI' },
      { cargo: 'Desenvolvedor Back End', horas: 40, descricao: 'APIs, banco de dados e regras de negócio' },
    ]);
    setCustosExtras([
      { descricao: 'Hospedagem Cloud e Certificados SSL', valor_total: 450, categoria: 'Infraestrutura' },
    ]);
    toast.success('Exemplo oficial da especificação carregado com sucesso!');
  };

  const resetForm = () => {
    setCliente('Novo Cliente');
    setNomeProjeto('Projeto de Solução Digital');
    setPorteCliente('MEDIA');
    setUrgencia('Média');
    setNivelExperiencia(3);
    setNivelComplexidade(3);
    setNumPessoas(4);
    setDescontoFidelidade(false);
    setDescontoComercialPct(0);
    setServicos([
      { cargo: 'Desenvolvedor (a) Front End', horas: 20, descricao: '' },
    ]);
    setCustosExtras([]);
    toast.info('Formulário redefinido.');
  };

  // Commercial Proposal Copy
  const handleCopyProposal = () => {
    const formatBRL = (val: number) =>
      val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    const text = `
========================================
🚀 PROPOSTA COMERCIAL & TÉCNICA - SCITEC JR.
========================================
Cliente: ${cliente}
Projeto: ${nomeProjeto}
Porte do Cliente: ${porteCliente} | Urgência: ${urgencia}
Equipe Alocada: ${numPessoas} pessoas

📋 ALOCAÇÃO DE HORAS & ESCOPO TÉCNICO:
${pricingResult.detalhes_servicos
  .map(
    (s) =>
      `• ${s.cargo}: ${s.horas}h x ${formatBRL(s.valor_hora)}/h = ${formatBRL(
        s.subtotal
      )}${s.descricao ? ` (${s.descricao})` : ''}`
  )
  .join('\n')}

⏱️ Total de Horas Técnicas: ${pricingResult.horas_totais}h
💰 Custo Base de Mão de Obra: ${formatBRL(pricingResult.preco_parcial_horas)}

📊 MODIFICADORES & FATORES TÉCNICOS:
• Porte do Cliente: ${(pricingResult.modificadores.porte * 100).toFixed(0)}% (${formatBRL(
      pricingResult.impactos_financeiros.impacto_porte
    )})
• Urgência: ${(pricingResult.modificadores.urgencia * 100).toFixed(0)}% (${formatBRL(
      pricingResult.impactos_financeiros.impacto_urgencia
    )})
• Experiência no Escopo: ${(pricingResult.modificadores.experiencia * 100).toFixed(0)}% (${formatBRL(
      pricingResult.impactos_financeiros.impacto_experiencia
    )})
• Complexidade Técnica: ${(pricingResult.modificadores.complexidade * 100).toFixed(0)}% (${formatBRL(
      pricingResult.impactos_financeiros.impacto_complexidade
    )})
• Ajuste de Equipe (${numPessoas}p): ${(pricingResult.modificadores.pessoas * 100).toFixed(0)}% (${formatBRL(
      pricingResult.impactos_financeiros.impacto_pessoas
    )})
${
  descontoFidelidade
    ? `• Fidelidade Cliente Recorrente: -5% (${formatBRL(
        pricingResult.impactos_financeiros.impacto_fidelidade
      )})\n`
    : ''
}${
      descontoComercialPct > 0
        ? `• Desconto Comercial: -${descontoComercialPct}% (${formatBRL(
            pricingResult.impactos_financeiros.impacto_desconto_comercial
          )})\n`
        : ''
    }• Modificador Global Líquido: ${(
      pricingResult.modificadores.modificador_total * 100
    ).toFixed(1)}% (${formatBRL(pricingResult.impactos_financeiros.total_acrescimos)})

📦 CUSTOS DIRETOS / DESPESAS ADICIONAIS:
${
  pricingResult.total_custos_extras > 0
    ? custosExtras.map((c) => `• ${c.descricao}: ${formatBRL(c.valor_total)}`).join('\n')
    : '• Nenhum custo extra previsto'
}
Subtotal Despesas Adicionais: ${formatBRL(pricingResult.total_custos_extras)}

========================================
VALOR FINAL DA PROPOSTA: ${formatBRL(pricingResult.preco_final)}
${
  descontoComercialPct > 0 || descontoFidelidade
    ? `(Valor de Tabela sem Descontos: ${formatBRL(pricingResult.preco_sem_desconto)})`
    : ''
}
========================================
SciTec jr. - Consultoria & Engenharia em Computação
    `.trim();

    navigator.clipboard.writeText(text);
    setCopiedProposal(true);
    toast.success('Resumo comercial copiado para a área de transferência!');
    setTimeout(() => setCopiedProposal(false), 3000);
  };

  // Send directly to Sales Pipeline (Kanban)
  const handleSendToFunnel = async (saveOnly = false) => {
    try {
      setIsSendingToPipe(true);
      setNoRpMessage(null);

      const header: ProjectHeader = {
        cliente,
        nome_projeto: nomeProjeto,
        porte_cliente: porteCliente,
        nivel_experiencia: nivelExperiencia,
        nivel_complexidade: nivelComplexidade,
        urgencia,
        num_pessoas: Number(numPessoas) || 4,
        desconto_fidelidade: descontoFidelidade,
        desconto_comercial: (Number(descontoComercialPct) || 0) / 100,
      };

      const res = await fetch('/api/tools/pricing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projeto: header,
          servicos,
          custos_extras: custosExtras,
          ...(saveOnly ? { saveOnly: true } : { createCard: true }),
          assigneeId: selectedAssignee || currentProfile?.id || null,
        }),
      });

      if (!res.ok) {
        const failure = await res.json().catch(() => ({} as { error?: string; code?: string }));
        if (failure.code === 'NO_RP_STAGE') {
          setNoRpMessage(failure.error || 'O funil de vendas não tem uma Etapa RP configurada.');
          return;
        }
        throw new Error(failure.error || 'Falha ao registrar card no funil de vendas.');
      }

      const data = await res.json();
      await refreshSavedProposals();
      if (saveOnly) {
        setNoRpMessage(null);
        toast.success('Precificação salva, sem criar card.');
      } else if (data.card?.id) {
        toast.success(`Proposta salva e card criado na fase "${data.card.phase?.name || 'Proposta'}"!`, {
          action: { label: 'Ver Funil', onClick: () => { window.location.href = `/pipe?openCard=${data.card.id}`; } },
        });
      } else {
        toast.success('Proposta salva. Configure um funil de vendas para também criar o card.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Erro ao salvar no funil de vendas.');
    } finally {
      setIsSendingToPipe(false);
    }
  };

  const formatCurrency = (v: number) =>
    v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const loadSavedProposal = (proposal: SavedProposal) => {
    const { projeto, servicos: savedServices, custos_extras: savedCosts } = proposal.input;
    setCliente(projeto.cliente);
    setNomeProjeto(projeto.nome_projeto);
    setPorteCliente(projeto.porte_cliente);
    setUrgencia(projeto.urgencia);
    setNivelExperiencia(Number(projeto.nivel_experiencia) || 3);
    setNivelComplexidade(projeto.nivel_complexidade);
    setNumPessoas(projeto.num_pessoas);
    setDescontoFidelidade(projeto.desconto_fidelidade);
    setDescontoComercialPct(projeto.desconto_comercial * 100);
    setServicos(savedServices);
    setCustosExtras(savedCosts);
    toast.info('Proposta carregada no simulador. Ao salvar novamente, será criada uma nova versão.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      <SciTecNavbar />

      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        {/* Navigation Breadcrumb & Hero */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-primary-soft">
            <Link
              href="/setores/negocios?tab=TOOLS"
              className="hover:text-primary-soft transition-colors flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Ferramentas de Negócios
            </Link>
            <ChevronRight className="w-3 h-3 text-fg-subtle" />
            <span className="text-primary-soft font-semibold">
              Motor de Simulação e Precificação
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadSpecificationExample}
              className="px-3.5 py-1.5 text-xs font-semibold rounded-control bg-primary-subtle border border-primary/30 text-primary-soft hover:bg-primary-subtle hover:text-fg transition-all flex items-center gap-2 shadow-sm"
              title="Carrega o cenário oficial da documentação (70h Front/Back, Média, R$ 3.850)"
            >
              <Zap className="w-3.5 h-3.5 text-warning-soft" />
              Carregar Exemplo da Especificação
            </button>
            <button
              onClick={resetForm}
              className="px-3 py-1.5 text-xs font-semibold rounded-control bg-surface-raised border border-border text-fg-muted hover:text-fg hover:border-border-strong transition-all"
            >
              Limpar
            </button>
          </div>
        </div>

        <PageHeader
          icon={Calculator}
          title="Simulador de Preço & Escopo de Projetos"
          subtitle="Cálculo baseado em alocação de horas por especialidade, custos extras e fatores de mercado (porte, urgência, complexidade, experiência e fidelidade)."
        />
        {/* Main Content: Left Column Form, Right Column Realtime Results */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Inputs & Parameters (7 Cols) */}
          <div className="lg:col-span-7 space-y-6">
            {/* CARD 1: Dados Gerais e Modificadores */}
            <div className="rounded-card bg-surface-raised/90 border border-primary/30 p-5 md:p-6 shadow-card space-y-5">
              <div className="flex items-center justify-between border-b border-border/80 pb-3">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-primary-soft flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-primary-soft" /> 1. Parâmetros do Projeto & Cliente
                </h2>
                <span className="text-[11px] text-fg-muted font-medium">Matriz de Modificadores</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="page-1" className="block text-xs font-semibold text-fg mb-1.5">
                    Nome da Empresa / Cliente
                  </label>
                  <Input id="page-1"
                    type="text"
                    value={cliente}
                    onChange={(e) => setCliente(e.target.value)}
                    placeholder="Ex: Farmácia São Lucas ou BioTech"
                    className="w-full"
                  />
                </div>

                <div>
                  <label htmlFor="page-2" className="block text-xs font-semibold text-fg mb-1.5">
                    Nome do Projeto / Escopo
                  </label>
                  <Input id="page-2"
                    type="text"
                    value={nomeProjeto}
                    onChange={(e) => setNomeProjeto(e.target.value)}
                    placeholder="Ex: Plataforma E-commerce Custom"
                    className="w-full"
                  />
                </div>
              </div>

              {/* Modifiers Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                {/* Porte do Cliente */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="pr-1" className="text-xs font-semibold text-fg">Porte do Cliente</label>
                    <span className="text-[11px] font-semibold text-primary-soft">
                      +{(pricingResult.modificadores.porte * 100).toFixed(0)}%
                    </span>
                  </div>
                  <Select id="pr-1"
                    value={porteCliente}
                    onChange={(e) => setPorteCliente(e.target.value)}
                    className="w-full"
                  >
                    {CLIENT_SIZE_MODIFIERS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} (+{(p.modifier * 100).toFixed(0)}%)
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Urgência */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="pr-2" className="text-xs font-semibold text-fg flex items-center gap-1">
                      <Flame className="w-3.5 h-3.5 text-warning-soft" /> Urgência do Projeto
                    </label>
                    <span className="text-[11px] font-semibold text-warning-soft">
                      +{(pricingResult.modificadores.urgencia * 100).toFixed(0)}%
                    </span>
                  </div>
                  <Select id="pr-2"
                    value={urgencia}
                    onChange={(e) => setUrgencia(e.target.value)}
                    className="w-full"
                  >
                    {URGENCY_MODIFIERS.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.label} (+{(u.modifier * 100).toFixed(0)}%)
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Experiência da Equipe no Escopo */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="pr-3" className="text-xs font-semibold text-fg flex items-center gap-1">
                      <Award className="w-3.5 h-3.5 text-primary-soft" /> Experiência no Escopo
                    </label>
                    <span
                      className={`text-[11px] font-semibold ${
                        pricingResult.modificadores.experiencia < 0
                          ? 'text-success-soft'
                          : pricingResult.modificadores.experiencia > 0
                          ? 'text-primary-soft'
                          : 'text-fg-muted'
                      }`}
                    >
                      {pricingResult.modificadores.experiencia >= 0 ? '+' : ''}
                      {(pricingResult.modificadores.experiencia * 100).toFixed(0)}%
                    </span>
                  </div>
                  <Select id="pr-3"
                    value={nivelExperiencia}
                    onChange={(e) => setNivelExperiencia(Number(e.target.value))}
                    className="w-full"
                  >
                    {EXPERIENCE_MODIFIERS.map((e) => (
                      <option key={e.level} value={e.level}>
                        {e.label} ({e.modifier >= 0 ? '+' : ''}
                        {(e.modifier * 100).toFixed(0)}%)
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Complexidade Técnica */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="pr-4" className="text-xs font-semibold text-fg flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5 text-primary-soft" /> Complexidade Técnica
                    </label>
                    <span
                      className={`text-[11px] font-semibold ${
                        pricingResult.modificadores.complexidade < 0
                          ? 'text-success-soft'
                          : pricingResult.modificadores.complexidade > 0
                          ? 'text-primary-soft'
                          : 'text-fg-muted'
                      }`}
                    >
                      {pricingResult.modificadores.complexidade >= 0 ? '+' : ''}
                      {(pricingResult.modificadores.complexidade * 100).toFixed(0)}%
                    </span>
                  </div>
                  <Select id="pr-4"
                    value={nivelComplexidade}
                    onChange={(e) => setNivelComplexidade(Number(e.target.value))}
                    className="w-full"
                  >
                    {COMPLEXITY_MODIFIERS.map((c) => (
                      <option key={c.level} value={c.level}>
                        {c.label} ({c.modifier >= 0 ? '+' : ''}
                        {(c.modifier * 100).toFixed(0)}%)
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Team size, Loyalty & Commercial Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-border/60">
                {/* Team Size */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="pr-5" className="text-xs font-semibold text-fg flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-info-soft" /> Equipe (Pessoas)
                    </label>
                    <span className="text-[11px] font-semibold text-info-soft">
                      {pricingResult.modificadores.pessoas >= 0 ? '+' : ''}
                      {(pricingResult.modificadores.pessoas * 100).toFixed(0)}%
                    </span>
                  </div>
                  <Input id="pr-5"
                    type="number"
                    min={1}
                    max={20}
                    value={numPessoas}
                    onChange={(e) => setNumPessoas(Math.max(1, Number(e.target.value)))}
                    className="w-full"
                  />
                  <span className="text-[11px] text-fg-muted block mt-1">
                    Base: 4 pessoas (±5% por pessoa)
                  </span>
                </div>

                {/* Loyalty Discount Toggle */}
                <div className="flex flex-col justify-between">
                  <span className="text-xs font-semibold text-fg">Cliente Recorrente</span>
                  <label className="cursor-pointer flex items-center gap-2.5 p-2 rounded-control bg-surface-sunken/80 border border-border hover:border-primary/30 transition-all">
                    <input
                      type="checkbox"
                      checked={descontoFidelidade}
                      onChange={(e) => setDescontoFidelidade(e.target.checked)}
                      className="w-4 h-4 rounded text-primary-soft bg-surface-raised border-border-strong focus:ring-focus"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-fg">Fidelidade</span>
                      <span className="block text-[11px] text-success-soft font-semibold">-5% no projeto</span>
                    </div>
                  </label>
                  <span className="text-[11px] text-fg-muted block mt-1">
                    Bonificação institucional
                  </span>
                </div>

                {/* Commercial Discount */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="pr-7" className="text-xs font-semibold text-fg flex items-center gap-1">
                      <Percent className="w-3.5 h-3.5 text-success-soft" /> Desconto Comercial
                    </label>
                    <span className="text-[11px] font-semibold text-success-soft">
                      -{descontoComercialPct}%
                    </span>
                  </div>
                  <div className="relative">
                    <Input id="pr-7"
                      type="number"
                      min={0}
                      max={50}
                      step={1}
                      value={descontoComercialPct}
                      onChange={(e) =>
                        setDescontoComercialPct(Math.min(50, Math.max(0, Number(e.target.value))))
                      }
                      className="w-full pl-3 pr-8"
                    />
                    <span className="absolute right-3 top-2.5 text-xs text-fg-muted">%</span>
                  </div>
                  <span className="text-[11px] text-fg-muted block mt-1">
                    Negociação diretoria comercial
                  </span>
                </div>
              </div>
            </div>

            {/* CARD 2: Alocação de Horas de Serviços Técnicos */}
            <div className="rounded-card bg-surface-raised/90 border border-primary/30 p-5 md:p-6 shadow-card space-y-4">
              <div className="flex items-center justify-between border-b border-border/80 pb-3">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-primary-soft flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary-soft" /> 2. Alocação de Horas Técnicas
                  </h2>
                  <p className="text-[11px] text-fg-muted mt-0.5">
                    Tabela oficial de Valor/Hora por especialidade técnica da SciTec jr.
                  </p>
                </div>

                <button
                  onClick={addServiceRow}
                  className="px-3 py-1.5 text-xs font-semibold rounded-control bg-primary hover:bg-primary-hover text-primary-foreground transition-all flex items-center gap-1.5 shadow-card"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar Cargo
                </button>
              </div>

              {/* Services Rows */}
              <div className="space-y-3">
                {servicos.map((serv, index) => {
                  const roleObj = ROLES_RATES.find((r) => r.cargo === serv.cargo);
                  const rate = roleObj ? roleObj.valorHora : 35.0;
                  const rowSubtotal = serv.horas * rate;

                  return (
                    <div
                      key={index}
                      className="p-3.5 rounded-control bg-surface-sunken/70 border border-border hover:border-border-strong transition-all flex flex-col md:flex-row items-start md:items-center gap-3"
                    >
                      {/* Cargo Dropdown */}
                      <div className="flex-1 w-full">
                        <label htmlFor="page-3" className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block mb-1">
                          Função Técnica
                        </label>
                        <Select id="page-3"
                          value={serv.cargo}
                          onChange={(e) => updateServiceRow(index, 'cargo', e.target.value)}
                          className="w-full"
                        >
                          {ROLES_RATES.map((role) => (
                            <option key={role.cargo} value={role.cargo}>
                              {role.cargo} — R$ {role.valorHora.toFixed(2)}/h
                            </option>
                          ))}
                        </Select>
                      </div>

                      {/* Horas Input */}
                      <div className="w-full md:w-28">
                        <label htmlFor={`pr-8-${index}`} className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block mb-1">
                          Horas
                        </label>
                        <div className="relative">
                          <Input id={`pr-8-${index}`}
                            type="number"
                            min={1}
                            max={1000}
                            value={serv.horas}
                            onChange={(e) => updateServiceRow(index, 'horas', e.target.value)}
                            className="w-full"
                          />
                          <span className="absolute right-2.5 top-1.5 text-xs text-fg-muted">h</span>
                        </div>
                      </div>

                      {/* Descrição Opcional */}
                      <div className="flex-1 w-full">
                        <label htmlFor="page-4" className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block mb-1">
                          Atividades / Escopo Detalhado
                        </label>
                        <Input id="page-4"
                          type="text"
                          value={serv.descricao || ''}
                          onChange={(e) => updateServiceRow(index, 'descricao', e.target.value)}
                          placeholder="Ex: Telas, endpoints ou arquitetura..."
                          className="w-full"
                        />
                      </div>

                      {/* Subtotal & Delete */}
                      <div className="w-full md:w-32 flex items-center justify-between md:justify-end gap-3 pt-2 md:pt-4">
                        <div className="text-right">
                          <span className="text-[11px] text-fg-muted block">Subtotal</span>
                          <span className="text-xs font-semibold text-primary-soft">
                            {formatCurrency(rowSubtotal)}
                          </span>
                        </div>

                        <IconButton variant="danger-ghost" icon={Trash2} onClick={() => removeServiceRow(index)} aria-label="Remover linha" />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Subtotal of Hours */}
              <div className="p-3 rounded-control bg-primary-subtle border border-primary/30 flex items-center justify-between text-xs">
                <span className="font-semibold text-primary-soft">
                  Total de Horas: <strong className="text-fg">{pricingResult.horas_totais}h</strong>
                </span>
                <span className="font-semibold text-primary-soft">
                  Subtotal Mão de Obra Base:{' '}
                  <strong className="text-fg text-sm">
                    {formatCurrency(pricingResult.preco_parcial_horas)}
                  </strong>
                </span>
              </div>
            </div>

            {/* CARD 3: Custos Diretos & Despesas Adicionais (Extras) */}
            <div className="rounded-card bg-surface-raised/90 border border-primary/30 p-5 md:p-6 shadow-card space-y-4">
              <div className="flex items-center justify-between border-b border-border/80 pb-3">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-primary-soft flex items-center gap-2">
                    <DollarSign className="w-4 h-4 text-primary-soft" /> 3. Custos Diretos & Despesas Extras
                  </h2>
                  <p className="text-[11px] text-fg-muted mt-0.5">
                    Infraestrutura, servidores, licenças de software e despesas de terceiros repassadas ao cliente.
                  </p>
                </div>

                <Button variant="secondary" size="sm" onClick={addExtraCostRow}>
                  <Plus className="w-3.5 h-3.5" /> Adicionar Despesa
                </Button>
              </div>

              {custosExtras.length === 0 ? (
                <EmptyState title="Nenhuma despesa extra cadastrada neste projeto." className="p-4" />
              ) : (
                <div className="space-y-3">
                  {custosExtras.map((cost, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-control bg-surface-sunken/70 border border-border flex flex-col md:flex-row items-start md:items-center gap-3"
                    >
                      <div className="flex-1 w-full">
                        <label htmlFor={`pr-9-${idx}`} className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block mb-1">
                          Descrição da Despesa
                        </label>
                        <Input id={`pr-9-${idx}`}
                          type="text"
                          value={cost.descricao}
                          onChange={(e) => updateExtraCostRow(idx, 'descricao', e.target.value)}
                          placeholder="Ex: Servidor AWS, Domínio, Licença de tema..."
                          className="w-full"
                        />
                      </div>

                      <div className="w-full md:w-36">
                        <label htmlFor="page-5" className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider block mb-1">
                          Valor (R$)
                        </label>
                        <Input id="page-5"
                          type="number"
                          min={0}
                          step={10}
                          value={cost.valor_total}
                          onChange={(e) => updateExtraCostRow(idx, 'valor_total', e.target.value)}
                          className="w-full"
                        />
                      </div>

                      <div className="pt-2 md:pt-4">
                        <IconButton variant="danger-ghost" icon={Trash2} onClick={() => removeExtraCostRow(idx)} aria-label="Remover despesa" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="p-3 rounded-control bg-surface-sunken/80 border border-border flex items-center justify-between text-xs">
                <span className="text-fg-muted font-medium">Subtotal Custos Extras:</span>
                <span className="font-semibold text-fg">
                  {formatCurrency(pricingResult.total_custos_extras)}
                </span>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Live Simulation & Results Dashboard (5 Cols, Sticky) */}
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-6">
            {/* BIG HIGHLIGHT CARD: PREÇO FINAL */}
            <div className="rounded-3xl bg-surface-raised border-2 border-primary/40 p-6 md:p-7 shadow-overlay relative overflow-hidden">
              <div className="absolute top-0 right-0 w-48 h-48 bg-primary-subtle rounded-full blur-2xl pointer-events-none" />

              <div className="space-y-4 relative z-10">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider px-3 py-1 rounded-full bg-primary-subtle text-primary-soft border border-primary/40">
                    Preço Final Sugerido
                  </span>
                  <span className="text-xs text-fg-muted flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-success-soft" /> Simulação Ativa
                  </span>
                </div>

                <div>
                  <h3 className="text-4xl md:text-5xl font-semibold text-transparent bg-clip-text bg-surface-raised">
                    {formatCurrency(pricingResult.preco_final)}
                  </h3>

                  {(descontoComercialPct > 0 || descontoFidelidade) && (
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-xs text-fg-muted line-through">
                        {formatCurrency(pricingResult.preco_sem_desconto)}
                      </span>
                      <span className="text-[11px] font-semibold text-success-soft bg-success-subtle border border-success/30 px-2 py-0.5 rounded-full">
                        Economia:{' '}
                        {formatCurrency(
                          pricingResult.preco_sem_desconto - pricingResult.preco_final
                        )}
                      </span>
                    </div>
                  )}
                </div>

                {/* Quick Metrics Bar */}
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-primary/30 text-xs">
                  <div className="p-3 rounded-control bg-surface-sunken/60 border border-primary/30">
                    <span className="text-fg-muted block text-[11px]">Horas Totais</span>
                    <span className="text-sm font-semibold text-fg">
                      {pricingResult.horas_totais} horas
                    </span>
                  </div>
                  <div className="p-3 rounded-control bg-surface-sunken/60 border border-primary/30">
                    <span className="text-fg-muted block text-[11px]">Modificador Global</span>
                    <span
                      className={`text-sm font-semibold ${
                        pricingResult.modificadores.modificador_total >= 0
                          ? 'text-primary-soft'
                          : 'text-success-soft'
                      }`}
                    >
                      {pricingResult.modificadores.modificador_total >= 0 ? '+' : ''}
                      {(pricingResult.modificadores.modificador_total * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>

                {/* Breakdown Details */}
                <div className="space-y-2 pt-2 text-xs">
                  <div className="flex justify-between text-fg">
                    <span>Mão de Obra Base (Horas):</span>
                    <span className="font-semibold text-fg">
                      {formatCurrency(pricingResult.preco_parcial_horas)}
                    </span>
                  </div>
                  <div className="flex justify-between text-fg">
                    <span>Impacto dos Modificadores:</span>
                    <span
                      className={`font-semibold ${
                        pricingResult.impactos_financeiros.total_acrescimos >= 0
                          ? 'text-primary-soft'
                          : 'text-success-soft'
                      }`}
                    >
                      {pricingResult.impactos_financeiros.total_acrescimos >= 0 ? '+' : ''}
                      {formatCurrency(pricingResult.impactos_financeiros.total_acrescimos)}
                    </span>
                  </div>
                  <div className="flex justify-between text-fg">
                    <span>Custos Extras / Infraestrutura:</span>
                    <span className="font-semibold text-fg">
                      +{formatCurrency(pricingResult.total_custos_extras)}
                    </span>
                  </div>
                </div>

                {/* Formula Breakdown Details Drawer/List */}
                <div className="pt-3 border-t border-primary/30 space-y-2 text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-primary-soft block">
                    Composição do Modificador ({(pricingResult.modificadores.modificador_total * 100).toFixed(1)}%)
                  </span>

                  <div className="grid grid-cols-2 gap-1.5 text-fg-muted">
                    <div>• Porte ({porteCliente}):</div>
                    <div className="text-right text-fg font-medium">
                      +{(pricingResult.modificadores.porte * 100).toFixed(0)}% (
                      {formatCurrency(pricingResult.impactos_financeiros.impacto_porte)})
                    </div>

                    <div>• Urgência ({urgencia}):</div>
                    <div className="text-right text-fg font-medium">
                      +{(pricingResult.modificadores.urgencia * 100).toFixed(0)}% (
                      {formatCurrency(pricingResult.impactos_financeiros.impacto_urgencia)})
                    </div>

                    <div>• Experiência no Escopo:</div>
                    <div className="text-right text-fg font-medium">
                      {pricingResult.modificadores.experiencia >= 0 ? '+' : ''}
                      {(pricingResult.modificadores.experiencia * 100).toFixed(0)}% (
                      {formatCurrency(pricingResult.impactos_financeiros.impacto_experiencia)})
                    </div>

                    <div>• Complexidade Técnica:</div>
                    <div className="text-right text-fg font-medium">
                      {pricingResult.modificadores.complexidade >= 0 ? '+' : ''}
                      {(pricingResult.modificadores.complexidade * 100).toFixed(0)}% (
                      {formatCurrency(pricingResult.impactos_financeiros.impacto_complexidade)})
                    </div>

                    <div>• Equipe ({numPessoas} pessoas):</div>
                    <div className="text-right text-fg font-medium">
                      {pricingResult.modificadores.pessoas >= 0 ? '+' : ''}
                      {(pricingResult.modificadores.pessoas * 100).toFixed(0)}% (
                      {formatCurrency(pricingResult.impactos_financeiros.impacto_pessoas)})
                    </div>

                    {descontoFidelidade && (
                      <>
                        <div className="text-success-soft">• Desconto Fidelidade:</div>
                        <div className="text-right text-success-soft font-semibold">
                          -5% ({formatCurrency(pricingResult.impactos_financeiros.impacto_fidelidade)})
                        </div>
                      </>
                    )}

                    {descontoComercialPct > 0 && (
                      <>
                        <div className="text-success-soft">• Desconto Comercial:</div>
                        <div className="text-right text-success-soft font-semibold">
                          -{descontoComercialPct}% (
                          {formatCurrency(
                            pricingResult.impactos_financeiros.impacto_desconto_comercial
                          )}
                          )
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* ACTION BUTTONS */}
                <div className="pt-4 space-y-3">
                  <button
                    onClick={handleCopyProposal}
                    className="w-full py-2.5 px-4 rounded-control bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-xs flex items-center justify-center gap-2 shadow-card transition-all transform active:scale-95"
                  >
                    {copiedProposal ? (
                      <>
                        <Check className="w-4 h-4 text-success-soft" /> Resumo Copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" /> Copiar Resumo Comercial
                      </>
                    )}
                  </button>

                  <div className="p-3.5 rounded-control bg-surface-sunken/80 border border-border space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-fg flex items-center gap-1.5">
                        <Send className="w-3.5 h-3.5 text-primary-soft" /> Enviar para Funil de Vendas
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Select
                        value={selectedAssignee}
                        onChange={(e) => setSelectedAssignee(e.target.value)}
                        className="flex-1"
                      >
                        <option value="">Responsável Comercial (Opcional)</option>
                        {profiles.map((user) => (
                          <option key={user.id} value={user.id}>
                            {user.name} ({user.title})
                          </option>
                        ))}
                      </Select>

                      <button
                        onClick={() => void handleSendToFunnel()}
                        disabled={isSendingToPipe}
                        className="px-4 py-2 rounded-lg bg-success hover:bg-success/90 text-primary-foreground font-semibold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50"
                      >
                        {isSendingToPipe ? 'Enviando...' : 'Criar Card'}
                      </button>
                    </div>
                    {noRpMessage && (
                      <div role="alert" className="rounded-control border border-warning/40 bg-warning/10 p-3 text-xs text-fg space-y-2">
                        <p>{noRpMessage}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button variant="secondary" size="sm" disabled={isSendingToPipe} onClick={() => void handleSendToFunnel(true)}>
                            Salvar só a precificação
                          </Button>
                          {canConfigureFunnel && (
                            <Link href="/pipe" className="text-xs font-semibold text-primary-soft underline">
                              Configurar o funil de vendas
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <section className="rounded-card border border-border bg-surface-raised p-5 space-y-4" aria-labelledby="saved-proposals-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="saved-proposals-title" className="text-base font-semibold text-fg flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-primary-soft" aria-hidden="true" /> Propostas salvas
              </h2>
              <p className="mt-1 text-xs text-fg-muted">As 30 propostas mais recentes. Carregue uma para revisar os parâmetros e salvar uma nova versão.</p>
            </div>
            <Button variant="secondary" size="sm" icon={TrendingUp} onClick={() => void refreshSavedProposals()} loading={loadingSavedProposals}>
              Atualizar
            </Button>
          </div>

          {loadingSavedProposals ? (
            <p className="py-4 text-sm text-fg-muted" role="status">Carregando propostas…</p>
          ) : savedProposals.length === 0 ? (
            <EmptyState title="Nenhuma proposta salva ainda" description="Use “Criar Card” para salvar uma proposta e seus parâmetros no banco." />
          ) : (
            <div className="divide-y divide-border">
              {savedProposals.map((proposal) => (
                <div key={proposal.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-fg truncate">{proposal.projectName}</p>
                    <p className="text-xs text-fg-muted truncate">{proposal.clientName} · {proposal.createdBy.name} · {new Date(proposal.createdAt).toLocaleString('pt-BR')}</p>
                    <p className="mt-1 text-sm font-semibold text-success-soft">{formatCurrency(proposal.finalPrice)}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {proposal.cardId && (
                      <Link href={`/pipe?openCard=${proposal.cardId}`} className="text-xs font-semibold text-primary-soft hover:underline">
                        Abrir card
                      </Link>
                    )}
                    <Button variant="secondary" size="sm" icon={Calculator} onClick={() => loadSavedProposal(proposal)}>
                      Carregar para edição
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
