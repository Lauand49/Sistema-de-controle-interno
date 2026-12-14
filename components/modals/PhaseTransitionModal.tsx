'use client';
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, FileText, Info, Layers3, RefreshCw, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { Card, Field, Phase } from '@/types';
import { phaseKind } from '@/lib/funnel-gate';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { UNCLASSIFIED_TARGET_STAGE } from '@/lib/stage-type';
import { DynamicField } from '../ui/DynamicField';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { ErrorState, LoadingState } from '../ui/Display';
import { CardAttachmentSection } from './CardAttachmentSection';
import { ProposalValueChoice } from '@/components/commercial/ProposalValueChoice';
import { applyProposalSuggestions, PROPOSAL_VALUE_SUGGESTION_HINT, type ProposalValueConflict, type PlanUnitSuggestion, type ProposalSuggestionItem, type SuggestionHints } from '@/lib/proposal-extraction';
import { formatMoneyBRL, isPositiveMoney, normalizeMoneyInput, parseCanonicalMoney } from '@/lib/commercial/money';
import { ProjectPlanEditor } from '@/components/commercial/ProjectPlanEditor';
import { CardMeetings } from '@/components/commercial/CardMeetings';
import { Textarea } from '@/components/ui/Input';
import { Field as FormField } from '@/components/ui/Field';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { ValueComparison } from '@/components/commercial/ValueComparison';
import { PricingDivergenceNotice } from '@/components/commercial/PricingDivergenceNotice';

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
  /** `finalPrice` da precificação vinculada (R8.10); só alimenta o aviso. */
  pricingFinalPrice?: string | null;
  /** D-70: quem pode classificar a Etapa de origem (orienta a leitura do PDF por IA). */
  canClassify?: boolean;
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
const NETWORK_ERROR = 'Não foi possível falar com o servidor. Verifique a conexão e tente de novo.';
/** Falha de rede (TypeError do fetch) vira texto em português; mensagens do servidor passam como vieram. */
const messageOf = (err: unknown, fallback: string) => (err instanceof TypeError ? NETWORK_ERROR : err instanceof Error && err.message ? err.message : fallback);
/** Pendências comerciais que só o servidor resolve (reuniões, plano, etapa pulada); somem depois de recalcular. */
const SERVER_PENDENCY = /^__commercial:(rd-scheduled|rd-held|rp-held|confirmed-plan|skipped-)/;

/**
 * Janela de movimentação de etapa. Pede os dados para concluir a etapa atual e/ou cumprir os requisitos do destino,
 * separando obrigatórios e opcionais. O card só muda de etapa depois que o SERVIDOR aceita (valida de novo).
 * Fechado/Ganho e Perdido são etapas de conclusão e sempre abrem esta janela.
 */
export const PhaseTransitionModal: React.FC<PhaseTransitionModalProps> = ({ card, sourcePhase, targetPhase, initialValues, onClose, onSuccess }) => {
  const [status, setStatus] = useState<'loading' | 'error' | 'blocked' | 'ready'>('loading');
  // Destino sem classificação: o servidor recusa e a janela orienta a classificar a etapa no funil.
  const [blocked, setBlocked] = useState<{ message: string; canClassify: boolean } | null>(null);
  const [req, setReq] = useState<Requirements | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const v of card.values ?? []) if (v.value !== null && v.value !== undefined) initial[v.fieldId] = v.value;
    return { ...initial, ...(initialValues ?? {}) };
  });
  const [hasAttachment, setHasAttachment] = useState(false);
  const [aiHints, setAiHints] = useState<SuggestionHints>({});
  const [planSuggestions, setPlanSuggestions] = useState<PlanUnitSuggestion[]>([]);
  const [planSuggestionRef, setPlanSuggestionRef] = useState<string | null>(null);
  // Valor da proposta sugerido pelo PDF que difere do digitado: pendente até a pessoa escolher (R8.10).
  const [valueConflict, setValueConflict] = useState<ProposalValueConflict | null>(null);
  // Valor original da proposta digitado nesta janela quando a Etapa de origem não tem o campo "valor proposto" (R7.9, R2.2).
  const [originalDraft, setOriginalDraft] = useState('');
  const [originalFromAi, setOriginalFromAi] = useState(false);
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

  // `silent`: recalcula as pendências sem desmontar a janela (reuniões e plano mantêm o que foi digitado).
  const load = useCallback(async (silent = false) => {
    if (!silent) setStatus('loading');
    setBlocked(null);
    try {
      const res = await fetch(`/api/cards/${card.id}/move`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetPhaseId: targetPhase.id, dryRun: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 422 && data.code === UNCLASSIFIED_TARGET_STAGE) {
        setBlocked({ message: data.error, canClassify: data.canClassify === true });
        setStatus('blocked');
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Não foi possível verificar os requisitos da etapa.');
      setReq(data);
      setHasAttachment(Boolean(data.attachment?.present));
      setStatus('ready');
    } catch (err: any) {
      setServerError(messageOf(err, 'Não foi possível verificar os requisitos da etapa.'));
      if (!silent) setStatus('error');
    }
  }, [card.id, targetPhase.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const setValue = (id: string, v: string) => {
    setValues((prev) => ({ ...prev, [id]: v }));
    setValueConflict((prev) => (prev?.fieldId === id ? null : prev));
    setAiHints((prev) => {
      if (!prev[id]) return prev;
      const { [id]: _reviewed, ...rest } = prev;
      return rest;
    });
  };
  const originalField = sourcePhase.fields.find((field) => field.name === COMMERCIAL_CONFIG.fields.proposalValue);
  // Sugestões da IA só preenchem o formulário desta janela; o servidor grava ao confirmar a movimentação.
  const handleSuggestions = (items: ProposalSuggestionItem[], validityHint: string | null, units: PlanUnitSuggestion[], suggestionRef: string | null = null) => {
    const applied = applyProposalSuggestions(values, items, validityHint);
    setValues(applied.values);
    setAiHints(applied.hints);
    setValueConflict(applied.valueConflict);
    setPlanSuggestions(units);
    setPlanSuggestionRef(suggestionRef);
    // Sem campo "valor proposto" na origem, a sugestão da IA só pré-preenche o campo dedicado (a conferir; nada é gravado aqui).
    const suggestedValue = items.find((item) => item.key === 'valor' && item.value !== null)?.value ?? null;
    if (suggestedValue && !originalField && !card.originalProposalValue && !originalDraft.trim()) {
      setOriginalDraft(suggestedValue);
      setOriginalFromAi(true);
    }
  };
  const keepTypedValue = () => setValueConflict(null);
  const useSuggestedValue = () => {
    if (!valueConflict) return;
    const { fieldId, suggested } = valueConflict;
    setValues((prev) => ({ ...prev, [fieldId]: suggested }));
    setAiHints((prev) => ({ ...prev, [fieldId]: { tone: 'review', text: PROPOSAL_VALUE_SUGGESTION_HINT } }));
    setValueConflict(null);
  };

  // Pendências comerciais que se resolvem fora do envio desta janela (reuniões, plano, etapa pulada).
  const pendencies = (req?.missingFields ?? []).filter((f) => SERVER_PENDENCY.test(f.id));
  const needsMeetings = pendencies.some((f) => /^__commercial:(rd-scheduled|rd-held|rp-held)$/.test(f.id));
  const needsPlan = pendencies.some((f) => f.id === '__commercial:confirmed-plan');
  const progress = req?.diagnosticProgress;
  // D-69: em Etapa classificada o servidor só aceita como registro escrito o campo "Conclusão do diagnóstico" (config);
  // sem ele na Etapa de RD, a janela orienta anexar o documento à reunião RD e não cria campo nem guarda texto fora dele.
  // Etapa não classificada preserva a regra antiga (qualquer campo do Diagnóstico preenchido).
  const classifiedSource = !!sourcePhase.stageType && sourcePhase.stageType !== 'NAO_CLASSIFICADA';
  const conclusionField = progress?.fields.find((f) => f.name === COMMERCIAL_CONFIG.fields.diagnosticConclusions) ?? null;
  const diagnosticTextFields = !progress ? [] : classifiedSource ? (conclusionField ? [conclusionField] : []) : progress.fields;
  const progressMissing = !!progress && !progress.satisfied && !diagnosticTextFields.some((f) => filled(values[f.id]));
  const diagnosticByDocumentOnly = !!progress && classifiedSource && !conclusionField;
  // R5.1 a R5.3, D-22: com o diagnóstico já atendido (documento de reunião RD ou texto), o campo "Conclusão do diagnóstico"
  // não conta como obrigatório pendente mesmo configurado como `required`, espelhando `computeTransition` no servidor.
  // Sem texto e sem documento ele continua pendente. Só esse campo é dispensado.
  const diagnosticSatisfied = classifiedSource && !!progress?.satisfied;
  const dispensedByDiagnostic = (f: Field) => diagnosticSatisfied && f.name === COMMERCIAL_CONFIG.fields.diagnosticConclusions;
  const missingRequired = (req?.requiredFields ?? []).filter((f) => !filled(values[f.id]) && !dispensedByDiagnostic(f));
  const attachmentMissing = !!req?.attachment.required && !hasAttachment;
  const finalField = targetPhase.fields.find((field) => field.name === COMMERCIAL_CONFIG.fields.finalValue);
  const serverFlags = (name: string) => (req?.missingFields ?? []).some((f) => f.id === `__commercial:${name}`);
  // Campo dedicado: só quando o servidor sinaliza `original-value`, o Card ainda não tem valor congelado e a origem não tem o campo.
  const showOriginalInput = serverFlags('original-value') && !originalField && !card.originalProposalValue;
  const originalValue = normalizeMoneyInput(card.originalProposalValue ?? (originalField ? values[originalField.id] ?? '' : showOriginalInput ? originalDraft : ''));
  const originalDraftInvalid = showOriginalInput && originalDraft.trim() !== '' && !isPositiveMoney(normalizeMoneyInput(originalDraft) ?? '');
  const finalValue = normalizeMoneyInput(finalField ? values[finalField.id] ?? '' : '');
  const isGain = targetPhase.stageType === 'GANHO';
  const valuesDiffer = !!originalValue && !!finalValue && originalValue !== finalValue;
  const finalCents = finalValue ? parseCanonicalMoney(finalValue) : null;
  // Campos de diagnóstico que a janela ainda não mostra (ex.: Card criado direto na RP, cujo diagnóstico vive na Etapa RD).
  const shownFieldIds = new Set([...(req?.requiredFields ?? []), ...(req?.optionalFields ?? [])].map((f) => f.id));
  const diagnosticExtraFields = progress && !progress.satisfied ? diagnosticTextFields.filter((f) => !shownFieldIds.has(f.id)) : [];

  /** Toda pendência em texto, na ordem em que a pessoa a resolve. Enquanto houver uma, o botão de confirmar fica desabilitado (R2.3). */
  const pendingItems: { key: string; text: string }[] = [
    ...pendencies.map((f) => ({ key: f.id, text: f.label })),
    ...(serverFlags('original-value') && !isPositiveMoney(originalValue ?? '') && !(originalField && missingRequired.some((f) => f.id === originalField.id))
      ? [{ key: 'original-value', text: 'Informar e confirmar o valor original da proposta' }] : []),
    ...(serverFlags('final-value') && !isPositiveMoney(finalValue ?? '') && !(finalField && missingRequired.some((f) => f.id === finalField.id))
      ? [{ key: 'final-value', text: 'Informar um valor final negociado maior que zero' }] : []),
    // O campo de conclusão em branco e o requisito de diagnóstico são a mesma pendência: aparece só a mensagem do diagnóstico
    // (escrever OU anexar), sem repetir "Preencher o campo obrigatório" para o mesmo campo.
    ...missingRequired.filter((f) => !(progressMissing && f.id === conclusionField?.id)).map((f) => ({ key: `field:${f.id}`, text: `Preencher o campo obrigatório "${f.label}"` })),
    ...(progressMissing && progress ? [{ key: 'diagnostic', text: progress.reason === 'NO_FIELDS'
      ? `Registrar o diagnóstico: anexe o documento a uma reunião RD (a fase "${progress.phaseName}" não tem campo de texto configurado)`
      : diagnosticByDocumentOnly
        ? `Registrar o diagnóstico: anexe o documento a uma reunião RD (a fase "${progress.phaseName}" não tem o campo de conclusão do diagnóstico)`
        : `Registrar o diagnóstico: escreva a conclusão em "${progress.phaseName}" ou anexe o documento a uma reunião RD` }] : []),
    ...(attachmentMissing ? [{ key: 'proposal-pdf', text: `Anexar o PDF da proposta${sourceIsProposal ? '' : ' (o anexo é feito com o Card na fase de proposta)'}` }] : []),
    ...(isGain && valuesDiffer && !closingJustification.trim() ? [{ key: 'justification', text: 'Justificar a diferença entre o valor final negociado e o valor original da proposta' }] : []),
    ...(targetPhase.stageType === 'PERDIDO' && !lossReason.trim() ? [{ key: 'loss-reason', text: 'Informar o motivo da perda' }] : []),
    ...(isGain && !closingConfirmed ? [{ key: 'closing-confirmation', text: 'Confirmar o Fechamento comercial' }] : []),
  ];

  const confirm = async () => {
    if (!req) return;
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
      for (const f of [...req.requiredFields, ...req.optionalFields, ...diagnosticTextFields]) {
        if (filled(values[f.id])) fieldValues[f.id] = values[f.id];
      }
      const res = await fetch(`/api/cards/${card.id}/move`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetPhaseId: targetPhase.id,
          fieldValues,
          originalProposalValue: card.originalProposalValue ?? (originalField ? normalizeMoneyInput(values[originalField.id] ?? '') ?? undefined : showOriginalInput ? originalValue ?? undefined : undefined),
          finalNegotiatedValue: finalField ? normalizeMoneyInput(values[finalField.id] ?? '') ?? undefined : undefined,
          justification: closingJustification.trim() || undefined,
          lossReason: lossReason.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 422 && data.code === UNCLASSIFIED_TARGET_STAGE) {
        setBlocked({ message: data.error, canClassify: data.canClassify === true });
        setStatus('blocked');
        return;
      }
      if (res.status === 422) {
        // O servidor é a autoridade: mostra o que ele ainda exige e atualiza a lista.
        setReq((prev) => (prev ? { ...prev, ...data } : prev));
        // Falhas conhecidas do Fechamento retornam orientação em `error`; o gate normal inclui `message`.
        // Nunca mostre o código técnico PHASE_GATE_VALIDATION_FAILED como texto para a pessoa.
        setServerError(data.message || (data.error && data.error !== data.code ? data.error : null) || 'Ainda existem requisitos pendentes.');
        return;
      }
      if (!res.ok) throw new Error(data.error || data.message || 'Erro ao movimentar o card.');
      toast.success(`Card movido para "${targetPhase.name}".`);
      onSuccess(data);
      onClose();
    } catch (err) {
      // A janela fica aberta e o Card continua na Etapa de origem.
      setServerError(messageOf(err, 'Erro ao movimentar o card.'));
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
            isMissing={f.required && !filled(values[f.id]) && !dispensedByDiagnostic(f)}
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
          <Button icon={CheckCircle2} onClick={() => void confirm()} loading={submitting} disabled={status !== 'ready' || pendingItems.length > 0}>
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
      {status === 'blocked' && blocked && (
        <div role="alert" className="space-y-3 rounded-control border border-warning/40 bg-warning-subtle p-4 text-sm text-warning-soft">
          <p className="flex items-center gap-2 font-semibold"><Layers3 className="h-4 w-4" aria-hidden="true" />Etapa de destino sem classificação</p>
          <p>{blocked.message}</p>
          {blocked.canClassify ? (
            <>
              <p>Abra o funil, use “Configure as etapas comerciais” para confirmar o tipo de “{targetPhase.name}” e depois mova o Card de novo.</p>
              <Link href="/pipe" onClick={onClose} className="inline-block font-semibold underline">Ir para a configuração do funil</Link>
            </>
          ) : (
            <p>Peça a quem gerencia o funil de vendas para classificar a etapa “{targetPhase.name}” e tente de novo.</p>
          )}
        </div>
      )}
      {status === 'ready' && req && (
        <div className="space-y-6">
          {serverError && (
            <p role="alert" className="text-sm rounded-control border border-danger/40 bg-danger-subtle text-danger-soft px-3 py-2">
              {serverError}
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
                stageType={sourcePhase.stageType ?? null}
                canClassify={req.canClassify === true}
              />
              <p className="text-xs text-fg-muted">
                A proposta é preparada e finalizada pela Diretoria de Projetos. Anexe apenas o PDF: a IA sugere os dados da proposta (valor, escopo, validade, envio e observações) para você revisar abaixo.
              </p>
            </section>
          )}

          {pendingItems.length > 0 && (
            <section role="alert" aria-labelledby="tr-pendencies" className="space-y-2 rounded-control border border-warning/40 bg-warning-subtle p-3 text-sm text-warning-soft">
              <h3 id="tr-pendencies" className="text-xs font-semibold uppercase tracking-wider">Pendências para avançar</h3>
              <ul className="list-disc space-y-1 pl-5">{pendingItems.map((item) => <li key={item.key}>{item.text}</li>)}</ul>
            </section>
          )}

          {(needsMeetings || sourcePhase.stageType === 'REUNIAO_MARCADA' || sourcePhase.stageType === 'RD' || (sourcePhase.stageType === 'RP' && card.createdDirectlyInRp)) && (
            <>
              {diagnosticByDocumentOnly && progress && !progress.satisfied && (
                <p data-testid="diagnostic-document-guidance" className="flex items-start gap-2 rounded-control border border-info/40 bg-info-subtle p-3 text-sm text-info-soft">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    A etapa “{progress.phaseName}” não tem o campo “Conclusão do diagnóstico”. Para registrar o diagnóstico, anexe o documento à reunião de diagnóstico (RD) abaixo, em PDF, JPG, PNG ou WebP.
                  </span>
                </p>
              )}
              <CardMeetings cardId={card.id} canEdit createdDirectlyInRp={card.createdDirectlyInRp} stageType={sourcePhase.stageType} onChanged={() => { void load(true); }} />
            </>
          )}

          <ProposalValueChoice conflict={valueConflict} onKeep={keepTypedValue} onUse={useSuggestedValue} />
          {showOriginalInput && (
            <div className="space-y-2">
              <FormField
                label="Valor original da proposta"
                required
                hint={originalFromAi ? 'Sugestão da IA a partir do PDF: confira antes de confirmar. Use o formato 1234,56 (duas casas decimais).' : 'Valor enviado ao cliente na proposta, maior que zero. Use o formato 1234,56 (duas casas decimais).'}
                error={originalDraftInvalid ? 'Informe um valor maior que zero com até duas casas decimais, por exemplo 1234,56.' : null}
              >
                <CurrencyInput
                  value={originalDraft}
                  disabled={submitting}
                  onChange={(next) => { setOriginalDraft(next); setOriginalFromAi(false); }}
                />
              </FormField>
            </div>
          )}
          <PricingDivergenceNotice confirmedValue={originalValue} pricingFinalPrice={req.pricingFinalPrice} />
          {(targetPhase.stageType === 'GANHO' || needsPlan) && <ProjectPlanEditor cardId={card.id} suggestions={planSuggestions} suggestionRef={planSuggestionRef} onChanged={() => { void load(true); }} />}
          {targetPhase.stageType === 'PERDIDO' && <label className="block space-y-1 text-sm text-fg">Motivo da perda (obrigatório)<Textarea value={lossReason} maxLength={1000} onChange={(event) => setLossReason(event.target.value)} /></label>}

          {diagnosticExtraFields.length > 0 && (
            <section aria-labelledby="tr-diagnostic" className="space-y-3">
              <h3 id="tr-diagnostic" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Registro do diagnóstico</h3>
              {renderFields(diagnosticExtraFields)}
            </section>
          )}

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
            <span>
              Confirmo o Fechamento comercial com o valor final negociado de <strong>{finalCents !== null ? formatMoneyBRL(finalCents) : 'valor ainda não informado'}</strong>.
              Este Card contará uma vez como oportunidade ganha e o sistema criará o Projeto com o plano confirmado.
            </span>
          </label>}
          {targetPhase.stageType === 'GANHO' && originalValue && finalValue && <ValueComparison original={originalValue} final={finalValue} justification={closingJustification} onJustificationChange={setClosingJustification} showMoneyHint />}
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
