'use client';
import { useCallback, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { parsePanelQuery, serializePanelQuery, type PanelQuery, type PanelView, type RangeParams } from '@/lib/paineis/params';

export interface UsePanelQuery {
  /** `null` quando a URL tem parâmetro inválido (veja `error`). */
  query: PanelQuery | null;
  error: string | null;
  /** URL da API da visão com a mesma query string da página; `null` se a URL for inválida. */
  apiUrl: string | null;
  setRange: (range: RangeParams) => void;
  /** Link da página sem nenhum filtro. */
  clearHref: string;
}

/**
 * Lê o recorte (período e filtros) da URL da página. Os filtros moram na URL: compartilhar o link repete a
 * consulta. Exige `<Suspense>` acima (usa `useSearchParams`).
 */
export function usePanelQuery(view: PanelView): UsePanelQuery {
  const router = useRouter();
  const pathname = usePathname() ?? '/paineis';
  const searchParams = useSearchParams();
  const raw = searchParams?.toString() ?? '';
  const parsed = useMemo(() => parsePanelQuery(view, new URLSearchParams(raw)), [view, raw]);
  const setRange = useCallback(
    (range: RangeParams) => {
      if (!parsed.ok) return;
      const next = { ...parsed.query, range } as PanelQuery;
      const qs = serializePanelQuery(next).toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [parsed, pathname, router],
  );
  return {
    query: parsed.ok ? parsed.query : null,
    error: parsed.ok ? null : parsed.message,
    apiUrl: parsed.ok ? `/api/paineis/${view}${raw ? `?${raw}` : ''}` : null,
    setRange,
    clearHref: pathname,
  };
}
