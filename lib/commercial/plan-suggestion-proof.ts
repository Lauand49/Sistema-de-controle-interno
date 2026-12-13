/**
 * Comprovação da origem `IA_SUGERIDO` de uma unidade do plano (D-72).
 *
 * O rótulo enviado pelo navegador não prova nada. O servidor só grava `IA_SUGERIDO` quando consegue verificar que a unidade
 * foi sugerida por uma extração do PRÓPRIO Card. A prova é o `CardActivity` que a rota de extração grava (autoria só do
 * servidor: nenhuma rota aceita `metadata` vinda do cliente) com a lista de unidades sugeridas, devolvido à interface como
 * `suggestionRef`. Sem prova, a unidade é gravada como `MANUAL` (rebaixamento silencioso, sem falhar o salvamento).
 *
 * Limites conhecidos:
 *  - A ordem sugerida NÃO é exigida: `order` no plano é a posição na lista, que muda quando há unidades manuais ou
 *    reordenação; comparar a ordem rebaixaria usos legítimos.
 *  - Unidade já gravada como `IA_SUGERIDO` no plano do mesmo Card continua comprovada (a origem foi verificada na gravação
 *    anterior), para que editar prazos de um rascunho recarregado não perca o selo. Planos gravados antes desta regra não
 *    têm como ser reverificados.
 */

export const PROPOSAL_EXTRACTION_ACTION = 'PROPOSAL_EXTRACTION_REQUESTED';

export type PlanUnitSource = 'MANUAL' | 'IA_SUGERIDO';

export interface ExtractionSuggestedUnit { unitCode: string; order: number }

/** Metadata do `CardActivity` da extração: sem conteúdo do PDF (R8.11), só a versão lida e as unidades sugeridas. */
export function buildExtractionMetadata(version: number, planSuggestions?: readonly ExtractionSuggestedUnit[]): string {
  return JSON.stringify({
    action: PROPOSAL_EXTRACTION_ACTION,
    purpose: 'PROPOSTA',
    version,
    ...(planSuggestions ? { planSuggestions: planSuggestions.map(({ unitCode, order }) => ({ unitCode, order })) } : {}),
  });
}

interface ActivityRow { cardId: string; type: string; metadata: string | null }

/**
 * Unidades que a extração `activity` sugeriu para o Card `cardId`; vazio quando a atividade não existe, é de outro Card,
 * não é uma solicitação de extração ou tem metadata ilegível.
 */
export function suggestedUnitsFromActivity(activity: ActivityRow | null | undefined, cardId: string): Set<string> {
  const result = new Set<string>();
  if (!activity || activity.cardId !== cardId || activity.type !== 'COMMENT' || typeof activity.metadata !== 'string') return result;
  let parsed: unknown;
  try { parsed = JSON.parse(activity.metadata); } catch { return result; }
  if (!parsed || typeof parsed !== 'object') return result;
  const { action, planSuggestions } = parsed as { action?: unknown; planSuggestions?: unknown };
  if (action !== PROPOSAL_EXTRACTION_ACTION || !Array.isArray(planSuggestions)) return result;
  for (const item of planSuggestions) {
    const code = item && typeof item === 'object' ? (item as { unitCode?: unknown }).unitCode : undefined;
    if (typeof code === 'string' && code) result.add(code);
  }
  return result;
}

/** Leitura mínima exigida do banco (aceita o cliente do Prisma e a transação). */
export interface SuggestionProofDb {
  cardActivity: { findUnique(args: { where: { id: string }; select: { cardId: true; type: true; metadata: true } }): Promise<ActivityRow | null> };
}

export async function loadSuggestedUnits(db: SuggestionProofDb, cardId: string, suggestionRef: string | null | undefined): Promise<Set<string>> {
  if (!suggestionRef) return new Set();
  const activity = await db.cardActivity.findUnique({ where: { id: suggestionRef }, select: { cardId: true, type: true, metadata: true } });
  return suggestedUnitsFromActivity(activity, cardId);
}

/**
 * Aplica a regra: `IA_SUGERIDO` só fica se a unidade estiver em `trusted`; o resto vira `MANUAL`.
 * `downgraded` lista os `unitCode` que chegaram como `IA_SUGERIDO` sem comprovação.
 */
export function resolvePlanSources<T extends { unitCode: string; source?: PlanUnitSource }>(
  units: readonly T[],
  trusted: ReadonlySet<string>,
): { units: (T & { source: PlanUnitSource })[]; downgraded: string[] } {
  const downgraded: string[] = [];
  const resolved = units.map((unit) => {
    if (unit.source === 'IA_SUGERIDO' && trusted.has(unit.unitCode)) return { ...unit, source: 'IA_SUGERIDO' as const };
    if (unit.source === 'IA_SUGERIDO') downgraded.push(unit.unitCode);
    return { ...unit, source: 'MANUAL' as const };
  });
  return { units: resolved, downgraded };
}
