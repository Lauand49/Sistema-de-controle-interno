import fc from 'fast-check';
import type { OrgSnapshot } from '../../../lib/org/types';

/** Geradores do grafo organizacional (reutilizados pelos property tests de lib/org). */

export const ROLE_CODES = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5'] as const;
export const UNIT_CODES = ['U0', 'U1', 'U2', 'U3', 'U4', 'U5'] as const;
export const USER_IDS = ['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7'] as const;

export const arbRoleCode: fc.Arbitrary<string> = fc.constantFrom(...ROLE_CODES);
export const arbUnitCode: fc.Arbitrary<string> = fc.constantFrom(...UNIT_CODES);
export const arbUserId: fc.Arbitrary<string> = fc.constantFrom(...USER_IDS);

const arbHolders = fc.uniqueArray(arbUserId, { maxLength: 4 });

interface Options {
  /** Se verdadeiro, só permite reportsTo para papéis de índice menor (sem ciclos). */
  acyclic: boolean;
}

function buildArb({ acyclic }: Options): fc.Arbitrary<OrgSnapshot> {
  const arbRoles = fc
    .tuple(
      ...ROLE_CODES.map((code, i) => {
        const targets = acyclic ? ROLE_CODES.slice(0, i) : ROLE_CODES;
        const arbTarget: fc.Arbitrary<string | null> = targets.length
          ? fc.option(fc.constantFrom(...targets), { nil: null })
          : fc.constant(null);
        return fc.tuple(arbTarget, fc.boolean()).map(([reportsToCode, isProjectAuthority]) => ({
          code,
          reportsToCode,
          isProjectAuthority,
        }));
      }),
    )
    .map((roles) => roles as OrgSnapshot['roles']);

  // Unidades sem superior (undefined) ou, no caso malformado, com superior inexistente.
  const arbSuperior: fc.Arbitrary<string | undefined> = acyclic
    ? fc.option(arbRoleCode, { nil: undefined })
    : fc.option(fc.oneof(arbRoleCode, fc.constant('INEXISTENTE')), { nil: undefined });

  const arbUnitSuperior = fc
    .tuple(...UNIT_CODES.map(() => arbSuperior))
    .map((sups) => {
      const out: Record<string, string> = {};
      UNIT_CODES.forEach((u, i) => {
        const s = sups[i];
        if (s !== undefined) out[u] = s;
      });
      return out;
    });

  // Papéis sem titular = lista vazia ou chave ausente (titulares inativos já não entram no snapshot).
  const arbRoleHolders = fc
    .tuple(...ROLE_CODES.map(() => fc.option(arbHolders, { nil: undefined })))
    .map((lists) => {
      const out: Record<string, string[]> = {};
      ROLE_CODES.forEach((r, i) => {
        const l = lists[i];
        if (l !== undefined) out[r] = l;
      });
      return out;
    });

  const arbManagers = fc
    .tuple(
      ...UNIT_CODES.map(() =>
        fc.option(fc.record({ userId: arbUserId, active: fc.boolean() }), { nil: null }),
      ),
    )
    .map((ms) => {
      const out: Record<string, { userId: string; active: boolean } | null> = {};
      UNIT_CODES.forEach((u, i) => {
        out[u] = ms[i];
      });
      return out;
    });

  // Delegações revogadas não entram no snapshot; aqui há ativas e de assessor inativo.
  const arbDelegations = fc.array(
    fc.record({ unitCode: arbUnitCode, delegateId: arbUserId, delegateActive: fc.boolean() }),
    { maxLength: 5 },
  );

  return fc
    .record({
      roles: arbRoles,
      unitSuperior: arbUnitSuperior,
      roleHolders: arbRoleHolders,
      managers: arbManagers,
      delegations: arbDelegations,
    })
    .map((s) => s as OrgSnapshot);
}

/** Grafos de papéis sem ciclos. */
export const arbOrgSnapshotAcyclic: fc.Arbitrary<OrgSnapshot> = buildArb({ acyclic: true });

/** Grafos que podem ter ciclos (inclusive papel que responde a si mesmo) e superiores inexistentes. */
export const arbOrgSnapshotMalformed: fc.Arbitrary<OrgSnapshot> = buildArb({ acyclic: false });

/** Válidos e malformados. */
export const arbOrgSnapshot: fc.Arbitrary<OrgSnapshot> = fc.oneof(
  arbOrgSnapshotAcyclic,
  arbOrgSnapshotMalformed,
);
