/**
 * Tipos da estrutura organizacional configurável (isomórficos: sem Prisma, sem Node).
 * `PersonOrg` é o único dado organizacional que `lib/permissions.ts` conhece.
 */

export interface PersonOrg {
  /** codes dos Papeis_de_Direcao de que a pessoa é titular ativa. */
  roles: string[];
  /** Verdadeiro se algum desses papéis é o Papel_Diretoria_de_Projetos. */
  projectAuthority: boolean;
  /** Unidades de que é gerente oficial ativo. */
  managedUnits: string[];
  /** Unidades em Vacancia que a pessoa cobre por ser Responsavel_Imediato. */
  coveredUnits: string[];
  /** Unidades em Vacancia em que tem Delegacao_Temporaria ativa e eficaz. */
  delegatedUnits: string[];
  /** Unidades cujo gerente oficial a pessoa pode nomear (titular do Superior_da_Unidade). */
  appointableUnits: string[];
}

export interface OrgSnapshot {
  roles: { code: string; reportsToCode: string | null; isProjectAuthority: boolean }[];
  /** unitCode -> roleCode do Superior_da_Unidade. */
  unitSuperior: Record<string, string>;
  /** roleCode -> userIds ATIVOS titulares (inclui papéis de globalRole, já resolvidos). */
  roleHolders: Record<string, string[]>;
  /** unitCode -> gerente oficial (ou null). */
  managers: Record<string, { userId: string; active: boolean } | null>;
  /** Somente delegações não revogadas. */
  delegations: { unitCode: string; delegateId: string; delegateActive: boolean }[];
}

export type UnitAuthority =
  | { status: 'MANAGED'; managerId: string }
  | { status: 'VACANT'; responsibleRole: string; responsibleIds: string[]; delegateIds: string[] }
  | { status: 'UNMANAGED' };
