'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, FileText, Paperclip, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/Display';
import type { PlanUnitSuggestion, ProposalExtractResponse, ProposalSuggestionItem } from '@/lib/proposal-extraction';

interface AttachmentMeta {
  id: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy?: { id: string; name: string } | null;
}
interface AttachmentVersion extends AttachmentMeta { version: number }

const MAX_BYTES = 10 * 1024 * 1024;

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/**
 * PDF da proposta do card. Anexar/substituir/remover só aparecem para quem edita e com o card na fase
 * Proposta; abrir e baixar valem para quem vê o card. As validações reais (tipo, tamanho, fase, permissão)
 * são do servidor; as daqui só evitam um envio inútil.
 */
export const CardAttachmentSection: React.FC<{
  cardId: string;
  canEdit: boolean;
  inProposalPhase: boolean;
  /** Avisa o pai se existe anexo (para exibir a seção fora da fase Proposta). */
  onLoaded?: (has: boolean) => void;
  /**
   * Ativa a leitura do PDF por IA: após anexar (ou ao clicar em "Preencher com IA") as sugestões vão para o pai,
   * que as coloca no formulário SEM salvar. Sem esta propriedade a seção só gerencia o arquivo.
   */
  onSuggestions?: (items: ProposalSuggestionItem[], validityHint: string | null, planSuggestions: PlanUnitSuggestion[]) => void;
}> = ({ cardId, canEdit, inProposalPhase, onLoaded, onSuggestions }) => {
  const base = `/api/cards/${cardId}/attachment/PROPOSTA`;
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [attachment, setAttachment] = useState<AttachmentMeta | null>(null);
  const [versions, setVersions] = useState<AttachmentVersion[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [ai, setAi] = useState<
    { state: 'idle' } | { state: 'running' } | { state: 'ok'; found: number; total: number; planCount: number } | { state: 'unavailable'; message: string }
  >({ state: 'idle' });

  /** Pede a leitura do PDF já salvo. Só sugere: o preenchimento é do pai e a confirmação é da pessoa. */
  const analyze = useCallback(async () => {
    if (!onSuggestions) return;
    setAi({ state: 'running' });
    try {
      const res = await fetch(`${base.replace('/PROPOSTA', '')}/extract`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as Partial<ProposalExtractResponse> & { error?: string };
      if (!res.ok) throw new Error();
      if (data.status === 'ok' && Array.isArray(data.suggestions)) {
        const planSuggestions = Array.isArray(data.planSuggestions) ? data.planSuggestions : [];
        onSuggestions(data.suggestions, data.validityHint ?? null, planSuggestions);
        setAi({ state: 'ok', found: data.suggestions.filter((s) => s.value !== null).length, total: data.suggestions.length, planCount: planSuggestions.length });
      } else {
        setAi({
          state: 'unavailable',
          message:
            (data.status === 'unavailable' && data.message) ||
            'Não foi possível ler o PDF automaticamente. Preencha os campos manualmente.',
        });
      }
    } catch {
      setAi({ state: 'unavailable', message: 'Não foi possível ler o PDF automaticamente. O PDF foi mantido: preencha os campos manualmente ou tente novamente.' });
    }
  }, [base, onSuggestions]);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const res = await fetch(`${base}?meta=1`, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setAttachment(data.attachment ?? null);
      setVersions(Array.isArray(data.versions) ? data.versions : []);
      onLoaded?.(Boolean(data.attachment));
      setState('ready');
    } catch {
      setState('error');
    }
  }, [base, onLoaded]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      toast.error('Selecione um arquivo PDF.');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error('Arquivo muito grande. O limite é de 10 MB.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(base, { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não foi possível anexar o PDF.');
      setAttachment(data.attachment);
      await load();
      onLoaded?.(true);
      toast.success('PDF da proposta anexado.');
      if (onSuggestions) void analyze();
    } catch (err: any) {
      toast.error(err.message || 'Não foi possível anexar o PDF.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const canChange = canEdit && inProposalPhase;
  const aiStatus =
    onSuggestions && ai.state !== 'idle' ? (
      <div
        role="status"
        aria-live="polite"
        className={`rounded-control border px-3 py-2 text-xs flex items-start gap-2 ${
          ai.state === 'unavailable' ? 'border-warning/40 bg-warning-subtle text-warning-soft' : 'border-primary/40 bg-primary-subtle text-primary-soft'
        }`}
      >
        <Sparkles className="w-4 h-4 shrink-0 mt-px" aria-hidden="true" />
        <span>
          {ai.state === 'running' && 'Lendo o PDF com IA… os campos serão sugeridos para sua revisão.'}
          {ai.state === 'ok' &&
            (ai.found === 0
              ? 'A IA não encontrou os dados da proposta no PDF. Preencha os campos manualmente.'
              : `A IA sugeriu ${ai.found} de ${ai.total} campos${ai.planCount ? ` e ${ai.planCount} unidade(s) para o plano` : ''}. Revise antes de salvar: nada foi salvo ainda.`)}
          {ai.state === 'unavailable' && ai.message}
        </span>
      </div>
    ) : null;
  const picker = (
    <input
      ref={inputRef}
      type="file"
      accept="application/pdf,.pdf"
      className="sr-only"
      aria-label="Arquivo PDF da proposta"
      tabIndex={-1}
      onChange={(e) => void send(e.target.files?.[0])}
    />
  );

  if (state === 'loading') return <LoadingState label="Carregando anexo…" className="p-4" />;
  if (state === 'error') {
    return (
      <ErrorState
        title="Não foi possível carregar o anexo"
        action={
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void load()}>
            Tentar novamente
          </Button>
        }
        className="p-4"
      />
    );
  }

  if (!attachment) {
    return (
      <>
        {picker}
        <EmptyState
          icon={Paperclip}
          title="Nenhum PDF anexado"
          description={canChange ? 'Anexe o PDF da proposta enviada ao cliente (até 10 MB).' : 'O PDF da proposta aparecerá aqui.'}
          className="p-5"
          action={
            canChange ? (
              <Button size="sm" icon={Upload} loading={busy} onClick={() => inputRef.current?.click()}>
                Anexar PDF da proposta
              </Button>
            ) : undefined
          }
        />
        {aiStatus}
      </>
    );
  }

  return (
    <div className="rounded-control border border-border bg-surface p-3 space-y-3">
      {picker}
      {aiStatus}
      <div className="flex items-start gap-3">
        <span className="shrink-0 w-10 h-10 rounded-control bg-danger-subtle text-danger-soft flex items-center justify-center">
          <FileText className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fg break-words" title={attachment.fileName}>
            {attachment.fileName}
          </p>
          <p className="text-xs text-fg-muted">
            {formatSize(attachment.sizeBytes)} · anexado em {new Date(attachment.createdAt).toLocaleDateString('pt-BR')}
            {attachment.uploadedBy ? ` por ${attachment.uploadedBy.name}` : ''}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href={base} target="_blank" rel="noopener noreferrer" size="sm" icon={ExternalLink} prefetch={false}>
          Abrir
        </ButtonLink>
        <ButtonLink href={`${base}?download=1`} variant="secondary" size="sm" icon={Download} prefetch={false} download={attachment.fileName}>
          Baixar
        </ButtonLink>
        {canChange && (
          <>
            {onSuggestions && (
              <Button variant="secondary" size="sm" icon={Sparkles} loading={ai.state === 'running'} disabled={busy} onClick={() => void analyze()}>
                Preencher com IA
              </Button>
            )}
            <Button variant="secondary" size="sm" icon={RefreshCw} loading={busy} onClick={() => inputRef.current?.click()}>
              Anexar nova versão
            </Button>
          </>
        )}
      </div>
      {versions.length > 1 && <div className="space-y-1 border-t border-border pt-3" aria-label="Versões anteriores da proposta">
        <p className="text-xs font-medium text-fg-muted">Histórico de versões</p>
        <ul className="space-y-1">{versions.filter((version) => version.id !== attachment.id).map((version) => <li key={version.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
          <span>Versão {version.version} · {version.fileName} · {new Date(version.createdAt).toLocaleDateString('pt-BR')}</span>
          <span className="flex gap-2"><a className="underline text-primary-soft" href={`${base}?version=${version.version}`} target="_blank" rel="noreferrer">Abrir</a><a className="underline text-primary-soft" href={`${base}?version=${version.version}&download=1`}>Baixar</a></span>
        </li>)}</ul>
      </div>}
    </div>
  );
};
