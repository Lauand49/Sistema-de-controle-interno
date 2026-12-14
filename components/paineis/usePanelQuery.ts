'use client';
import { useCallback, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { parseDrill, serializeDrill, type ProjetosDrill } from '@/lib/paineis/drill';
import { parsePanelQuery, serializePanelQuery, type PanelQuery, type PanelView, type RangeParams } from '@/lib/paineis/params';
import { dataQuery, withRange } from '@/lib/paineis/query-edit';
export interface NavigateOptions {
  /** Seleção de gráfico da Visão Projetos (`ver`); ausente = sem seleção. */
  ver?: ProjetosDrill | null;
  /** `push` (padrão para abrir/fechar uma lista, o "Voltar" fecha) ou `replace` (filtros e período). */
  mode?: 'push' | 'replace';
}
export interface UsePanelQuery {
  /** `null` quando a URL tem parâmetro inválido (veja `error`). */
  query: PanelQuery | null;
  error: string | null;
  /** URL da API da visão com a consulta SEM a seleção de gráfico: abrir uma lista não recarrega a página. */
  dataUrl: string | null;
  /** Compatível com o nome antigo. */
  apiUrl: string | null;
  /** Seleção de gráfico da Visão Projetos lida da URL (`ver`). */
  ver: ProjetosDrill | null;
  /** Troca o período; descarta a seleção de gráfico. */
  setRange: (range: RangeParams) => void;
  /** Grava a consulta inteira na URL (mesma serialização do parser; recarregar restaura o mesmo recorte). */
  navigate: (next: PanelQuery, options?: NavigateOptions) => void;
  /** Link da página para uma consulta (mesma serialização do parser). */
  hrefFor: (next: PanelQuery, ver?: ProjetosDrill | null) => string;
  /** Link da página sem nenhum filtro. */
  clearHref: string;
}
/** Query string da página: a consulta canônica mais a seleção `ver`. */
export function panelSearch(query: PanelQuery, ver?: ProjetosDrill | null): string {
  const sp = serializePanelQuery(query);
  if (ver) sp.set('ver', serializeDrill(ver));
  return sp.toString();
}
/**
 * Lê o recorte (período, filtros e seleção de gráfico) da URL da página. Os filtros moram na URL: compartilhar o link
 * ou recarregar repete a consulta. Exige `<Suspense>` acima (usa `useSearchParams`).
 */
export function usePanelQuery(view: PanelView): UsePanelQuery {
  const router = useRouter();
  const pathname = usePathname() ?? '/paineis';
  const searchParams = useSearchParams();
  const raw = searchParams?.toString() ?? '';
  const parsed = useMemo(() => parsePanelQuery(view, new URLSearchParams(raw)), [view, raw]);
  const ver = useMemo(() => (view === 'projetos' ? parseDrill(new URLSearchParams(raw).get('ver')) : null), [view, raw]);
  const hrefFor = useCallback(
    (next: PanelQuery, v?: ProjetosDrill | null) => {
      const qs = panelSearch(next, v);
      return qs ? `${pathname}?${qs}` : pathname;
    },
    [pathname],
  );
  const navigate = useCallback(
    (next: PanelQuery, options: NavigateOptions = {}) => {
      const href = hrefFor(next, options.ver);
      if ((options.mode ?? 'replace') === 'push') router.push(href);
      else router.replace(href);
    },
    [hrefFor, router],
  );
  const setRange = useCallback(
    (range: RangeParams) => {
      if (!parsed.ok) return;
      navigate(withRange(parsed.query, range));
    },
    [parsed, navigate],
  );
  const dataUrl = parsed.ok ? `/api/paineis/${view}${(() => {
    const qs = serializePanelQuery(dataQuery(parsed.query)).toString();
    return qs ? `?${qs}` : '';
  })()}` : null;
  return {
    query: parsed.ok ? parsed.query : null,
    error: parsed.ok ? null : parsed.message,
    dataUrl,
    apiUrl: dataUrl,
    ver,
    setRange,
    navigate,
    hrefFor,
    clearHref: pathname,
  };
}
