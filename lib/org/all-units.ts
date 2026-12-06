import 'server-only';
/**
 * Carga da hierarquia para ações que avaliam TODAS as unidades (listagens, auditoria, hub de painéis).
 * Presidência/Vice já enxergam tudo e não consultam a hierarquia; os demais recebem `org` escopado a
 * todas as unidades, lido na hora (sem cache), e qualquer falha vira 503 (fail-closed).
 * Ações que tocam unidades conhecidas devem chamar `withUnitOrg` direto, só com essas unidades.
 */
import { prisma } from '@/lib/prisma';
import { withUnitOrg, type Actor } from '@/lib/api';
import { OrgUnavailableError } from '@/lib/org/errors';
import { isGlobal } from '@/lib/permissions';
import type { PersonOrg } from '@/lib/org/types';

export async function allUnitCodes(): Promise<string[]> {
  const all = await prisma.unit.findMany({ select: { code: true } }).catch(() => {
    throw new OrgUnavailableError(); // falha ao listar as unidades também fecha em 503
  });
  return all.map((u: { code: string }) => u.code);
}

/** `actor` + `org` de todas as unidades (Presidência/Vice: devolve o próprio ator, sem consulta). */
export async function withAllUnitsOrg<A extends Actor>(actor: A): Promise<A | (A & { org: PersonOrg })> {
  if (isGlobal(actor)) return actor;
  return withUnitOrg(actor, await allUnitCodes());
}
