/**
 * Rótulos organizacionais (isomórficos: sem Prisma, sem Node, sem imports de `lib/permissions.ts`).
 * Usados na interface e em `personActingLabels` (separado de `personTitle`, que traz só o cargo oficial) para distinguir quem gerencia oficialmente de quem apenas
 * exerce a gerência por cobertura hierárquica ou por delegação.
 */

/** Como a pessoa atua numa unidade (mesmos valores de `actingCapacity`). */
export type ActingCapacity = 'OFFICIAL' | 'COVERAGE' | 'DELEGATION';

export const ACTING_BY_COVERAGE_LABEL = 'Gerente em exercício por cobertura hierárquica';
export const ACTING_BY_DELEGATION_LABEL = 'Gerente em exercício por delegação';

/** Rótulo de exercício; `OFFICIAL` (e ausência de capacidade) não tem rótulo. */
export function actingLabel(capacity: ActingCapacity | null | undefined): string | null {
  if (capacity === 'COVERAGE') return ACTING_BY_COVERAGE_LABEL;
  if (capacity === 'DELEGATION') return ACTING_BY_DELEGATION_LABEL;
  return null;
}
