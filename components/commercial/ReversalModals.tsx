'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import type { Phase } from '@/types';
import { UNCLASSIFIED_TARGET_STAGE, isUnclassifiedTargetBlocked } from '@/lib/stage-type';

export const REVERSAL_JUSTIFICATION_MAX = 1000;
const FALLBACK_ERROR = 'Não foi possível salvar a ação comercial.';

export type ReversalMode = 'reopen' | 'cancel';

/**
 * Reabertura e Cancelamento comercial de um Card ganho (R12). Só coleta a justificativa e a Etapa de destino;
 * a rota é a autoridade (permissão, projeto reversível, destino classificado).
 */
export function ReversalModals({ mode, cardId, phases, stageType, unitCode, canClassify, defaultPhaseId, onClose, onDone }: {
  mode: ReversalMode;
  cardId: string;
  phases: Phase[];
  stageType?: string;
  unitCode?: string | null;
  canClassify?: boolean;
  /** Etapa de destino pré-selecionada (ex.: a coluna onde o Card foi solto); só vale se for um destino permitido. */
  defaultPhaseId?: string;
  onClose: () => void;
  /** Chamado depois do sucesso; quem usa recarrega os dados do Card. */
  onDone: () => void | Promise<void>;
}) {
  const [targetPhaseId, setTargetPhaseId] = useState(() => {
    const preset = phases.find((phase) => phase.id === defaultPhaseId);
    const allowed = preset && !preset.isFinal && preset.stageType !== 'GANHO' && preset.stageType !== 'PERDIDO' && !isUnclassifiedTargetBlocked({ stageType }, preset, unitCode);
    return allowed ? preset.id : '';
  });
  const [justification, setJustification] = useState('');
  const [error, setError] = useState('');
  const [serverCode, setServerCode] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [serverCanClassify, setServerCanClassify] = useState(false);
  const [saving, setSaving] = useState(false);

  // Destinos abertos, anteriores ao Ganho; no fluxo comercial, Etapa sem classificação fica desabilitada (D-65, D-66).
  const targets = phases.filter((phase) => !phase.isFinal && phase.stageType !== 'GANHO' && phase.stageType !== 'PERDIDO');
  const isBlockedTarget = (phase: Phase) => isUnclassifiedTargetBlocked({ stageType }, phase, unitCode);

  const submit = async () => {
    setError(''); setServerCode(null); setProjectId(null); setServerCanClassify(false);
    const text = justification.trim();
    if (mode === 'reopen' && !targetPhaseId) { setError('Escolha a Etapa para reabrir o Card.'); return; }
    if (!text) { setError('Informe a justificativa.'); return; }
    if (text.length > REVERSAL_JUSTIFICATION_MAX) { setError(`A justificativa pode ter no máximo ${REVERSAL_JUSTIFICATION_MAX} caracteres.`); return; }
    setSaving(true);
    try {
      const body = mode === 'reopen' ? { targetPhaseId, justification: text } : { justification: text };
      const response = await fetch(`/api/cards/${cardId}/${mode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = typeof result.code === 'string' ? result.code : null;
        setServerCode(code);
        setServerCanClassify(code === UNCLASSIFIED_TARGET_STAGE && result.canClassify === true);
        const id = result.projectId ?? result.project?.id;
        setProjectId(typeof id === 'string' && id ? id : null);
        setError(code === 'LEGACY_WON_CARD'
          ? 'Este Card antigo em Ganho não tem fechamento comercial registrado e não pode ser reaberto nem cancelado por aqui.'
          : result.error ?? result.message ?? FALLBACK_ERROR);
        return;
      }
      await onDone();
    } catch {
      setError(FALLBACK_ERROR);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={mode === 'reopen' ? 'Reabrir o Card' : 'Cancelar fechamento comercial'}
      onClose={() => !saving && onClose()}
      closeOnBackdrop={false}
      footer={<><Button variant="ghost" onClick={onClose} disabled={saving}>Voltar</Button><Button variant={mode === 'cancel' ? 'danger' : 'primary'} loading={saving} onClick={() => void submit()}>{mode === 'reopen' ? 'Reabrir Card' : 'Confirmar cancelamento'}</Button></>}
    >
      <div className="space-y-4">
        {mode === 'reopen' && (
          <label className="block space-y-1 text-sm text-fg">Etapa para reabrir
            <Select value={targetPhaseId} onChange={(event) => setTargetPhaseId(event.target.value)}>
              <option value="">Selecione</option>
              {targets.map((phase) => <option key={phase.id} value={phase.id} disabled={isBlockedTarget(phase)}>{phase.name}{isBlockedTarget(phase) ? ' (sem classificação)' : ''}</option>)}
            </Select>
            {targets.some(isBlockedTarget) && <span className="block text-xs text-fg-muted">Etapas sem classificação não podem receber Cards do fluxo comercial. {canClassify ? 'Classifique-as no funil para usá-las.' : 'Peça a quem gerencia o funil de vendas para classificá-las.'}</span>}
          </label>
        )}
        <label className="block space-y-1 text-sm text-fg">Justificativa obrigatória
          <Textarea value={justification} onChange={(event) => setJustification(event.target.value)} maxLength={REVERSAL_JUSTIFICATION_MAX} />
        </label>
        {error && (
          <p role="alert" className="rounded-control border border-danger/40 bg-danger-subtle p-3 text-sm text-danger-soft">
            {error}
            {serverCode === 'PROJECT_NOT_REVERSIBLE' && <> Cancele a execução na tela do projeto. <Link href={projectId ? `/projetos/${projectId}` : '/projetos'} className="font-medium underline" onClick={onClose}>Abrir o projeto</Link></>}
            {serverCanClassify && <> <Link href="/pipe" className="font-medium underline" onClick={onClose}>Ir para a configuração do funil</Link></>}
          </p>
        )}
      </div>
    </Modal>
  );
}
