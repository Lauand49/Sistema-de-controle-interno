/** Peças comuns das rotas `GET /api/paineis/*` (servidor). */
import 'server-only';
import { badRequest } from '@/lib/api-error';
import { analysisWindow, type AnalysisWindow } from '@/lib/dashboards/period';
import { parsePanelQuery, type PanelQuery, type PanelView } from './params';

export const PANEL_HEADERS = { 'Cache-Control': 'private, no-store' } as const;

/** Interpreta a query string da rota; parâmetro inválido vira 400 com mensagem em português. */
export function parseOr400(view: PanelView, req: Request, now: Date): { query: PanelQuery; window: AnalysisWindow } {
  const parsed = parsePanelQuery(view, new URL(req.url).searchParams);
  if (!parsed.ok) throw badRequest(parsed.message);
  const { range } = parsed.query;
  return {
    query: parsed.query,
    window: analysisWindow({ periodo: range.periodo, de: range.de, ate: range.ate, comparar: range.comparar }, now),
  };
}
