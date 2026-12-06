'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Card, Phase, User, Field } from '@/types';
import { DynamicField } from '../ui/DynamicField';
import { ActivityTimeline } from '../timeline/ActivityTimeline';
import { Save, Trash2, Sparkles, ExternalLink, ShieldAlert } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Field as FormField } from '../ui/Field';
import { Input, Select, Textarea } from '../ui/Input';
import { PhaseTransitionModal } from './PhaseTransitionModal';
import { CardAttachmentSection } from './CardAttachmentSection';
import { ProjectPlanEditor } from '@/components/commercial/ProjectPlanEditor';
import { CardMeetings } from '@/components/commercial/CardMeetings';
import { CommercialActions } from '@/components/commercial/CommercialActions';
import { isProposalPhaseName } from '@/lib/card-attachment';
import { applyProposalSuggestions, type PlanUnitSuggestion, type ProposalSuggestionItem, type SuggestionHints } from '@/lib/proposal-extraction';
import { toast } from 'sonner';

interface CardDetailModalProps {
  card: Card | null;
  phases: Phase[];
  users: User[];
  onClose: () => void;
  onCardUpdated: () => void;
  readOnly?: boolean;
}

export const CardDetailModal: React.FC<CardDetailModalProps> = ({
  card,
  phases,
  users,
  onClose,
  onCardUpdated,
  readOnly = false,
}) => {
  if (!card) return null;

  const [title, setTitle] = useState(card.title || '');
  const [description, setDescription] = useState(card.description || '');
  const [phaseId, setPhaseId] = useState(card.phaseId || '');
  const [assigneeId, setAssigneeId] = useState(card.assigneeId || '');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [hasAttachment, setHasAttachment] = useState(false);
  // Avisos das sugestões da IA (por campo) a conferir; somem quando a pessoa edita o campo.
  const [aiHints, setAiHints] = useState<SuggestionHints>({});
  const [planSuggestions, setPlanSuggestions] = useState<PlanUnitSuggestion[]>([]);
  // Mudar de etapa abre a janela de movimentação (PhaseTransitionModal); o servidor valida de novo.
  const [transitionTarget, setTransitionTarget] = useState<Phase | null>(null);
  useEffect(() => {
    if (card) {
      setTitle(card.title || '');
      setDescription(card.description || '');
      setPhaseId(card.phaseId || '');
      setAssigneeId(card.assigneeId || '');

      const initialValues: Record<string, string> = {};
      if (card.values) {
        card.values.forEach((v) => {
          initialValues[v.fieldId] = v.value || '';
        });
      }
      setFieldValues(initialValues);
    }
  }, [card]);


  const currentPhase = phases.find((p) => p.id === phaseId) || card.phase;
  const currentPhaseFields = currentPhase?.fields || [];

  const isFromLeadSheet =
    card?.activities?.some(
      (a) =>
        a.description?.toLowerCase().includes('planilha') ||
        a.metadata?.includes('LEAD_SHEET')
    ) || card?.description?.includes('Lead importado');

  const handleFieldChange = (fieldId: string, val: string) => {
    setFieldValues((prev) => ({ ...prev, [fieldId]: val }));
    setAiHints((prev) => {
      if (!prev[fieldId]) return prev;
      const { [fieldId]: _reviewed, ...rest } = prev;
      return rest;
    });
  };

  // Sugestões da IA vão só para o formulário; só são gravadas em "Salvar Alterações".
  const handleSuggestions = (items: ProposalSuggestionItem[], validityHint: string | null, units: PlanUnitSuggestion[]) => {
    const applied = applyProposalSuggestions(fieldValues, items, validityHint);
    setFieldValues(applied.values);
    setAiHints(applied.hints);
    setPlanSuggestions(units);
  };

  const handleSaveDetails = async () => {
    setIsSaving(true);
    try {
      const res = await fetch(`/api/cards/${card.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          assigneeId: assigneeId || null,
          fieldValues,
        }),
      });

      if (!res.ok) throw new Error('Falha ao salvar card.');

      toast.success('Card atualizado com sucesso!');
      onCardUpdated();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar.');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePhaseChangeAttempt = (newPhaseId: string) => {
    if (newPhaseId === card.phaseId) return;
    const target = phases.find((p) => p.id === newPhaseId);
    if (target) setTransitionTarget(target);
  };
  const handleDeleteCard = async () => {
    if (!confirm(`Tem certeza que deseja excluir o card "${card.title}"?`)) return;

    try {
      const res = await fetch(`/api/cards/${card.id}`, { method: 'DELETE' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Falha ao excluir card.');

      toast.success('Card excluído.');
      onCardUpdated();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao excluir card.');
    }
  };

  const footer = readOnly ? (
    <>
      <span className="mr-auto text-xs text-fg-muted">
        Modo de visualização. Edições e exclusões desabilitadas para usuários de outros setores.
      </span>
      <Button variant="secondary" onClick={onClose}>
        Fechar
      </Button>
    </>
  ) : (
    <>
      <Button variant="danger" size="sm" icon={Trash2} onClick={handleDeleteCard} className="mr-auto">
        Excluir Card
      </Button>
      <Button variant="ghost" onClick={onClose}>
        Cancelar
      </Button>
      <Button icon={Save} onClick={handleSaveDetails} loading={isSaving}>
        {isSaving ? 'Salvando...' : 'Salvar Alterações'}
      </Button>
    </>
  );

  const inProposalPhase = currentPhase?.stageType ? currentPhase.stageType === 'RP' : isProposalPhaseName(currentPhase?.name ?? '');
  const requiredCount = currentPhaseFields.filter((f) => f.required).length;

  return (
    <>
    <Modal title="Detalhes do card" description={card.title} onClose={onClose} size="2xl" footer={footer} closeOnBackdrop={false}>
      <div className="-mx-5 -mt-4">
        {/* Avisos (largura total) */}
        {readOnly && (
          <div className="bg-warning-subtle border-b border-warning/30 px-5 py-2.5 flex items-center justify-between gap-3 text-xs text-warning-soft">
            <span className="flex items-center gap-2 font-medium">
              <ShieldAlert className="w-4 h-4 text-warning-soft shrink-0" aria-hidden="true" />
              <span>Modo Somente Leitura • Você pode consultar as informações, mas não tem permissão para alterar dados deste setor.</span>
            </span>
            <span className="text-[11px] bg-warning-subtle border border-warning/30 px-2 py-0.5 rounded font-semibold uppercase shrink-0">
              Consulta
            </span>
          </div>
        )}
        {isFromLeadSheet && (
          <div className="bg-primary-subtle border-b border-primary/30 px-5 py-2.5 flex items-center justify-between gap-3 text-xs text-primary-soft">
            <div className="flex items-center gap-2 font-semibold">
              <Sparkles className="w-4 h-4 text-primary-soft" aria-hidden="true" />
              <span>Projeto originado da <strong>Planilha de Triagem de Leads</strong></span>
            </div>
            <Link
              href="/tools/lead-sheet"
              className="inline-flex items-center gap-1 min-h-10 font-semibold text-primary-soft hover:text-fg underline hover:no-underline"
            >
              Ver na Planilha <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </Link>
          </div>
        )}
        <div className="px-5 pt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
          {/* Coluna principal: identificação, descrição e campos da fase */}
          <div className="space-y-6 min-w-0">
            <section aria-labelledby="card-ident" className="space-y-4">
              <h3 id="card-ident" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                Identificação
              </h3>
              <FormField label="Título do card">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título do Card" disabled={readOnly} className="text-base font-semibold" />
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Fase atual">
                  <Select value={phaseId} onChange={(e) => handlePhaseChangeAttempt(e.target.value)} disabled={readOnly}>
                    {phases.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.fields.some((f) => f.required) ? ' (com campos obrigatórios)' : ''}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Responsável">
                  <Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} disabled={readOnly}>
                    <option value="">Nenhum</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.title})
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>
              <FormField label="Descrição geral do projeto / card">
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Insira detalhes gerais sobre esta oportunidade..."
                  disabled={readOnly}
                />
              </FormField>
            </section>

            <section aria-labelledby="card-fields" className="space-y-4 border-t border-border pt-5">
              <div className="flex items-center justify-between gap-3">
                <h3 id="card-fields" className="text-xs font-semibold uppercase tracking-wider text-fg-muted truncate" title={currentPhase?.name}>
                  Campos da fase: {currentPhase?.name}
                </h3>
                <span className="text-xs text-fg-muted shrink-0">
                  {currentPhaseFields.length} {currentPhaseFields.length === 1 ? 'campo' : 'campos'} · {requiredCount} obrigatórios
                </span>
              </div>
              {Object.keys(aiHints).length > 0 && (
                <p role="status" className="text-xs rounded-control border border-primary/40 bg-primary-subtle text-primary-soft px-3 py-2">
                  Os campos marcados vieram do PDF por IA e ainda não foram salvos. Revise, edite o que for preciso e clique em
                  &quot;Salvar Alterações&quot; para confirmar.
                </p>
              )}
              {currentPhaseFields.length === 0 ? (
                <p className="text-xs text-fg-muted py-2">Nenhum campo configurado para a fase {currentPhase?.name}.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {currentPhaseFields.map((field) => {
                                        const wide = field.type === 'TEXTAREA';
                    return (
                      <div key={field.id} className={wide ? 'md:col-span-2' : ''}>
                        <DynamicField
                          field={field}
                          value={fieldValues[field.id] || ''}
                          onChange={(val) => handleFieldChange(field.id, val)}
                          isMissing={false}
                          disabled={readOnly}
                          hint={aiHints[field.id] ?? null}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Coluna lateral: anexo da proposta e histórico */}
          <div className="space-y-6 min-w-0">
            {/* Sempre montado (para saber se há anexo); só aparece na fase Proposta ou quando já existe PDF */}
            <section aria-labelledby="card-attachment" className="space-y-3" hidden={!(inProposalPhase || hasAttachment)}>
              <h3 id="card-attachment" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                Anexo da proposta (PDF)
              </h3>
              <CardAttachmentSection
                cardId={card.id}
                canEdit={!readOnly}
                inProposalPhase={inProposalPhase}
                onLoaded={setHasAttachment}
                onSuggestions={inProposalPhase && !readOnly ? handleSuggestions : undefined}
              />
            </section>
            <section aria-labelledby="card-history" className="space-y-3">
              <h3 id="card-history" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                Histórico ({card.activities?.length || 0})
              </h3>
              <div className="max-h-[26rem] overflow-y-auto pr-1" tabIndex={0} aria-label="Histórico de movimentações e atividades">
                <ActivityTimeline activities={card.activities} />
              </div>
            </section>
            <CardMeetings cardId={card.id} canEdit={!readOnly} createdDirectlyInRp={card.createdDirectlyInRp} stageType={currentPhase?.stageType} onChanged={onCardUpdated} />
            {(currentPhase?.stageType === 'RP' || currentPhase?.stageType === 'GANHO') && <ProjectPlanEditor cardId={card.id} readOnly={readOnly} suggestions={planSuggestions} />}
            {currentPhase?.stageType && currentPhase.stageType !== 'NAO_CLASSIFICADA' && <CommercialActions cardId={card.id} phases={phases} stageType={currentPhase.stageType} canEdit={!readOnly} onChanged={onCardUpdated} />}
          </div>
        </div>
      </div>
    </Modal>
    {transitionTarget && (
      <PhaseTransitionModal
        card={card}
        sourcePhase={(card.phase as Phase) ?? phases.find((p) => p.id === card.phaseId)!}
        initialValues={fieldValues}
        targetPhase={transitionTarget}
        onClose={() => setTransitionTarget(null)}
        onSuccess={() => {
          setPhaseId(transitionTarget.id);
          setTransitionTarget(null);
          onCardUpdated();
        }}
      />
    )}
    </>
  );
};
