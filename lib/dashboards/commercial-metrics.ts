import { inWindow, type PeriodWindow } from './period';

/**
 * Indicadores comerciais do painel de Negócios (Req. 15). Puro: recebe linhas já agregadas pelo banco
 * (`commercial-repository.ts`) e aplica o período. Nunca lê valores monetários nem campos de Cards.
 *
 * Elegibilidade (Req. 15.14, D-26, D-45): só entra linha de um Card que tem o Evento_Comercial
 * correspondente. Card sem evento (dados de teste) e Card_Legado_em_Ganho (em GANHO sem `CLOSED_WON`)
 * não geram linha e, portanto, nunca contam.
 */

/** `CLOSED_WON` de um Card que está em Ganho_Vigente agora (em GANHO, não cancelado). */
export interface CommercialClosingRow {
  cardId: string;
  occurredAt: Date;
}

/** `LOST` de um Card que está em PERDIDO agora. */
export interface CommercialLossRow {
  cardId: string;
  occurredAt: Date;
}

/** `RP_CONCLUDED`. `toStageType` é o tipo da Etapa de destino (null quando não se sabe). */
export interface CommercialProposalRow {
  cardId: string;
  occurredAt: Date;
  toStageType?: string | null;
}

/** Reaberturas e Cancelamentos agrupados por tipo e data; `count` é o tamanho do grupo (padrão 1). */
export interface CommercialReversalRow {
  type: 'REOPENED' | 'CANCELLED';
  occurredAt: Date;
  count?: number;
}

export interface CommercialAggregateRows {
  closings: readonly CommercialClosingRow[];
  losses: readonly CommercialLossRow[];
  proposals: readonly CommercialProposalRow[];
  reversals: readonly CommercialReversalRow[];
  /** Cards em Etapa RP agora (foto atual, sem período). */
  proposalsOpenNow: number;
}

export interface CommercialMetrics {
  /** Ganho_Vigente com Primeiro_Fechamento no período, uma vez por Card. */
  wins: number;
  /** Reaberturas na data do evento (tipo separado de cancelamentos). */
  reopened: number;
  /** Cancelamentos comerciais na data do evento. */
  cancelled: number;
  /** Em PERDIDO agora, com o evento de perda mais recente no período. */
  lost: number;
  /** Primeira conclusão da RP no período, exceto saída para PERDIDO. */
  proposalsCompleted: number;
  /** Foto atual: Cards na RP agora. */
  proposalsOpenNow: number;
}

/** Nome usado no design (`CommercialCounts`). */
export type CommercialCounts = CommercialMetrics;

export const LOST_STAGE_TYPE = 'PERDIDO';

/** Uma data por Card: a mais antiga (`earliest`) ou a mais recente (`latest`) entre as linhas dele. */
export function pickInstantByCard(
  rows: readonly { cardId: string; occurredAt: Date }[],
  pick: 'earliest' | 'latest',
): Map<string, Date> {
  const chosen = new Map<string, number>();
  for (const row of rows) {
    const t = row.occurredAt.getTime();
    const current = chosen.get(row.cardId);
    if (current === undefined || (pick === 'earliest' ? t < current : t > current)) chosen.set(row.cardId, t);
  }
  return new Map(Array.from(chosen, ([cardId, t]) => [cardId, new Date(t)]));
}

/** Conta Cards cuja data escolhida (a mais antiga ou a mais recente) cai no período. */
function countCardsByPick(
  rows: readonly { cardId: string; occurredAt: Date }[],
  pick: 'earliest' | 'latest',
  period: PeriodWindow,
): number {
  let count = 0;
  for (const instant of pickInstantByCard(rows, pick).values()) if (inWindow(instant, period)) count++;
  return count;
}

export function calculateCommercialMetrics(input: { rows: CommercialAggregateRows; period: PeriodWindow }): CommercialMetrics {
  const { rows, period } = input;
  let reopened = 0;
  let cancelled = 0;
  for (const row of rows.reversals) {
    if (!inWindow(row.occurredAt, period)) continue;
    const n = row.count ?? 1;
    if (row.type === 'REOPENED') reopened += n;
    else if (row.type === 'CANCELLED') cancelled += n;
  }
  return {
    // Fechar de novo depois de reabrir não duplica: vale o fechamento mais antigo do Card.
    wins: countCardsByPick(rows.closings, 'earliest', period),
    reopened,
    cancelled,
    // Perdido de novo depois de reabrir: vale a perda mais recente.
    lost: countCardsByPick(rows.losses, 'latest', period),
    // A saída da RP para PERDIDO não é proposta concluída.
    proposalsCompleted: countCardsByPick(
      rows.proposals.filter((row) => row.toStageType !== LOST_STAGE_TYPE),
      'earliest',
      period,
    ),
    proposalsOpenNow: rows.proposalsOpenNow,
  };
}
