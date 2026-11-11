'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, FileText, Paperclip, RefreshCw, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/Display';

interface AttachmentMeta {
  id: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy?: { id: string; name: string } | null;
}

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
}> = ({ cardId, canEdit, inProposalPhase, onLoaded }) => {
  const base = `/api/cards/${cardId}/attachment`;
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [attachment, setAttachment] = useState<AttachmentMeta | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const res = await fetch(`${base}?meta=1`, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setAttachment(data.attachment ?? null);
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
      onLoaded?.(true);
      toast.success('PDF da proposta anexado.');
    } catch (err: any) {
      toast.error(err.message || 'Não foi possível anexar o PDF.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const remove = async () => {
    if (!attachment || !confirm(`Remover o PDF "${attachment.fileName}" da proposta?`)) return;
    setBusy(true);
    try {
      const res = await fetch(base, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Não foi possível remover o PDF.');
      setAttachment(null);
      onLoaded?.(false);
      toast.success('PDF removido.');
    } catch (err: any) {
      toast.error(err.message || 'Não foi possível remover o PDF.');
    } finally {
      setBusy(false);
    }
  };

  const canChange = canEdit && inProposalPhase;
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
      </>
    );
  }

  return (
    <div className="rounded-control border border-border bg-surface p-3 space-y-3">
      {picker}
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
            <Button variant="secondary" size="sm" icon={RefreshCw} loading={busy} onClick={() => inputRef.current?.click()}>
              Substituir
            </Button>
            <Button variant="danger" size="sm" icon={Trash2} disabled={busy} onClick={() => void remove()}>
              Remover
            </Button>
          </>
        )}
      </div>
    </div>
  );
};
