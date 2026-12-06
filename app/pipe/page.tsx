'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Pipe, User } from '@/types';
import { KanbanBoard } from '@/components/kanban/KanbanBoard';
import { CreateCardModal } from '@/components/modals/CreateCardModal';
import { ButtonLink } from '@/components/ui/Button';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { useProfile } from '@/contexts/ProfileContext';
import {
  TrendingUp,
  DollarSign,
  Briefcase,
  Users,
  Cpu,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { canEditUnit, unitName } from '@/lib/permissions';
import { LoadingState, ErrorState } from '@/components/ui/Display';
import { StageTypeClassifier } from '@/components/commercial/StageTypeClassifier';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';

function DashboardContent() {
  const searchParams = useSearchParams();
  const openCardId = searchParams.get('openCard');
  const { currentProfile } = useProfile();

  const [pipe, setPipe] = useState<Pipe | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  // ?openCard apontou para um card que não existe ou que esta pessoa não pode ver.
  const [cardNotFound, setCardNotFound] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const pipeDepartment = pipe?.department || 'NEGOCIOS';
  const canEditSector = canEditUnit(currentProfile, pipeDepartment);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [pipesRes, usersRes] = await Promise.all([
        fetch('/api/pipes'),
        fetch('/api/users'),
      ]);

      if (!pipesRes.ok || !usersRes.ok) {
        throw new Error('Erro ao carregar dados do servidor.');
      }

      const pipesData = await pipesRes.json();
      const usersData = await usersRes.json();

      if (pipesData && pipesData.length > 0) {
        // Com ?openCard=<id>, mostra o funil que contém o card (não necessariamente o primeiro).
        const withCard = openCardId
          ? pipesData.find((p: Pipe) => p.phases.some((ph) => ph.cards.some((c) => c.id === openCardId)))
          : null;
        setPipe(withCard ?? pipesData[0]);
        setCardNotFound(Boolean(openCardId) && !withCard);
      } else {
        setCardNotFound(Boolean(openCardId));
      }
      setUsers(usersData);
    } catch (err: any) {
      toast.error(err.message || 'Erro ao carregar os dados.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Filter cards by search query
  const filteredPipe = pipe
    ? {
        ...pipe,
        phases: pipe.phases.map((phase) => ({
          ...phase,
          cards: phase.cards.filter((card) => {
            if (!searchQuery.trim()) return true;
            const q = searchQuery.toLowerCase();
            const titleMatch = card.title.toLowerCase().includes(q);
            const companyValue = card.values?.find(
              (v) => v.field?.name === 'company_name'
            )?.value;
            const companyMatch = companyValue
              ? companyValue.toLowerCase().includes(q)
              : false;
            return titleMatch || companyMatch;
          }),
        })),
      }
    : null;

  // Calculate Pipeline Metrics
  const totalCardsCount = pipe
    ? pipe.phases.reduce((acc, p) => acc + p.cards.length, 0)
    : 0;

  let totalPipelineValue = 0;
  let totalWonValue = 0;

  if (pipe) {
    pipe.phases.forEach((phase) => {
      phase.cards.forEach((card) => {
        card.values.forEach((v) => {
          if (v.field?.type === 'CURRENCY' && v.value) {
            const num = parseFloat(v.value) || 0;
            totalPipelineValue += num;
            if (phase.name.toLowerCase().includes('ganho') || phase.name.toLowerCase().includes('fechado')) {
              totalWonValue += num;
            }
          }
        });
      });
    });
  }

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      {/* SciTec Navbar */}
      <SciTecNavbar
        onRefresh={fetchData}
        loading={loading}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onNewCardClick={canEditSector ? () => setIsCreateModalOpen(true) : undefined}
        pipeName={pipe?.name}
      />

      {/* Metrics Subbar */}
      {pipe && (
        <div className="px-6 py-2.5 bg-surface-sunken border-b border-border flex items-center gap-8 text-xs text-fg-muted overflow-x-auto">
          <div className="flex items-center gap-2 font-medium">
            <div className="p-1 rounded bg-surface-hover text-fg-muted">
              <Briefcase className="w-3.5 h-3.5" />
            </div>
            <span>
              Projetos no Funil: <strong className="text-fg font-semibold">{totalCardsCount}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2 font-medium">
            <div className="p-1 rounded bg-warning-subtle text-warning-soft">
              <DollarSign className="w-3.5 h-3.5" />
            </div>
            <span>
              Pipeline Total:{' '}
              <strong className="text-fg font-semibold">
                R$ {totalPipelineValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2 font-medium">
            <div className="p-1 rounded bg-success-subtle text-success-soft">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
            <span>
              Fechado / Ganho:{' '}
              <strong className="text-success-soft font-semibold">
                R$ {totalWonValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2 font-medium ml-auto">
            <div className="p-1 rounded bg-surface-hover text-fg-muted">
              <Users className="w-3.5 h-3.5" />
            </div>
            <span>
              Membros SciTec: <strong className="text-fg font-semibold">{users.length} consultores</strong>
            </span>
          </div>
        </div>
      )}

      {/* Read-Only Mode Banner if not permitted to edit this pipe */}
      {!canEditSector && (
        <div className="mx-6 mt-4 rounded-card bg-warning-subtle border border-warning/30 p-3.5 flex items-center justify-between gap-3 text-warning-soft text-xs shadow-card">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-warning-soft shrink-0" />
            <span>
              <strong>Modo Somente Leitura:</strong> Você está visualizando o funil de {pipeDepartment} como membro de {unitName(currentProfile?.departmentCode)}. Edições e movimentações de cards estão desabilitadas.
            </span>
          </div>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-warning-subtle border border-warning/40 text-warning-soft uppercase shrink-0">
            Consulta
          </span>
        </div>
      )}

      {/* Main Kanban Board */}
      <main className="flex-1">
        {cardNotFound && !loading && (
          <div className="px-4 md:px-6 pt-4">
            <ErrorState
              tone="warning"
              title="Card não encontrado"
              description="O card do link não existe mais ou você não tem acesso a ele. Exibindo o funil disponível."
              action={
                <ButtonLink href="/pipe" variant="secondary" size="sm">
                  Fechar aviso
                </ButtonLink>
              }
              className="p-4"
            />
          </div>
        )}
        {loading && !pipe ? (
          <LoadingState label="Carregando processos SciTec jr.…" className="h-96" />
        ) : filteredPipe ? (
          <>
          {pipe?.department === COMMERCIAL_CONFIG.salesUnitCode && <StageTypeClassifier phases={pipe.phases} canEdit={canEditSector} onSaved={fetchData} />}
          <KanbanBoard
            pipe={filteredPipe}
            users={users}
            onRefresh={fetchData}
            highlightCardId={openCardId}
            readOnly={!canEditSector}
          />
          </>
        ) : (
          <div className="flex flex-col items-center justify-center h-96 space-y-3">
            <p className="text-sm font-medium text-primary-soft">Nenhum pipe encontrado.</p>
          </div>
        )}
      </main>

      {/* Create Card Modal */}
      {isCreateModalOpen && pipe && (
        <CreateCardModal
          phaseId={pipe.phases[0]?.id || ''}
          phases={pipe.phases}
          users={users}
          onClose={() => setIsCreateModalOpen(false)}
          onCardCreated={() => {
            fetchData();
            setIsCreateModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-surface">
          <LoadingState label="Carregando SciTec jr.…" className="min-h-screen" />
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
