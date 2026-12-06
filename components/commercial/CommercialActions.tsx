'use client';

import React, { useEffect, useState } from 'react';
import { RotateCcw, Ban, History, PencilLine } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import type { Phase } from '@/types';
import { normalizeMoneyInput } from '@/lib/commercial/money';

type EventRow = { id: string; type: string; occurredAt: string; actorName: string; fromPhase: string | null; toPhase: string | null; valueBefore: string | null; valueAfter: string | null; justification: string | null };
type CommercialData = { events: EventRow[]; valueHistory: { original: { value: string } | null; current: string | null; entries: EventRow[] }; cancelled: boolean; legacyWon: boolean };

const money = (value: string | null) => value === null ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
const eventName: Record<string, string> = { RP_CONCLUDED: 'Proposta concluída', CLOSED_WON: 'Fechamento comercial', REOPENED: 'Reabertura', CANCELLED: 'Cancelamento comercial', LOST: 'Perda', VALUE_ADJUSTED: 'Valor ajustado', PLAN_CONFIRMED: 'Plano confirmado', MEETING_HIDDEN: 'Reunião ocultada' };

export function CommercialActions({ cardId, phases, stageType, canEdit, onChanged }: { cardId: string; phases: Phase[]; stageType?: string; canEdit: boolean; onChanged: () => void }) {
  const [data, setData] = useState<CommercialData | null>(null);
  const [dialog, setDialog] = useState<'reopen' | 'cancel' | 'adjust' | null>(null);
  const [targetPhaseId, setTargetPhaseId] = useState('');
  const [justification, setJustification] = useState('');
  const [newValue, setNewValue] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const load = async () => {
    const response = await fetch(`/api/cards/${cardId}/commercial`, { cache: 'no-store' });
    if (response.ok) setData(await response.json());
  };
  useEffect(() => { void load(); }, [cardId]);
  const hasClose = data?.events.some((event) => event.type === 'CLOSED_WON');
  const targets = phases.filter((phase) => !phase.isFinal && phase.stageType !== 'GANHO' && phase.stageType !== 'PERDIDO');
  const submit = async () => {
    setSaving(true); setError('');
    try {
      const path = dialog === 'reopen' ? 'reopen' : dialog === 'cancel' ? 'cancel' : 'value-adjustment';
      const normalizedValue = dialog === 'adjust' ? normalizeMoneyInput(newValue) : null;
      if (dialog === 'adjust' && (!normalizedValue || Number(normalizedValue) <= 0)) throw new Error('Informe um valor em reais válido, como 1.234,56.');
      const body = dialog === 'reopen' ? { targetPhaseId, justification } : dialog === 'adjust' ? { value: normalizedValue, justification } : { justification };
      const response = await fetch(`/api/cards/${cardId}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? result.message ?? 'Não foi possível salvar a ação comercial.');
      setDialog(null); setJustification(''); setNewValue(''); await load(); onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a ação comercial.'); }
    finally { setSaving(false); }
  };
  const open = (next: typeof dialog) => { setError(''); setJustification(''); setDialog(next); };
  if (!data || (!data.events.length && stageType !== 'GANHO')) return null;
  return <section className="space-y-3 border-t border-border pt-5" aria-label="Histórico comercial">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-muted"><History className="h-4 w-4" aria-hidden="true"/>Histórico comercial</h3>{data.cancelled && <span className="rounded-full bg-warning-subtle px-2 py-1 text-xs text-warning-soft">Cancelado</span>}</div>
    {data.valueHistory.original && <p className="text-xs text-fg-muted">Valor original da proposta: <strong className="text-fg">{money(data.valueHistory.original.value)}</strong> · valor final atual: <strong className="text-fg">{money(data.valueHistory.current)}</strong></p>}
    <ol className="max-h-56 space-y-2 overflow-y-auto">{data.events.map((event) => <li key={event.id} className="rounded-control border border-border bg-surface-sunken/30 p-3 text-xs">
      <div className="flex flex-wrap justify-between gap-2"><strong className="text-fg">{eventName[event.type] ?? event.type}</strong><time className="text-fg-muted">{new Date(event.occurredAt).toLocaleString('pt-BR')}</time></div>
      <p className="mt-1 text-fg-muted">{event.actorName}{event.fromPhase || event.toPhase ? ` · ${event.fromPhase ?? '—'} → ${event.toPhase ?? '—'}` : ''}</p>
      {(event.valueBefore || event.valueAfter) && <p className="mt-1 text-fg-muted">{money(event.valueBefore)} → {money(event.valueAfter)}</p>}
      {event.justification && <p className="mt-1 text-fg-muted">Justificativa: {event.justification}</p>}
    </li>)}</ol>
    {canEdit && hasClose && stageType === 'GANHO' && <div className="flex flex-wrap gap-2">
      {!data.cancelled && <Button size="sm" variant="secondary" icon={PencilLine} onClick={() => open('adjust')}>Ajustar valor</Button>}
      <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => open('reopen')}>{data.cancelled ? 'Reabrir cancelamento' : 'Reabrir'}</Button>
      {!data.cancelled && <Button size="sm" variant="danger-ghost" icon={Ban} onClick={() => open('cancel')}>Cancelar fechamento</Button>}
    </div>}
    {dialog && <Modal title={dialog === 'reopen' ? 'Reabrir o Card' : dialog === 'cancel' ? 'Cancelar fechamento comercial' : 'Ajustar valor negociado'} onClose={() => !saving && setDialog(null)} closeOnBackdrop={false} footer={<><Button variant="ghost" onClick={() => setDialog(null)} disabled={saving}>Voltar</Button><Button variant={dialog === 'cancel' ? 'danger' : 'primary'} loading={saving} onClick={() => void submit()}>{dialog === 'reopen' ? 'Reabrir Card' : dialog === 'cancel' ? 'Confirmar cancelamento' : 'Salvar ajuste'}</Button></>}>
      <div className="space-y-4">
        {dialog === 'reopen' && <label className="block space-y-1 text-sm text-fg">Etapa para reabrir<Select value={targetPhaseId} onChange={(event) => setTargetPhaseId(event.target.value)}><option value="">Selecione</option>{targets.map((phase) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}</Select></label>}
        {dialog === 'adjust' && <label className="block space-y-1 text-sm text-fg">Novo valor em reais (ex.: 1.234,56)<Input inputMode="decimal" value={newValue} onChange={(event) => setNewValue(event.target.value)} placeholder="R$ 0,00"/></label>}
        <label className="block space-y-1 text-sm text-fg">Justificativa obrigatória<Textarea value={justification} onChange={(event) => setJustification(event.target.value)} maxLength={1000} /></label>
        {error && <p role="alert" className="rounded-control border border-danger/40 bg-danger-subtle p-3 text-sm text-danger-soft">{error}{error.includes('execução') ? ' Cancele a execução na tela do projeto.' : ''}</p>}
      </div>
    </Modal>}
  </section>;
}
