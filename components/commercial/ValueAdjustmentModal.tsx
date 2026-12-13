'use client';
import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { isPositiveMoney, normalizeMoneyInput } from '@/lib/commercial/money';
import { MONEY_INPUT_HINT } from '@/lib/commercial/value-divergence';

/** Ajuste_de_Valor de um Card fechado (R10.6, R10.11): justificativa obrigatória; o servidor valida e registra. */
export function ValueAdjustmentModal({ cardId, onClose, onSaved }: { cardId: string; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [newValue, setNewValue] = useState('');
  const [justification, setJustification] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setError('');
    const value = normalizeMoneyInput(newValue);
    if (!value || !isPositiveMoney(value)) { setError('Informe um valor em reais válido, como 1.234,56.'); return; }
    if (!justification.trim()) { setError('Informe a justificativa do ajuste de valor.'); return; }
    setSaving(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/value-adjustment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value, justification: justification.trim() }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? result.message ?? 'Não foi possível salvar o ajuste de valor.');
      await onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o ajuste de valor.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Ajustar valor negociado" onClose={() => !saving && onClose()} closeOnBackdrop={false} footer={<><Button variant="ghost" onClick={onClose} disabled={saving}>Voltar</Button><Button variant="primary" loading={saving} onClick={() => void submit()}>Salvar ajuste</Button></>}>
      <div className="space-y-4">
        <label className="block space-y-1 text-sm text-fg">Novo valor em reais (ex.: 1.234,56)<Input inputMode="decimal" value={newValue} onChange={(event) => setNewValue(event.target.value)} placeholder="R$ 0,00" /></label>
        <p className="text-xs text-fg-muted">{MONEY_INPUT_HINT}</p>
        <label className="block space-y-1 text-sm text-fg">Justificativa obrigatória<Textarea value={justification} onChange={(event) => setJustification(event.target.value)} maxLength={1000} /></label>
        {error && <p role="alert" className="rounded-control border border-danger/40 bg-danger-subtle p-3 text-sm text-danger-soft">{error}</p>}
      </div>
    </Modal>
  );
}
