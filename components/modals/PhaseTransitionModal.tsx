'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, FileText, RefreshCw, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { Card, Field, Phase } from '@/types';
import { phaseKind } from '@/lib/funnel-gate';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { DynamicField } from '../ui/DynamicField';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { ErrorState, LoadingState } from '../ui/Display';
import { CardAttachmentSection } from './CardAttachmentSection';
import { applyProposalSuggestions, type PlanUnitSuggestion, type ProposalSuggestionItem, type SuggestionHints } from '@/lib/proposal-extraction';
import { normalizeMoneyInput } from '@/lib/commercial/money';
import { ProjectPlanEditor } from '@/components/commercial/ProjectPlanEditor';
import { CardMeetings } from '@/components/commercial/CardMeetings';
import { Textarea } from '@/components/ui/Input';

/** Resposta da simulação/validação de `PATCH /api/cards/[id]/move` (ver lib/funnel-gate.ts). */
interface Requirements {
  message: string;
  ready: boolean;
  isConclusion: boolean;
  requiredFields: Field[];
  optionalFields: Field[];
  attachment: { required: boolean; present: boolean };
  diagnosticProgress: { phaseName: string; satisfied: boolean; reason: 'NO_FIELDS' | 'NONE_FILLED' | null; fields: Field[] } | null;
  missingFields?: Field[];
}

interface PhaseTransitionModalProps {
  card: Card;
  sourcePhase: Phase;
  targetPhase: Phase;
  onClose: () => void;
  /** Valores digitados e ainda não salvos (ex.: na janela de detalhes); têm prioridade sobre os do card. */
  initialValues?: Record<string, string>;
  /** Recebe o card já movido (resposta do servidor). */
  onSuccess: (updated: Card) => void;
}

const filled = (v: string | undefined) => (v ?? '').trim() !== '';

/**
 * Janela de movimentação de etapa. Pede os dados para concluir a etapa atual e/ou cumprir os requisitos do destino,
 * separando obrigatórios e opcionais. O card só muda de etapa depois que o SERVIDOR aceita (valida de novo).
 * Fechado/Ganho e Perdido são etapas de conclusão e sempre abrem esta janela.
 */
export const PhaseTransitionModal: React.FC<PhaseTransitionModalProps> = ({ card, sourcePhase, targetPhase, initialValues, onClose, onSuccess }) => {
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [req, setReq] = useState<Requirements | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const v of card.values ?? []) if (v.value !== null && v.value !== undefined) initial[v.fieldId] = v.value;
    return { ...initial, ...(initialValues ?? {}) };
  });
  const [hasAttachment, setHasAttachment] = useState(false);
  const [aiHints, setAiHints] = useState<SuggestionHints>({});
  const [planSuggestions, setPlanSuggestions] = useState<PlanUnitSuggestion[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [closingConfirmed, setClosingConfirmed] = useState(false);
  const [closingJustification, setClosingJustification] = useState('');
  const [lossReason, setLossReason] = useState('');

  const legacyKind = phaseKind(targetPhase.name);
  const kind = targetPhase.stageType === 'GANHO' ? 'ganho' : targetPhase.stageType === 'PERDIDO' ? 'perdido' : targetPhase.stageType === 'RP' ? 'proposta' : targetPhase.stageType === 'RD' ? 'diagnostico' : legacyKind;
  const sourceIsProposal = sourcePhase.stageType === 'RP' || ((!sourcePhase.stageType || sourcePhase.stageType === 'NAO_CLASSIFICADA') && phaseKind(sourcePhase.name) === 'proposta');
  const targetLabel = targetPhase.stageType && targetPhase.stageType !== 'NAO_CLASSIFICADA' ? COMMERCIAL_CONFIG.stageLabels[targetPhase.stageType] : targetPhase.name;
  const title = kind === 'ganho' ? `Concluir negócio: ${targetLabel}` : kind === 'perdido' ? 'Registrar perda do negócio' : `Mover para ${targetLabel}`;

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await fetch(`/api/cards/${card.id}/move`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetPhaseId: targetPhase.id, dryRun: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não foi possível verificar os requisitos da etapa.');
      setReq(data);
      setHasAttachment(Boolean(data.attachment?.present));
      setStatus('ready');
    } catch (err: any) {
      setServerError(err.message || 'Não foi possível verificar os requisitos da etapa.');
      setStatus('error');
    }
  }, [card.id, targetPhase.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const setValue = (id: string, v: string) => {
    setValues((prev) => ({ ...prev, [id]: v }));
    setAiHints((prev) => {
      if (!prev[id]) return prev;
      const { [id]: _reviewed, ...rest } = prev;
      return rest;
    });
  };
  // Sugestões da IA só preenchem o formulário desta janela; o servidor grava ao confirmar a movimentação.
  const handleSuggestions = (items: ProposalSuggestionItem[], validityHint: string | null, units: PlanUnitSuggestion[]) => {
    setValues((prev) => applyProposalSuggestions(prev, items, validityHint).values);
    setAiHints(applyProposalSuggestions({}, items, validityHint).hints);
    setPlanSuggestions(units);
  };

  const missingRequired = (req?.requiredFields ?? []).filter((f) => !filled(values[f.id]));
  const progress = req?.diagnosticProgress;
  const progressMissing = !!progress && !progress.satisfied && !progress.fields.some((f) => filled(values[f.id]));
  const attachmentMissing = !!req?.attachment.required && !hasAttachment;
  const originalField = sourcePhase.fields.find((field) => field.name === COMMERCIAL_CONFIG.fields.proposalValue);
  const finalField = targetPhase.fields.find((field) => field.name === COMMERCIAL_CONFIG.fields.finalValue);
  const originalValue = normalizeMoneyInput(card.originalProposalValue ?? (originalField ? values[originalField.id] ?? '' : ''));
  const finalValue = normalizeMoneyInput(finalField ? values[finalField.id] ?? '' : '');

  const confirm = async () => {
    if (!req) return;
    setShowErrors(true);
    setServerError(null);
    if (targetPhase.stageType === 'GANHO' && !closingConfirmed) {
      toast.error('Confirme o Fechamento comercial para continuar.');
      return;
    }
    if (targetPhase.stageType === 'GANHO' && originalValue && finalValue && originalValue !== finalValue && !closingJustification.trim()) {
      setServerError('Explique por que o valor final negociado difere do valor original da proposta.');
      return;
    }
    if (targetPhase.stageType === 'PERDIDO' && !lossReason.trim()) {
      setServerError('Informe o motivo da perda antes de concluir o Card.');
      return;
    }
    if (missingRequired.length > 0) {
      toast.error(`Preencha: ${missingRequired.map((f) => f.label).join(', ')}.`);
      return;
    }
    if (progressMissing) {
      toast.error(`Registre ao menos uma conclusão em "${progress!.phaseName}" para avançar.`);
      return;
    }
    if (attachmentMissing) {
      toast.error('Anexe o PDF da proposta para fechar o negócio.');
      return;
    }
    setSubmitting(true);
    try {
      const fieldValues: Record<string, string> = {};
      for (const f of [...req.requiredFields, ...req.optionalFields, ...(progress?.fields ?? [])]) {
        if (filled(values[f.id])) fieldValues[f.id] = values[f.id];
      }
      const res = await fetch(`/api/cards/${card.id}/move`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetPhaseId: targetPhase.id,
          fieldValues,
          originalProposalValue: card.originalProposalValue ?? (originalField ? normalizeMoneyInput(values[originalField.id] ?? '') ?? undefined : undefined),
          finalNegotiatedValue: finalField ? normalizeMoneyInput(values[finalField.id] ?? '') ?? undefined : undefined,
          justification: closingJustification.trim() || undefined,
          lossReason: lossReason.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 422) {
        // O servidor é a autoridade: mostra o que ele ainda exige e atualiza a lista.
        setReq((prev) => (prev ? { ...prev, ...data } : prev));
        setServerError(data.message || 'Ainda existem requisitos pendentes.');
        return;
      }
      if (!res.ok) throw new Error(data.error || data.message || 'Erro ao movimentar o card.');
      toast.success(`Card movido para "${targetPhase.name}".`);
      onSuccess(data);
      onClose();
    } catch (err: any) {
      setServerError(err.message || 'Erro ao movimentar o card.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmLabel =
    kind === 'ganho' ? 'Salvar e fechar como ganho' : kind === 'perdido' ? 'Salvar e registrar perda' : `Salvar e mover para ${targetPhase.name}`;

  const renderFields = (list: Field[]) => (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {list.map((f) => (
        <div key={f.id} className={f.type === 'TEXTAREA' ? 'md:col-span-2' : ''}>
          <DynamicField
            field={f}
            value={values[f.id] || ''}
            onChange={(v) => setValue(f.id, v)}
            isMissing={showErrors && f.required && !filled(values[f.id])}
            disabled={submitting}
            hint={aiHints[f.id] ?? null}
          />
        </div>
      ))}
    </div>
  );

  return (
    <Modal
      title={title}
      description={
        <span className="inline-flex flex-wrap items-center gap-2">
          <PhaseChip phase={sourcePhase} fallback="#4a7bc8" />
          <ArrowRight className="w-3.5 h-3.5 text-primary-soft" aria-label="para" />
          <PhaseChip phase={targetPhase} fallback="#6670c9" />
          <span className="text-fg-muted">· {card.title}</span>
        </span>
      }
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
      footer={
        <>
          <Button variant="ghost" icon={XCircle} onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button icon={CheckCircle2} onClick={() => void confirm()} loading={submitting} disabled={status !== 'ready' || (targetPhase.stageType === 'GANHO' && !closingConfirmed)}>
            {submitting ? 'Salvando...' : confirmLabel}
          </Button>
        </>
      }
    >
      {status === 'loading' && <LoadingState label="Verificando requisitos da etapa…" />}
      {status === 'error' && (
        <ErrorState
          title="Não foi possível carregar os requisitos"
          description={serverError ?? undefined}
          action={
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void load()}>
              Tentar novamente
            </Button>
          }
        />
      )}
      {status === 'ready' && req && (
        <div className="space-y-6">
          {serverError && (
            <p role="alert" className="text-sm rounded-control border border-danger/40 bg-danger-subtle text-danger-soft px-3 py-2">
              {serverError}
            </p>
          )}
          {progress && !progress.satisfied && (
            <p role="alert" className="text-xs rounded-control border border-warning/40 bg-warning-subtle text-warning-soft px-3 py-2">
              {progress.reason === 'NO_FIELDS'
                ? `A fase "${progress.phaseName}" não tem campos configurados. Adicione um campo na fase antes de avançar.`
                : `Falta registrar progresso em "${progress.phaseName}": preencha pelo menos um dos campos da fase.`}
            </p>
          )}

          {req.requiredFields.length === 0 && req.optionalFields.length === 0 && !req.attachment.required && (
            <p className="text-sm text-fg-muted">Não há nada a preencher. Confirme para mover o card.</p>
          )}

          {req.attachment.required && (
            <section aria-labelledby="tr-attachment" className="space-y-3">
              <h3 id="tr-attachment" className="text-xs font-semibold uppercase tracking-wider text-fg-muted flex items-center gap-1.5">
                <FileText className="w-4 h-4" aria-hidden="true" /> PDF da proposta (obrigatório)
              </h3>
              <CardAttachmentSection
                cardId={card.id}
                canEdit
                inProposalPhase={sourceIsProposal}
                onLoaded={setHasAttachment}
                onSuggestions={sourceIsProposal ? handleSuggestions : undefined}
              />
              <p className="text-xs text-fg-muted">
                Anexe apenas o PDF: a IA sugere os dados da proposta (valor, escopo, validade, envio e observações) para você revisar abaixo.
              </p>
              {showErrors && attachmentMissing && (
                <p role="alert" className="text-xs text-danger-soft font-medium">
                  Anexe o PDF da proposta para fechar o negócio
                  {sourceIsProposal ? '.' : ' (o anexo é feito com o card na fase de proposta).'}
                </p>
              )}
            </section>
          )}

          {(sourcePhase.stageType === 'REUNIAO_MARCADA' || sourcePhase.stageType === 'RD' || (sourcePhase.stageType === 'RP' && card.createdDirectlyInRp)) && (
            <CardMeetings cardId={card.id} canEdit createdDirectlyInRp={card.createdDirectlyInRp} stageType={sourcePhase.stageType} onChanged={() => { void load(); }} />
          )}

          {targetPhase.stageType === 'GANHO' && <ProjectPlanEditor cardId={card.id} suggestions={planSuggestions} />}
          {targetPhase.stageType === 'PERDIDO' && <label className="block space-y-1 text-sm text-fg">Motivo da perda (obrigatório)<Textarea value={lossReason} maxLength={1000} onChange={(event) => setLossReason(event.target.value)} /></label>}

          {req.requiredFields.length > 0 && (
            <section aria-labelledby="tr-required" className="space-y-3">
              <h3 id="tr-required" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                Campos obrigatórios{missingRequired.length > 0 ? ` (${missingRequired.length} pendentes)` : ' (completos)'}
              </h3>
              {renderFields(req.requiredFields)}
            </section>
          )}

          {req.optionalFields.length > 0 && (
            <section aria-labelledby="tr-optional" className="space-y-3">
              <h3 id="tr-optional" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                Campos opcionais
              </h3>
              {renderFields(req.optionalFields)}
            </section>
          )}

          {targetPhase.stageType === 'GANHO' && <label className="flex items-start gap-2 rounded-control border border-warning/40 bg-warning-subtle p-3 text-sm text-warning-soft">
            <input type="checkbox" checked={closingConfirmed} onChange={(event) => setClosingConfirmed(event.target.checked)} className="mt-0.5" />
            <span>Confirmo o Fechamento comercial. O sistema criará o Projeto com o plano confirmado.</span>
          </label>}
          {targetPhase.stageType === 'GANHO' && originalValue && finalValue && originalValue !== finalValue && <label className="block space-y-1 text-sm text-fg">Justificativa para a diferença de valor (obrigatória)<Textarea value={closingJustification} maxLength={1000} onChange={(event) => setClosingJustification(event.target.value)} /></label>}
        </div>
      )}
    </Modal>
  );
};

function PhaseChip({ phase, fallback }: { phase: Phase; fallback: string }) {
  const color = phase.color || fallback;
  return (
    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border" style={{ borderColor: color, color, backgroundColor: `${color}15` }}>
      {phase.name}
    </span>
  );
}
