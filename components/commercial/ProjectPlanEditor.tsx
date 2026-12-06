'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useProfile } from '@/contexts/ProfileContext';
import { Button } from '@/components/ui/Button';
import { DateInput, Select, Input } from '@/components/ui/Input';
import type { PlanUnitSuggestion } from '@/lib/proposal-extraction';

type UnitOption = { code: string; name: string; type: string };
type PlanUnit = { unitCode: string; order: number; plannedSize?: number; dueDate?: string; source?: 'MANUAL' | 'IA_SUGERIDO' };

export function ProjectPlanEditor({ cardId, readOnly = false, suggestions = [] }: { cardId: string; readOnly?: boolean; suggestions?: PlanUnitSuggestion[] }) {
  const { currentProfile } = useProfile();
  const director = !!currentProfile?.org?.projectAuthority;
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [planUnits, setPlanUnits] = useState<PlanUnit[]>([]);
  const [generalDueDate, setGeneralDueDate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [suggestionsApplied, setSuggestionsApplied] = useState(false);
  useEffect(() => setSuggestionsApplied(false), [suggestions]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [unitResponse, planResponse] = await Promise.all([fetch('/api/units', { cache: 'no-store' }), fetch(`/api/cards/${cardId}/project-plan`, { cache: 'no-store' })]);
      if (!planResponse.ok) throw new Error();
      const [unitData, planData] = await Promise.all([unitResponse.ok ? unitResponse.json() : [], planResponse.json()]);
      setUnits(Array.isArray(unitData) ? unitData.map((unit) => ({ code: unit.code, name: unit.name, type: unit.type })) : []);
      const plan = planData.plan;
      setPlanUnits((plan?.units ?? []).map((unit: any) => ({ unitCode: unit.unitCode, order: unit.order, plannedSize: unit.plannedSize ?? undefined, dueDate: unit.dueDate ?? undefined, source: unit.source })));
      setGeneralDueDate(plan?.generalDueDate ?? '');
      setConfirmed(Boolean(plan?.confirmed));
    } catch {
      toast.error('Não foi possível carregar o plano do projeto.');
    } finally { setLoading(false); }
  }, [cardId]);

  useEffect(() => { void load(); }, [load]);

  const save = async (confirm: boolean) => {
    setSaving(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/project-plan`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ generalDueDate: generalDueDate || null, units: planUnits.map((unit, index) => ({ ...unit, order: index + 1 })), confirm }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível salvar o plano.');
      setConfirmed(Boolean(body.confirmed));
      toast.success(confirm ? 'Plano confirmado.' : 'Rascunho do plano salvo.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Não foi possível salvar o plano.'); }
    finally { setSaving(false); }
  };

  const applySuggestions = () => {
    const alreadySelected = new Set(planUnits.map((unit) => unit.unitCode));
    const additions = suggestions.filter((suggestion) => !alreadySelected.has(suggestion.unitCode));
    if (additions.length === 0) return;
    setPlanUnits((current) => [...current, ...additions.map((suggestion, index) => ({ unitCode: suggestion.unitCode, order: current.length + index + 1, source: 'IA_SUGERIDO' as const }))]);
    setSuggestionsApplied(true);
  };

  if (loading) return <p className="text-xs text-fg-muted">Carregando plano do projeto…</p>;
  return (
    <section className="space-y-3 border-t border-border pt-5" aria-labelledby="project-plan-title">
      <div className="flex items-center justify-between gap-2">
        <div><h3 id="project-plan-title" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Plano de execução</h3><p className="mt-1 text-xs text-fg-muted">Defina as unidades participantes e a sequência de trabalho.</p></div>
        <span className={`rounded-full px-2 py-1 text-[11px] ${confirmed ? 'bg-success-subtle text-success-soft' : 'bg-surface-muted text-fg-muted'}`}>{confirmed ? 'Confirmado' : 'Rascunho'}</span>
      </div>
      <label className="block text-xs text-fg-muted">Prazo geral<DateInput value={generalDueDate} onChange={(event) => setGeneralDueDate(event.target.value)} disabled={readOnly || !director || saving || confirmed} className="mt-1" /></label>
      <div className="space-y-2">
        {planUnits.map((unit, index) => (
          <div key={`${unit.unitCode}-${index}`} className="grid gap-2 rounded-control border border-border p-3 sm:grid-cols-[minmax(0,1fr)_5rem_8rem_auto]">
            <Select aria-label={`Unidade da etapa ${index + 1}`} value={unit.unitCode} disabled={readOnly || !director || saving || confirmed} onChange={(event) => setPlanUnits((prev) => prev.map((item, i) => i === index ? { ...item, unitCode: event.target.value } : item))}>
              <option value="">Selecione uma unidade</option>{units.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
            </Select>
            <Input aria-label="Quantidade de pessoas" type="number" min={1} value={unit.plannedSize ?? ''} placeholder="Pessoas" disabled={readOnly || !director || saving || confirmed} onChange={(event) => setPlanUnits((prev) => prev.map((item, i) => i === index ? { ...item, plannedSize: event.target.value ? Number(event.target.value) : undefined } : item))} />
            <DateInput aria-label="Prazo da unidade" value={unit.dueDate ?? ''} disabled={readOnly || !director || saving || confirmed} onChange={(event) => setPlanUnits((prev) => prev.map((item, i) => i === index ? { ...item, dueDate: event.target.value || undefined } : item))} />
            <Button variant="ghost" size="sm" aria-label="Remover unidade" icon={Trash2} disabled={readOnly || !director || saving || confirmed} onClick={() => setPlanUnits((prev) => prev.filter((_, i) => i !== index))} />
          </div>
        ))}
      </div>
      {suggestions.length > 0 && !confirmed && <div className="space-y-2 rounded-control border border-primary/30 bg-primary-subtle/30 p-3" aria-label="Sugestões de unidades extraídas da proposta">
        <div><p className="text-xs font-semibold text-fg">Sugestões da IA a partir do PDF</p><p className="text-xs text-fg-muted">Somente unidades reconhecidas no sistema aparecem aqui. Confira a evidência antes de aplicar; nada será salvo até você salvar o rascunho.</p></div>
        <ul className="space-y-2">{suggestions.map((suggestion) => <li key={`${suggestion.unitCode}-${suggestion.order}`} className="rounded-control border border-border bg-surface p-2 text-xs">
          <p className="font-medium text-fg">{suggestion.order}. {suggestion.unitName}</p><p className="mt-1 text-fg-muted">Evidência no PDF: “{suggestion.evidence}”</p>
        </li>)}</ul>
        {!readOnly && director && <Button size="sm" variant="secondary" disabled={saving || suggestionsApplied || suggestions.every((item) => planUnits.some((unit) => unit.unitCode === item.unitCode))} onClick={applySuggestions}>{suggestionsApplied ? 'Sugestões adicionadas ao rascunho' : 'Adicionar sugestões ao rascunho'}</Button>}
      </div>}
      {!readOnly && director && !confirmed && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={Plus} disabled={saving} onClick={() => setPlanUnits((prev) => [...prev, { unitCode: '', order: prev.length + 1, source: 'MANUAL' }])}>Adicionar unidade</Button>
        <Button size="sm" variant="secondary" icon={Save} loading={saving} onClick={() => void save(false)}>Salvar rascunho</Button>
        <Button size="sm" icon={Check} loading={saving} onClick={() => void save(true)}>Confirmar plano</Button>
      </div>}
      {!director && <p className="text-xs text-fg-muted">A Diretoria de Projetos confirma o plano. Você pode consultar as unidades e os prazos.</p>}
    </section>
  );
}
