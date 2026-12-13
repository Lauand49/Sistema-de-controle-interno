'use client';
import React, { useState } from 'react';
import { RotateCcw, Ban, History, PencilLine } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { Phase } from '@/types';
import { PricingDivergenceNotice } from '@/components/commercial/PricingDivergenceNotice';
import { ValueComparison } from '@/components/commercial/ValueComparison';
import { CommercialHistory } from '@/components/commercial/CommercialHistory';
import { ReversalModals } from '@/components/commercial/ReversalModals';
import { ValueAdjustmentModal } from '@/components/commercial/ValueAdjustmentModal';
import { CommercialDataBoundary, useCommercialData } from '@/components/commercial/commercial-data';

interface CommercialActionsProps { cardId: string; phases: Phase[]; stageType?: string; canEdit: boolean; onChanged: () => void }

/**
 * Histórico comercial e ações de fechamento (Ajustar valor, Reabrir, Cancelar). Lê os dados do recurso compartilhado
 * do Card (uma consulta por Card) e o recarrega depois de cada ação. Enquanto os dados não chegam não oferece ação alguma.
 */
export function CommercialActions(props: CommercialActionsProps) {
  return <CommercialDataBoundary cardId={props.cardId}><CommercialActionsContent {...props} /></CommercialDataBoundary>;
}

function CommercialActionsContent({ cardId, phases, stageType, canEdit, onChanged }: CommercialActionsProps) {
  const { status, data, error, refetch } = useCommercialData();
  const [dialog, setDialog] = useState<'reopen' | 'cancel' | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  if (status === 'loading') return <p role="status" className="border-t border-border pt-5 text-xs text-fg-muted">Carregando histórico comercial…</p>;
  if (!data) return (
    <section className="space-y-2 border-t border-border pt-5" aria-label="Histórico comercial">
      <p role="alert" className="text-sm text-danger-soft">{error ?? 'Não foi possível carregar o histórico comercial do Card.'}</p>
      <Button size="sm" variant="secondary" onClick={() => void refetch()}>Tentar novamente</Button>
    </section>
  );
  const hasClose = data.events.some((event) => event.type === 'CLOSED_WON');
  if (!data.events.length && stageType !== 'GANHO') return null;
  // Só o ganho vigente (fechamento registrado, em GANHO) oferece ações; Card legado em Ganho e Card fora de GANHO só mostram o histórico.
  const canAct = canEdit && hasClose && stageType === 'GANHO' && !data.legacyWon;
  const done = async () => { setDialog(null); setAdjusting(false); await refetch(); onChanged(); };
  return <section className="space-y-3 border-t border-border pt-5" aria-label="Histórico comercial">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-muted"><History className="h-4 w-4" aria-hidden="true" />Histórico comercial</h3></div>
    {error && <p role="alert" className="text-xs text-danger-soft">{error} Os dados exibidos podem estar desatualizados. <button type="button" className="font-medium underline" onClick={() => void refetch()}>Tentar novamente</button></p>}
    {data.valueHistory.original && <ValueComparison original={data.valueHistory.original.value} final={data.valueHistory.current} />}
    {data.valueHistory.original && <PricingDivergenceNotice confirmedValue={data.valueHistory.original.value} pricingFinalPrice={data.pricingFinalPrice} />}
    <CommercialHistory events={data.events} cancelled={data.cancelled} legacyWon={data.legacyWon} />
    {canAct && <div className="flex flex-wrap gap-2">
      {!data.cancelled && <Button size="sm" variant="secondary" icon={PencilLine} onClick={() => setAdjusting(true)}>Ajustar valor</Button>}
      <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => setDialog('reopen')}>{data.cancelled ? 'Reabrir cancelamento' : 'Reabrir'}</Button>
      {!data.cancelled && <Button size="sm" variant="danger-ghost" icon={Ban} onClick={() => setDialog('cancel')}>Cancelar fechamento</Button>}
    </div>}
    {adjusting && <ValueAdjustmentModal cardId={cardId} onClose={() => setAdjusting(false)} onSaved={done} />}
    {dialog && <ReversalModals mode={dialog} cardId={cardId} phases={phases} stageType={stageType} unitCode={data.unitCode} canClassify={data.canClassify} onClose={() => setDialog(null)} onDone={done} />}
  </section>;
}
