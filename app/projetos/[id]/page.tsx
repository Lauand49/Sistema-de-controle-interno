'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, FileText, FolderKanban, Lock, RefreshCw } from 'lucide-react';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui/Display';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/execucao/StatusBadge';
import { StageTimeline } from '@/components/execucao/StageTimeline';
import { formatDayKey, formatDueDate } from '@/lib/dashboards/format';
import type { ProjectDetailDTO, ProjectEventDTO, ProjectSummaryDTO } from '@/lib/execucao/types';

type LoadError = { kind: 'temporary' | 'notFound' | 'generic'; message: string };

const CAPACITY_LABEL: Record<NonNullable<ProjectEventDTO['capacity']>, string> = {
  OFFICIAL: 'Gerente oficial',
  COVERAGE: 'Cobertura hierárquica',
  DELEGATION: 'Delegação',
  COMMERCIAL_EDITOR: 'Edição comercial do Card',
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-3">
    <h2 className="text-base font-semibold text-fg">{title}</h2>
    {children}
  </section>
);

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatDueDate(iso);
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
}

export default function ProjetoDetalhePage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [summary, setSummary] = useState<ProjectSummaryDTO | null>(null);
  const [detail, setDetail] = useState<ProjectDetailDTO | null>(null);
  const [error, setError] = useState<LoadError | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    setSummary(null);
    setDetail(null);
    const base = `/api/projects/${encodeURIComponent(id)}`;
    try {
      const res = await fetch(base);
      if (res.status === 503) {
        setError({ kind: 'temporary', message: 'O sistema está temporariamente indisponível. Tente novamente em instantes.' });
        return;
      }
      if (res.status === 404) {
        setError({ kind: 'notFound', message: 'Este projeto não existe ou foi removido.' });
        return;
      }
      if (res.status === 403) {
        // Sem acesso ao detalhe operacional: mostra só o resumo.
        const sres = await fetch(`${base}/summary`);
        if (sres.status === 503) {
          setError({ kind: 'temporary', message: 'O sistema está temporariamente indisponível. Tente novamente em instantes.' });
          return;
        }
        if (sres.status === 404) {
          setError({ kind: 'notFound', message: 'Este projeto não existe ou foi removido.' });
          return;
        }
        if (!sres.ok) {
          setError({ kind: 'generic', message: 'Não foi possível carregar o projeto.' });
          return;
        }
        const sdata = await sres.json();
        setSummary(sdata?.summary ?? null);
        setDetail(null);
        return;
      }
      if (!res.ok) {
        setError({ kind: 'generic', message: 'Não foi possível carregar o projeto.' });
        return;
      }
      const data = await res.json();
      setSummary(data?.summary ?? null);
      setDetail(data?.detail ?? null);
    } catch {
      setError({ kind: 'generic', message: 'Não foi possível carregar o projeto. Verifique a conexão.' });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const stageLabel = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of detail?.stages ?? []) map.set(s.id, `Etapa ${s.order} · ${s.unit.name}`);
    return map;
  }, [detail]);

  const body = (() => {
    if (error) {
      const temporary = error.kind === 'temporary';
      return (
        <ErrorState
          tone={temporary ? 'warning' : 'danger'}
          title={temporary ? 'Indisponível no momento' : error.kind === 'notFound' ? 'Projeto não encontrado' : 'Erro ao carregar'}
          description={error.message}
          action={
            error.kind === 'notFound' ? undefined : (
              <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
                Tentar novamente
              </Button>
            )
          }
        />
      );
    }
    if (!summary) return <LoadingState label="Carregando projeto…" />;

    const concluded = summary.status === 'concluido';
    const closed = concluded || summary.status === 'cancelado';
    return (
      <>
        <PageHeader
          icon={FolderKanban}
          title={summary.name}
          subtitle={summary.shortDescription || undefined}
          actions={<StatusBadge status={summary.status} />}
        />

        <section aria-label="Resumo do projeto" className="rounded-card border border-border bg-surface-raised p-4 space-y-3">
          <dl className="text-sm">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
              {concluded ? 'Valor concluído' : 'Valor previsto'}
            </dt>
            <dd className="text-fg mt-0.5">{summary.predictedValue ?? 'Valor não informado'}</dd>
            <dd className="text-[11px] text-fg-muted mt-0.5">
              {concluded
                ? 'Valor congelado na conclusão do projeto. Não indica faturamento nem pagamento.'
                : 'Valor negociado vigente. Não indica faturamento nem pagamento.'}
            </dd>
          </dl>
          {summary.proposalPdf && (
            <a
              href={summary.proposalPdf.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-primary-soft hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded-control"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              Abrir proposta em PDF
            </a>
          )}
        </section>

        {!detail ? (
          <div role="status" className="flex items-start gap-2 rounded-card border border-border bg-surface-raised p-4 text-sm text-fg-muted">
            <Lock className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            Você vê apenas o resumo deste projeto. Os detalhes operacionais são restritos a quem participa dele.
          </div>
        ) : (
          <DetailSections detail={detail} closed={closed} stageLabel={stageLabel} />
        )}
      </>
    );
  })();

  return (
    <div className="min-h-screen flex flex-col bg-surface text-fg">
      <SciTecNavbar />
      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        <Link
          href="/projetos"
          className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded-control"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Projetos
        </Link>
        {body}
      </main>
    </div>
  );
}

const DetailSections: React.FC<{ detail: ProjectDetailDTO; closed: boolean; stageLabel: Map<string, string> }> = ({
  detail,
  closed,
  stageLabel,
}) => {
  const teamRows = detail.stages.filter((s) => s.team && s.team.length > 0).sort((a, b) => a.order - b.order);
  const g = detail.generalDueDate;
  return (
    <>
      <Section title="Prazo geral">
        <dl className="grid grid-cols-3 gap-3 rounded-card border border-border bg-surface-raised p-4 text-sm">
          <div>
            <dt className="text-[11px] text-fg-muted">Original</dt>
            <dd className="text-fg">{formatDayKey(g.original)}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-fg-muted">Vigente</dt>
            <dd className="text-fg">{formatDayKey(g.current)}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-fg-muted">Efetivo</dt>
            <dd className={g.isLate ? 'text-danger-soft font-semibold' : 'text-fg'}>
              {formatDayKey(g.effective)}
              {g.isLate && ' (atrasado)'}
            </dd>
          </div>
        </dl>
        {detail.responsibleRole && (
          <p className="text-xs text-fg-muted">
            Responsável: <span className="text-fg">{detail.responsibleRole.name}</span>
          </p>
        )}
      </Section>

      <Section title="Etapas">
        {detail.stages.length === 0 ? (
          <EmptyState title="Nenhuma etapa" />
        ) : (
          <StageTimeline stages={detail.stages} projectClosed={closed} />
        )}
      </Section>

      <Section title="Equipe ativa">
        {teamRows.length === 0 ? (
          <p className="text-sm text-fg-muted">{closed ? 'Equipe encerrada.' : 'Nenhuma equipe confirmada no momento.'}</p>
        ) : (
          <ul className="space-y-2">
            {teamRows.map((s) => (
              <li key={s.id} className="rounded-card border border-border bg-surface-raised p-3 text-sm">
                <p className="text-xs font-semibold text-fg-muted">
                  Etapa {s.order} · {s.unit.name}
                </p>
                <p className="text-fg">{s.team!.map((p) => p.name).join(', ')}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Pendências do cliente">
        {detail.pendencies.length === 0 ? (
          <p className="text-sm text-fg-muted">Nenhuma pendência do cliente registrada.</p>
        ) : (
          <ul className="space-y-2">
            {detail.pendencies.map((p) => (
              <li key={p.id} className="rounded-card border border-border bg-surface-raised p-3 space-y-1">
                <p className="text-sm text-fg break-words">{p.reason}</p>
                <p className="text-xs text-fg-muted">
                  {stageLabel.get(p.stageId) ? `${stageLabel.get(p.stageId)} · ` : ''}
                  Aberta em {formatDateTime(p.startedAt)} por {p.startedBy.name}
                  {p.endedAt
                    ? ` · Encerrada em ${formatDateTime(p.endedAt)}${p.endedBy ? ` por ${p.endedBy.name}` : ''}`
                    : ' · Em aberto'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Histórico">
        {detail.events.length === 0 ? (
          <p className="text-sm text-fg-muted">Nenhum evento registrado.</p>
        ) : (
          <ol className="space-y-2">
            {detail.events.map((e) => (
              <li key={e.id} className="rounded-card border border-border bg-surface-raised p-3 space-y-0.5">
                <p className="text-sm text-fg break-words">{e.description}</p>
                <p className="text-xs text-fg-muted">
                  {formatDateTime(e.createdAt)} · {e.actorName}
                  {e.capacity && ` · ${CAPACITY_LABEL[e.capacity]}`}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
};
