import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canDelegateManager, canEditUnit, canViewUnit, isUnitManager } from '@/lib/permissions';
import { grantDelegation, OrgServiceError, revokeDelegation } from '@/lib/org/manager-service';
import { createFakeOrgDb } from './support/fake-org-db';

// Feature: execucao-projetos, Property 20: A delegação acrescenta e a revogação é restrita
// **Validates: Requirements 4.10, 4.12**

const UNITS = ['DEPT_A', 'DEPT_B', 'SET_X'] as const;
const PEOPLE = ['pres', 'vice', 'dir1', 'dir2', 'a1', 'a2', 'b1', 'x1', 'x2', 'off'] as const;
// Assessores ativos elegíveis em cada unidade (conforme o banco simulado).
const DELEGATES: Record<(typeof UNITS)[number], string[]> = {
  DEPT_A: ['a1', 'a2'],
  DEPT_B: ['b1', 'x1'],
  SET_X: ['x1', 'x2'],
};

async function snapshot(f: ReturnType<typeof createFakeOrgDb>) {
  const out: Record<string, { covered: string[]; managed: string[]; perms: Set<string> }> = {};
  for (const id of PEOPLE) {
    const p = await f.personFor(id);
    const perms = new Set<string>();
    for (const u of UNITS) {
      if (canViewUnit(p, u)) perms.add(`view:${u}`);
      if (canEditUnit(p, u)) perms.add(`edit:${u}`);
      if (isUnitManager(p, u)) perms.add(`manager:${u}`);
      if (canDelegateManager(p, u)) perms.add(`delegate:${u}`);
    }
    out[id] = { covered: [...p.org!.coveredUnits].sort(), managed: [...p.org!.managedUnits].sort(), perms };
  }
  return out;
}

const arbScenario = fc
  .constantFrom(...UNITS)
  .chain((unit) =>
    fc.record({
      unit: fc.constant(unit),
      delegate: fc.constantFrom(...DELEGATES[unit]),
      granter: fc.constantFrom('dir1', 'dir2'),
      actor: fc.constantFrom(...PEOPLE),
    }),
  );

describe('Property 20: a delegação acrescenta e a revogação é restrita', () => {
  it('conceder acrescenta permissões sem alterar coveredUnits/managedUnits de ninguém', async () => {
    await fc.assert(
      fc.asyncProperty(arbScenario, async ({ unit, delegate, granter }) => {
        const f = createFakeOrgDb();
        const before = await snapshot(f);
        await grantDelegation(f.db, unit, delegate, await f.personFor(granter));
        const after = await snapshot(f);
        for (const id of PEOPLE) {
          expect(after[id].covered).toEqual(before[id].covered);
          expect(after[id].managed).toEqual(before[id].managed);
          for (const perm of before[id].perms) expect(after[id].perms.has(perm)).toBe(true);
        }
        // O Responsavel_Imediato continua podendo agir pela unidade.
        expect(after[granter].perms.has(`delegate:${unit}`)).toBe(true);
        // O assessor ganha a gerência delegada.
        expect(after[delegate].perms.has(`manager:${unit}`)).toBe(true);
        // Uma segunda delegação na mesma unidade é recusada.
        const err = await grantDelegation(f.db, unit, delegate, await f.personFor(granter)).then(
          () => null,
          (e) => e,
        );
        expect(err).toBeInstanceOf(OrgServiceError);
        expect(err.status).toBe(409);
        expect(err.code).toBe('DELEGATION_ALREADY_ACTIVE');
      }),
      { numRuns: 100 },
    );
  });

  it('só quem concedeu, Presidência ou Vice revoga; os demais recebem 403 sem alteração', async () => {
    await fc.assert(
      fc.asyncProperty(arbScenario, async ({ unit, delegate, granter, actor }) => {
        const f = createFakeOrgDb();
        const { delegationId } = await grantDelegation(f.db, unit, delegate, await f.personFor(granter));
        const before = await snapshot(f);
        const logs = f.state.auditLogs.length;
        const allowed = actor === granter || actor === 'pres' || actor === 'vice';

        const res = await revokeDelegation(f.db, delegationId, await f.personFor(actor)).then(
          (r) => ({ ok: true as const, r }),
          (e) => ({ ok: false as const, e }),
        );

        if (allowed) {
          expect(res.ok).toBe(true);
          expect(f.state.delegations[0].revokedAt).toBeInstanceOf(Date);
          const after = await snapshot(f);
          for (const id of PEOPLE) {
            expect(after[id].covered).toEqual(before[id].covered);
            expect(after[id].managed).toEqual(before[id].managed);
          }
          expect(after[granter].perms.has(`delegate:${unit}`)).toBe(true);
          expect(after[delegate].perms.has(`manager:${unit}`)).toBe(false);
        } else {
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.e).toBeInstanceOf(OrgServiceError);
            expect(res.e.status).toBe(403);
          }
          expect(f.state.delegations[0].revokedAt).toBeNull();
          expect(f.state.auditLogs).toHaveLength(logs);
        }
      }),
      { numRuns: 100 },
    );
  });
});
