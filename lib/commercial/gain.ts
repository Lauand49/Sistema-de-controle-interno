import type { StageType } from '@/lib/stage-type';

interface GainInput {
  stageType: StageType | string | undefined;
  cancelledAt: Date | string | null | undefined;
  /** Tipos dos eventos comerciais do Card (CLOSED_WON etc.). */
  eventTypes: readonly string[];
}

/**
 * Ganho vigente: o Card está numa Etapa de ganho, não foi cancelado e tem o evento CLOSED_WON.
 * Reabrir tira o Card de GANHO, então uma reabertura posterior já deixa de ser vigente. Fonte única,
 * usada pela rota de anexo (autoriza o POST) e pela rota commercial (informa a interface).
 */
export function isGainCurrent({ stageType, cancelledAt, eventTypes }: GainInput): boolean {
  return stageType === 'GANHO' && !cancelledAt && eventTypes.includes('CLOSED_WON');
}

/** Card antigo em Ganho, sem fechamento registrado pelo fluxo comercial. */
export function isLegacyWon({ stageType, eventTypes }: Pick<GainInput, 'stageType' | 'eventTypes'>): boolean {
  return stageType === 'GANHO' && !eventTypes.includes('CLOSED_WON');
}
