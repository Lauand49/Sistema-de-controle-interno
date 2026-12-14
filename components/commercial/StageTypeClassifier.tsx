'use client';

import React, { useEffect, useState } from 'react';
import { Check, Layers3 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { STAGE_TYPES, UNIQUE_STAGE_TYPES, suggestStageType, type StageType } from '@/lib/stage-type';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import type { Phase } from '@/types';

export function StageTypeClassifier({ phases, canEdit, onSaved }: { phases: Phase[]; canEdit: boolean; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, StageType>>(() => Object.fromEntries(phases.map((phase) => [phase.id, phase.stageType && phase.stageType !== 'NAO_CLASSIFICADA' ? phase.stageType : suggestStageType(phase.name)])));
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => setValues(Object.fromEntries(phases.map((phase) => [phase.id, phase.stageType && phase.stageType !== 'NAO_CLASSIFICADA' ? phase.stageType : suggestStageType(phase.name)]))), [phases]);
  const open = phases.filter((phase) => !phase.stageType || phase.stageType === 'NAO_CLASSIFICADA');
  if (!canEdit || phases.length === 0 || open.length === 0) return null;
  const classify = async (phase: Phase) => {
    const stageType = values[phase.id] ?? suggestStageType(phase.name);
    if (!window.confirm(`Classificar “${phase.name}” como “${COMMERCIAL_CONFIG.stageLabels[stageType]}”?`)) return;
    setSaving(phase.id);
    try {
      const res = await fetch(`/api/pipes/${phase.pipeId}/phases/${phase.id}/stage-type`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stageType, confirmed: true }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? data.message ?? 'Não foi possível classificar a etapa.');
      toast.success(`Etapa classificada como ${COMMERCIAL_CONFIG.stageLabels[stageType]}.`);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível classificar a etapa.');
    } finally { setSaving(null); }
  };
  const choices = STAGE_TYPES.filter((type) => type !== 'NAO_CLASSIFICADA');
  // Tipos únicos por funil: avisa antes de gravar quando outra etapa do funil já tem o tipo escolhido (o servidor valida de novo).
  const takenBy = (phase: Phase, type: StageType) => (UNIQUE_STAGE_TYPES.includes(type) ? phases.find((other) => other.id !== phase.id && other.pipeId === phase.pipeId && other.stageType === type) : undefined);
  return <section aria-label="Classificar etapas do funil" className="mx-6 my-4 rounded-card border border-border bg-surface p-4">
    <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg"><Layers3 className="h-4 w-4 text-primary" aria-hidden="true"/>Configure as etapas comerciais</div>
    <p className="mb-3 text-xs text-fg-muted">A sugestão usa o nome atual. Confirme ou escolha o tipo certo; os nomes e dados existentes não são alterados.</p>
    <ul className="space-y-3">{open.map((phase) => {
      const chosen = values[phase.id] ?? suggestStageType(phase.name);
      const taken = takenBy(phase, chosen);
      return <li key={phase.id} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <span className="min-w-40 flex-1 text-sm text-fg">{phase.name}</span>
      <Select aria-label={`Tipo comercial de ${phase.name}`} value={values[phase.id] ?? suggestStageType(phase.name)} onChange={(event) => setValues((prev) => ({ ...prev, [phase.id]: event.target.value as StageType }))}>
        {choices.map((type) => <option key={type} value={type}>{COMMERCIAL_CONFIG.stageLabels[type]}</option>)}
      </Select>
      <Button size="sm" icon={Check} loading={saving === phase.id} disabled={!!taken} onClick={() => void classify(phase)}>Confirmar tipo</Button>
      {taken && <p role="alert" className="basis-full text-xs text-danger-soft">Já existe outra etapa do tipo “{COMMERCIAL_CONFIG.stageLabels[chosen]}” neste funil (“{taken.name}”). Cada funil só pode ter uma.</p>}
    </li>;
    })}</ul>
  </section>;
}
