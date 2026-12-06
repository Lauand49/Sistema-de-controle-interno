import { inWindow, type PeriodWindow } from './period';

export interface CommercialEventFact {
  cardId: string;
  type: string;
  occurredAt: Date;
}

export interface CommercialCurrentCardFact {
  id: string;
  stageType: string;
  cancelledAt: Date | null;
}

export interface CommercialMetrics {
  wins: number;
  reopened: number;
  cancelled: number;
  lost: number;
  proposalsCompleted: number;
  proposalsOpenNow: number;
}

/** Indicadores comerciais usam eventos imutáveis e a etapa atual; nunca leem valores monetários. */
export function calculateCommercialMetrics(input: {
  events: readonly CommercialEventFact[];
  cards: readonly CommercialCurrentCardFact[];
  period: PeriodWindow;
}): CommercialMetrics {
  const byCard = new Map<string, CommercialEventFact[]>();
  for (const event of input.events) {
    const events = byCard.get(event.cardId) ?? [];
    events.push(event);
    byCard.set(event.cardId, events);
  }
  const current = new Map(input.cards.map((card) => [card.id, card]));
  const wins = [...current.values()].filter((card) => {
    if (card.stageType !== 'GANHO' || card.cancelledAt) return false;
    const closes = (byCard.get(card.id) ?? []).filter((event) => event.type === 'CLOSED_WON').sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    return closes.length > 0 && inWindow(closes[0].occurredAt, input.period);
  }).length;
  const lost = [...current.values()].filter((card) => {
    if (card.stageType !== 'PERDIDO') return false;
    const losses = (byCard.get(card.id) ?? []).filter((event) => event.type === 'LOST').sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
    return losses.length > 0 && inWindow(losses[0].occurredAt, input.period);
  }).length;
  const firstPerCard = (type: string) => {
    let count = 0;
    for (const events of byCard.values()) {
      const first = events.filter((event) => event.type === type).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())[0];
      if (first && inWindow(first.occurredAt, input.period)) count++;
    }
    return count;
  };
  const inPeriod = (type: string) => input.events.filter((event) => event.type === type && inWindow(event.occurredAt, input.period)).length;
  return {
    wins,
    reopened: inPeriod('REOPENED'),
    cancelled: inPeriod('CANCELLED'),
    lost,
    proposalsCompleted: firstPerCard('RP_CONCLUDED'),
    proposalsOpenNow: [...current.values()].filter((card) => card.stageType === 'RP').length,
  };
}
