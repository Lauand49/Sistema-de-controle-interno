/**
 * Ator enriquecido com a hierarquia da unidade NEGOCIOS (cobertura e delegação), para as rotas de
 * leads e do minerador que dependem de `canUseNegociosTools`/`canAssignLeads` (D-50).
 *
 * Escopado à unidade da ação, sem cache, fail-closed (503 se a hierarquia não puder ser lida).
 * Presidência/Vice já enxergam tudo: nenhuma consulta. Use o valor devolvido só nesta requisição.
 */
import { withUnitOrg, type Actor } from '@/lib/api';
import { isGlobal } from '@/lib/permissions';

export const NEGOCIOS_UNIT = 'NEGOCIOS';

export async function withNegociosOrg<A extends Actor>(actor: A): Promise<A> {
  if (isGlobal(actor)) return actor;
  return withUnitOrg(actor, [NEGOCIOS_UNIT]);
}
