'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useProfile } from '@/contexts/ProfileContext';
import { canConfirmProjectPlan } from '@/lib/permissions';
import { Button } from '@/components/ui/Button';
import { DateInput, Select, Input } from '@/components/ui/Input';
import type { PlanUnitSuggestion } from '@/lib/proposal-extraction';
import { CommercialDataBoundary, useCommercialData } from '@/components/commercial/commercial-data';

type UnitOption = { code: string; name: string; type: string };
type PlanUnit = { unitCode: string; order: number; plannedSize?: number; dueDate?: string; source?: 'MANUAL' | 'IA_SUGERIDO' };

/** Datas do plano são `AAAA-MM-DD` puras: nunca passam por `Date`, então não há deslocamento de fuso. */
const formatDay = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : value);

interface ProjectPlanEditorProps {
  cardId: string;
  /** Força o modo leitura (ex.: Card já fechado ou usuário sem permissão de edição do Card). */
  readOnly?: boolean;
  /** Unidades sugeridas pela leitura do PDF; só preenchem o rascunho, nunca confirmam. */
  suggestions?: PlanUnitSuggestion[];
  /** Identificador da extração que gerou `suggestions` (D-72): o servidor só grava IA_SUGERIDO se comprovar a origem por ele. */
  suggestionRef?: string | null;
  /** Chamado depois de salvar ou confirmar, para quem hospeda recalcular as pendências. */
  onChanged?: () => void;
}

/**
 * Plano de execução do Card: unidades em ordem, pessoas planejadas e prazos.
 * Editável só por quem tem o papel da Diretoria de Projetos; a rota é a autoridade final (403 vira mensagem).
 */
export function ProjectPlanEditor(props: ProjectPlanEditorProps) {
  return <CommercialDataBoundary cardId={props.cardId}><ProjectPlanEditorContent {...props} /></CommercialDataBoundary>;
}

function ProjectPlanEditorContent({ cardId, readOnly = false, suggestions = [], suggestionRef = null, onChanged }: ProjectPlanEditorProps) {
  const commercial = useCommercialData();
  const { currentProfile } = useProfile();
  const director = canConfirmProjectPlan(currentProfile);
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [planUnits, setPlanUnits] = useState<PlanUnit[]>([]);
  const [generalDueDate, setGeneralDueDate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [exists, setExists] = useState(false);
  // Plano em rascunho com unidades vindo do servidor: depois de uma reabertura, o aviso pede nova conferência.
  const [draftWithUnits, setDraftWithUnits] = useState(false);
  const reopenedDraft = draftWithUnits && Boolean(commercial.data?.events.some((event) => event.type === 'REOPENED'));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [suggestionsApplied, setSuggestionsApplied] = useState(false);
  // Referência da extração de onde vieram as unidades aplicadas nesta sessão (só é enviada se houver unidade IA_SUGERIDO).
  const [appliedRef, setAppliedRef] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => setSuggestionsApplied(false), [suggestions]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [unitResponse, planResponse] = await Promise.all([
        fetch('/api/units', { cache: 'no-store' }),
        fetch(`/api/cards/${cardId}/project-plan`, { cache: 'no-store' }),
      ]);
      if (!planResponse.ok) {
        const body = await planResponse.json().catch(() => ({}));
        throw new Error(body.error ?? 'Não foi possível carregar o plano do projeto.');
      }
      const unitData = unitResponse.ok ? await unitResponse.json().catch(() => []) : [];
      const planData = await planResponse.json();
      const list: any[] = Array.isArray(unitData) ? unitData : Array.isArray(unitData?.units) ? unitData.units : [];
      setUnits(list.map((unit) => ({ code: unit.code, name: unit.name, type: unit.type })));
      const plan = planData.plan;
      setExists(Boolean(plan));
      setPlanUnits((plan?.units ?? []).map((unit: any) => ({ unitCode: unit.unitCode, order: unit.order, plannedSize: unit.plannedSize ?? undefined, dueDate: unit.dueDate ?? undefined, source: unit.source })));
      setGeneralDueDate(plan?.generalDueDate ?? '');
      setConfirmed(Boolean(plan?.confirmed));
      setDraftWithUnits(Boolean(plan) && !plan.confirmed && (plan.units?.length ?? 0) > 0);
    } catch (failure) {
      setLoadError(failure instanceof Error ? failure.message : 'Não foi possível carregar o plano do projeto.');
    } finally { setLoading(false); }
  }, [cardId]);

  useEffect(() => { void load(); }, [load]);

  const unitName = useCallback((code: string) => units.find((unit) => unit.code === code)?.name ?? code, [units]);
  const editable = !readOnly && director && !confirmed;
  const repeated = useMemo(() => {
    const seen = new Set<string>();
    const dup = new Set<string>();
    for (const unit of planUnits) {
      if (!unit.unitCode) continue;
      if (seen.has(unit.unitCode)) dup.add(unit.unitCode);
      seen.add(unit.unitCode);
    }
    return dup;
  }, [planUnits]);
  const hasEmptyUnit = planUnits.some((unit) => !unit.unitCode);
  const unavailable = Boolean(loadError);

  const patchUnit = (index: number, change: Partial<PlanUnit>) => setPlanUnits((prev) => prev.map((item, i) => (i === index ? { ...item, ...change } : item)));
  const move = (index: number, delta: -1 | 1) => setPlanUnits((prev) => {
    const target = index + delta;
    if (target < 0 || target >= prev.length) return prev;
    const next = [...prev];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });

  const save = async (confirm: boolean) => {
    setError('');
    setNotice('');
    if (repeated.size > 0) { setError('Cada unidade só pode aparecer uma vez no plano. Remova a repetição para continuar.'); return; }
    if (hasEmptyUnit) { setError('Escolha a unidade de cada etapa ou remova as linhas vazias.'); return; }
    setSaving(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/project-plan`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          generalDueDate: generalDueDate || null,
          units: planUnits.map((unit, index) => ({ ...unit, order: index + 1 })),
          // D-72: a referência só vai quando há unidade marcada como sugestão da IA; o servidor decide se a origem se comprova.
          ...(appliedRef && planUnits.some((unit) => unit.source === 'IA_SUGERIDO') ? { suggestionRef: appliedRef } : {}),
          confirm,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        // O servidor é a autoridade: 403 e regras do plano (INVALID_PROJECT_PLAN, PLAN_INCOMPLETE...) chegam como texto.
        setError(body.error ?? (response.status === 403 ? 'Somente a Diretoria de Projetos pode alterar o plano.' : 'Não foi possível salvar o plano.'));
        return;
      }
      setConfirmed(Boolean(body.confirmed));
      setExists(true);
      if (body.confirmed) setDraftWithUnits(false);
      // O servidor gravou como MANUAL as unidades cuja origem não pôde comprovar: o selo some e a pessoa é avisada.
      const downgraded: string[] = Array.isArray(body.downgraded) ? body.downgraded.filter((code: unknown): code is string => typeof code === 'string') : [];
      if (downgraded.length > 0) {
        setPlanUnits((prev) => prev.map((unit) => (downgraded.includes(unit.unitCode) ? { ...unit, source: 'MANUAL' as const } : unit)));
        setNotice(`Não foi possível comprovar a origem da sugestão da IA para: ${downgraded.map(unitName).join(', ')}. Elas foram salvas como unidades manuais.`);
      }
      toast.success(confirm ? 'Plano confirmado.' : 'Rascunho do plano salvo.');
      // A confirmação cria um evento comercial: recarrega o recurso compartilhado antes de avisar quem hospeda.
      await commercial.refetch();
      onChanged?.();
    } catch { setError('Não foi possível salvar o plano. Verifique a conexão e tente novamente.'); }
    finally { setSaving(false); }
  };

  const pendingSuggestions = useMemo(() => [...suggestions].sort((a, b) => a.order - b.order).filter((item) => !planUnits.some((unit) => unit.unitCode === item.unitCode)), [suggestions, planUnits]);
  // A IA só sugere unidade e evidência (D-43): pessoas e prazos ficam em branco para a Diretoria definir.
  const applySuggestions = () => {
    if (pendingSuggestions.length === 0) return;
    setPlanUnits((current) => [...current, ...pendingSuggestions.map((suggestion, index) => ({ unitCode: suggestion.unitCode, order: current.length + index + 1, source: 'IA_SUGERIDO' as const }))]);
    setEvidence((current) => ({ ...current, ...Object.fromEntries(pendingSuggestions.map((item) => [item.unitCode, item.evidence])) }));
    setAppliedRef(suggestionRef);
    setSuggestionsApplied(true);
  };

  if (loading) return <p className="text-xs text-fg-muted">Carregando plano do projeto…</p>;
  if (unavailable) return (
    <section className="space-y-2 border-t border-border pt-5" aria-labelledby="project-plan-title">
      <h3 id="project-plan-title" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Plano de execução</h3>
      <p role="alert" className="text-sm text-danger-soft">{loadError}</p>
      <Button size="sm" variant="secondary" onClick={() => void load()}>Tentar novamente</Button>
    </section>
  );

  const statusLabel = confirmed ? 'Confirmado' : 'Rascunho';
  return (
    <section className="space-y-3 border-t border-border pt-5" aria-labelledby="project-plan-title">
      <div className="flex items-center justify-between gap-2">
        <div><h3 id="project-plan-title" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Plano de execução</h3><p className="mt-1 text-xs text-fg-muted">Defina as unidades participantes e a sequência de trabalho.</p></div>
        <span className={`rounded-full px-2 py-1 text-[11px] ${confirmed ? 'bg-success-subtle text-success-soft' : 'bg-surface-muted text-fg-muted'}`}>{statusLabel}</span>
      </div>
      {reopenedDraft && <p className="rounded-control border border-warning/40 bg-warning-subtle px-3 py-2 text-xs text-warning-soft">Este plano voltou a rascunho depois da reabertura do Card. Revise as unidades e os prazos e confirme de novo.</p>}
      {!exists && !editable && <p className="text-xs text-fg-muted">O plano ainda não foi iniciado.</p>}
      {editable
        ? <label className="block text-xs text-fg-muted">Prazo geral<DateInput value={generalDueDate} onChange={(event) => setGeneralDueDate(event.target.value)} disabled={saving} className="mt-1" /></label>
        : <p className="text-xs text-fg-muted">Prazo geral: <span className="text-fg">{generalDueDate ? formatDay(generalDueDate) : 'não definido'}</span></p>}

      <ol className="space-y-2" aria-label="Unidades do plano, em ordem de execução">
        {planUnits.map((unit, index) => {
          const name = unit.unitCode ? unitName(unit.unitCode) : `etapa ${index + 1}`;
          const isRepeated = !!unit.unitCode && repeated.has(unit.unitCode);
          return (
            <li key={`${unit.unitCode}-${index}`} className="space-y-2 rounded-control border border-border p-3">
              {editable ? (
                <div className="grid gap-2 sm:grid-cols-[2rem_minmax(0,1fr)_6rem_9rem_auto] sm:items-center">
                  <span className="text-xs font-semibold text-fg-muted" aria-hidden="true">{index + 1}.</span>
                  <Select aria-label={`Unidade da etapa ${index + 1}`} invalid={isRepeated} value={unit.unitCode} disabled={saving}
                    onChange={(event) => patchUnit(index, { unitCode: event.target.value, source: 'MANUAL' })}>
                    <option value="">Selecione uma unidade</option>
                    {units.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
                  </Select>
                  <Input aria-label={`Pessoas planejadas: ${name}`} type="number" min={1} value={unit.plannedSize ?? ''} placeholder="Pessoas" disabled={saving}
                    onChange={(event) => patchUnit(index, { plannedSize: event.target.value ? Number(event.target.value) : undefined })} />
                  <DateInput aria-label={`Prazo da unidade: ${name}`} value={unit.dueDate ?? ''} disabled={saving} onChange={(event) => patchUnit(index, { dueDate: event.target.value || undefined })} />
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" icon={ArrowUp} aria-label={`Mover para cima: ${name}`} disabled={saving || index === 0} onClick={() => move(index, -1)} />
                    <Button variant="ghost" size="sm" icon={ArrowDown} aria-label={`Mover para baixo: ${name}`} disabled={saving || index === planUnits.length - 1} onClick={() => move(index, 1)} />
                    <Button variant="ghost" size="sm" icon={Trash2} aria-label={`Remover unidade: ${name}`} disabled={saving} onClick={() => setPlanUnits((prev) => prev.filter((_, i) => i !== index))} />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-fg"><span className="font-semibold">{index + 1}.</span> {name}
                  <span className="ml-2 text-xs text-fg-muted">{unit.plannedSize ? `${unit.plannedSize} pessoa(s)` : 'pessoas não definidas'} · {unit.dueDate ? `prazo ${formatDay(unit.dueDate)}` : 'sem prazo'}</span></p>
              )}
              {unit.source === 'IA_SUGERIDO' && (
                <p className="text-xs text-fg-muted"><span className="mr-2 inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning-subtle px-2 py-0.5 text-[11px] font-semibold text-warning-soft"><Sparkles className="h-3 w-3" aria-hidden="true" />Sugestão da IA, a conferir</span>
                  {evidence[unit.unitCode] ? <>Evidência no PDF: “{evidence[unit.unitCode]}”</> : null}</p>
              )}
              {isRepeated && <p role="alert" className="text-xs text-danger-soft">A unidade “{name}” já está no plano. Cada unidade só pode aparecer uma vez.</p>}
            </li>
          );
        })}
      </ol>

      {editable && suggestions.length > 0 && (
        <div className="space-y-2 rounded-control border border-border bg-surface-muted p-3">
          <p className="text-xs text-fg-muted">A IA leu o PDF da proposta e reconheceu unidades do sistema. Ela não define pessoas nem prazos. Nada é salvo ou confirmado até você usar “Salvar rascunho” ou “Confirmar plano”.</p>
          <Button size="sm" variant="secondary" icon={Sparkles} disabled={saving || pendingSuggestions.length === 0} onClick={applySuggestions}>
            {suggestionsApplied && pendingSuggestions.length === 0 ? 'Sugestões adicionadas ao rascunho' : 'Usar sugestão da IA'}
          </Button>
        </div>
      )}
      {error && <p role="alert" className="rounded-control border border-danger/40 bg-danger-subtle px-3 py-2 text-sm text-danger-soft">{error}</p>}
      {notice && <p role="status" className="rounded-control border border-warning/40 bg-warning-subtle px-3 py-2 text-xs text-warning-soft">{notice}</p>}
      {editable && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={Plus} disabled={saving} onClick={() => setPlanUnits((prev) => [...prev, { unitCode: '', order: prev.length + 1, source: 'MANUAL' }])}>Adicionar unidade</Button>
        <Button size="sm" variant="secondary" icon={Save} loading={saving} onClick={() => void save(false)}>Salvar rascunho</Button>
        <Button size="sm" icon={Check} loading={saving} onClick={() => void save(true)}>Confirmar plano</Button>
      </div>}
      {!director && !confirmed && <p className="text-xs text-fg-muted">A Diretoria de Projetos confirma o plano. Você pode consultar as unidades e os prazos.</p>}
    </section>
  );
}
