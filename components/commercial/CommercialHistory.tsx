'use client';

import React from 'react';
import { formatMoneyBRL, normalizeMoneyInput, parseCanonicalMoney } from '@/lib/commercial/money';
import type { CommercialEventDTO, CommercialEventType } from '@/lib/commercial/types';

/** Rótulos de apresentação dos eventos comerciais; não fixam nomes de Etapa. */
export const COMMERCIAL_EVENT_LABELS: Record<CommercialEventType, string> = {
  RP_CONCLUDED: 'Proposta concluída',
  PLAN_CONFIRMED: 'Plano confirmado',
  CLOSED_WON: 'Fechamento comercial',
  LOST: 'Perda',
  VALUE_ADJUSTED: 'Valor ajustado',
  REOPENED: 'Reabertura',
  CANCELLED: 'Cancelamento comercial',
  MEETING_HIDDEN: 'Reunião ocultada',
};

const TIME_ZONE = 'America/Sao_Paulo';
const dateTime = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('pt-BR', { timeZone: TIME_ZONE });
};
const money = (value: string | null): string => {
  const normalized = value ? normalizeMoneyInput(value) : null;
  const cents = normalized ? parseCanonicalMoney(normalized) : null;
  return cents === null ? '—' : formatMoneyBRL(cents);
};

/** Evento comercial como veio de `GET /api/cards/[id]/commercial`; `meeting` só existe em MEETING_HIDDEN. */
export type CommercialHistoryEvent = Omit<CommercialEventDTO, 'type'> & { type: string };

/**
 * Histórico comercial do Card (R12.14, R14.3): eventos em ordem cronológica, separados dos comentários.
 * Só exibe; nunca cria eventos (Card legado em Ganho não ganha eventos retroativos).
 */
export function CommercialHistory({ events, cancelled = false, legacyWon = false }: { events: CommercialHistoryEvent[]; cancelled?: boolean; legacyWon?: boolean }) {
  const ordered = [...events].sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
  return (
    <div className="space-y-2" data-testid="commercial-history">
      {(cancelled || legacyWon) && (
        <div className="flex flex-wrap gap-2">
          {cancelled && <span className="rounded-full bg-warning-subtle px-2 py-1 text-xs text-warning-soft">Card cancelado</span>}
          {legacyWon && <span className="rounded-full bg-surface-sunken px-2 py-1 text-xs text-fg-muted" title="Card em Ganho anterior ao fluxo comercial; sem eventos comerciais registrados.">Card legado</span>}
        </div>
      )}
      {ordered.length === 0 ? (
        <p className="text-xs text-fg-muted">{legacyWon ? 'Card antigo em Ganho, sem eventos comerciais registrados.' : 'Nenhum evento comercial registrado.'}</p>
      ) : (
        <ol className="max-h-56 space-y-2 overflow-y-auto" aria-label="Eventos comerciais">
          {ordered.map((event) => (
            <li key={event.id} className="rounded-control border border-border bg-surface-sunken/30 p-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <strong className="text-fg">{COMMERCIAL_EVENT_LABELS[event.type as CommercialEventType] ?? event.type}</strong>
                <time className="text-fg-muted" dateTime={event.occurredAt}>{dateTime(event.occurredAt)}</time>
              </div>
              <p className="mt-1 text-fg-muted">{event.actorName}{event.fromPhase || event.toPhase ? ` · ${event.fromPhase ?? '—'} → ${event.toPhase ?? '—'}` : ''}</p>
              {(event.valueBefore || event.valueAfter) && <p className="mt-1 text-fg-muted">{money(event.valueBefore)} → {money(event.valueAfter)}</p>}
              {event.justification && <p className="mt-1 text-fg-muted">Justificativa: {event.justification}</p>}
              {event.type === 'MEETING_HIDDEN' && event.meeting && (
                <p className="mt-1 text-fg-muted">
                  Reunião {event.meeting.type === 'RD' ? 'de diagnóstico (RD)' : 'de proposta (RP)'} · marcada: {dateTime(event.meeting.scheduledAt)} · realizada: {dateTime(event.meeting.heldAt)} · {event.meeting.hadDocument ? 'tinha documento' : 'sem documento'}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
