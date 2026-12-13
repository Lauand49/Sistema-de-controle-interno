'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderKanban, RefreshCw } from 'lucide-react';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui/Display';
import { Select } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ProjectSummaryCard } from '@/components/execucao/ProjectSummaryCard';
import { ExecutionDashboardSection } from '@/components/execucao/ExecutionDashboardSection';
import { STATUS_GERAL_META, STATUS_GERAL_ORDER } from '@/components/execucao/StatusBadge';
import type { ProjectSummaryDTO, StatusGeral } from '@/lib/execucao/types';

type LoadError = { temporary: boolean; message: string };

export default function ProjetosPage() {
  const [projects, setProjects] = useState<ProjectSummaryDTO[] | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const [filter, setFilter] = useState<'ACTIVE' | 'ALL' | StatusGeral>('ACTIVE');

  const load = useCallback(async () => {
    setError(null);
    setProjects(null);
    try {
      const res = await fetch('/api/projects');
      if (res.status === 503) {
        setError({ temporary: true, message: 'O sistema está temporariamente indisponível. Tente novamente em instantes.' });
        return;
      }
      if (!res.ok) {
        setError({ temporary: false, message: 'Não foi possível carregar os projetos.' });
        return;
      }
      const data = await res.json();
      setProjects(Array.isArray(data?.projects) ? data.projects : []);
    } catch {
      setError({ temporary: false, message: 'Não foi possível carregar os projetos. Verifique a conexão.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(
    () => (projects ?? []).filter((p) =>
      filter === 'ALL' ||
      (filter === 'ACTIVE' && ['aguardando_alocacao', 'em_andamento', 'atrasado'].includes(p.status)) ||
      p.status === filter,
    ),
    [projects, filter],
  );

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      <SciTecNavbar />
      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        <PageHeader
          icon={FolderKanban}
          title="Projetos"
          subtitle="Resumo dos projetos da EJ."
          actions={
            <>
              <label htmlFor="projetos-status" className="text-xs font-semibold text-fg-muted">
                Status
              </label>
              <Select
                id="projetos-status"
                className="w-auto"
                value={filter}
                onChange={(e) => setFilter(e.target.value as 'ACTIVE' | 'ALL' | StatusGeral)}
              >
                <option value="ACTIVE">Ativos</option>
                <option value="ALL">Todos</option>
                {STATUS_GERAL_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_GERAL_META[s].label}
                  </option>
                ))}
              </Select>
            </>
          }
        />

        <ExecutionDashboardSection />

        {error ? (
          <ErrorState
            tone={error.temporary ? 'warning' : 'danger'}
            title={error.temporary ? 'Indisponível no momento' : 'Erro ao carregar'}
            description={error.message}
            action={
              <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
                Tentar novamente
              </Button>
            }
          />
        ) : projects === null ? (
          <LoadingState label="Carregando projetos…" />
        ) : projects.length === 0 ? (
          <EmptyState icon={FolderKanban} title="Nenhum projeto ainda" description="Os projetos aparecem aqui quando um negócio é fechado e entra em execução." />
        ) : visible.length === 0 ? (
          <EmptyState icon={FolderKanban} title="Nenhum projeto com este status" description="Escolha outro status ou veja todos." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Projetos">
            {visible.map((p) => (
              <ProjectSummaryCard key={p.id} project={p} />
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
