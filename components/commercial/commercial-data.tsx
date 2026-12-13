'use client';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { CommercialHistoryEvent } from '@/components/commercial/CommercialHistory';

/** Resposta de `GET /api/cards/[id]/commercial` usada pela interface. */
export type CommercialData = {
  events: CommercialHistoryEvent[];
  valueHistory: { original: { value: string } | null; current: string | null; entries: CommercialHistoryEvent[] };
  cancelled: boolean;
  legacyWon: boolean;
  /** Ganho vigente segundo o servidor; false para Card legado, cancelado ou fora de GANHO. */
  wonActive?: boolean;
  pricingFinalPrice?: string | null;
  unitCode?: string | null;
  canClassify?: boolean;
};

export const COMMERCIAL_LOAD_ERROR = 'Não foi possível carregar o histórico comercial do Card.';

export type CommercialResource = {
  cardId: string;
  /** `loading` só antes da primeira resposta; recarregar depois mantém os dados anteriores (sem piscar). */
  status: 'loading' | 'ready' | 'error';
  data: CommercialData | null;
  /** Mensagem da última tentativa que falhou; pode coexistir com dados antigos. */
  error: string | null;
  /** Busca de novo; chamar depois de cada ação que muda o fechamento, o valor, o plano, a versão do PDF ou as reuniões. */
  refetch: () => Promise<void>;
};

type State = { cardId: string; status: CommercialResource['status']; data: CommercialData | null; error: string | null };

/**
 * Uma única consulta a `GET /api/cards/[id]/commercial` por Card, compartilhada pelo detalhe, pelo histórico,
 * pelos botões de ação e pelo editor do plano. `refreshKey` dispara nova busca quando o Card muda.
 */
export function useCommercialResource(cardId: string, refreshKey = ''): CommercialResource {
  const [state, setState] = useState<State>({ cardId, status: 'loading', data: null, error: null });
  const sequence = useRef(0);
  const first = useRef(true);
  const load = useCallback(async () => {
    const mine = ++sequence.current;
    try {
      const response = await fetch(`/api/cards/${cardId}/commercial`, { cache: 'no-store' });
      if (!response.ok) throw new Error(COMMERCIAL_LOAD_ERROR);
      const body = (await response.json()) as CommercialData;
      if (mine === sequence.current) setState({ cardId, status: 'ready', data: body, error: null });
    } catch {
      if (mine === sequence.current) setState((prev) => (prev.cardId === cardId && prev.data ? { ...prev, status: 'ready', error: COMMERCIAL_LOAD_ERROR } : { cardId, status: 'error', data: null, error: COMMERCIAL_LOAD_ERROR }));
    }
  }, [cardId]);
  useEffect(() => {
    setState({ cardId, status: 'loading', data: null, error: null });
    void load();
    return () => { sequence.current += 1; };
  }, [cardId, load]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    void load();
    // `load` muda com o Card; o efeito acima já cuida dessa troca.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);
  return useMemo<CommercialResource>(() => (
    state.cardId === cardId ? { ...state, refetch: load } : { cardId, status: 'loading', data: null, error: null, refetch: load }
  ), [state, cardId, load]);
}

const CommercialDataContext = createContext<CommercialResource | null>(null);

/** Publica um recurso já criado (por exemplo, pelo detalhe do Card) para os componentes filhos. */
export function CommercialDataProvider({ resource, children }: { resource: CommercialResource; children: React.ReactNode }) {
  return <CommercialDataContext.Provider value={resource}>{children}</CommercialDataContext.Provider>;
}

function OwnCommercialData({ cardId, children }: { cardId: string; children: React.ReactNode }) {
  const resource = useCommercialResource(cardId);
  return <CommercialDataContext.Provider value={resource}>{children}</CommercialDataContext.Provider>;
}

/** Reaproveita o recurso do detalhe quando existe para o mesmo Card; fora dele (ex.: Kanban), cria o seu. */
export function CommercialDataBoundary({ cardId, children }: { cardId: string; children: React.ReactNode }) {
  const parent = useContext(CommercialDataContext);
  if (parent && parent.cardId === cardId) return <>{children}</>;
  return <OwnCommercialData cardId={cardId}>{children}</OwnCommercialData>;
}

export function useCommercialData(): CommercialResource {
  const resource = useContext(CommercialDataContext);
  if (!resource) throw new Error('useCommercialData deve ser usado dentro de CommercialDataBoundary.');
  return resource;
}
