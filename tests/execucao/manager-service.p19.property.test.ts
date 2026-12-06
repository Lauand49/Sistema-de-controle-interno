import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { loadActorOrgForUnits, loadUnitAuthorities } from '@/lib/org/load';
import {
  appointManager,
  clearManager,
  grantDelegation,
  OrgServiceError,
  revokeDelegation,
} from '@/lib/org/manager-service';
import { createFakeOrgDb, type FakeOrgDb } from './support/fake-org-db';

// Feature: execucao-projetos, Property 19: A delegação só tem efeito durante a vacância e termina na nomeação
// **Validates: Requirements 4.10, 4.11, 4.12, 4.13, 4.14**

const UNITS = ['DEPT_A', 'DEPT_B', 'SET_X'] as const;
const CANDIDATES = ['a1', 'a2', 'b1', 'x1', 'x2', 'off'] as const;
const ACTORS = ['pres', 'dir1', 'dir2'] as const;
const TOGGLEABLE = ['a1', 'a2', 'b1', 'x1', 'x2'] as const;

type Op =
  | { kind: 'grant'; unit: string; user: string; actor: string }
  | { kind: 'appoint'; unit: string; user: string }
  | { kind: 'clear'; unit: string }
  | { kind: 'revoke'; index: number; actor: string }
  | { kind: 'toggle'; user: string };

const arbOp: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('grant' as const), unit: fc.constantFrom(...UNITS), user: fc.constantFrom(...CANDIDATES), actor: fc.constantFrom(...ACTORS) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('appoint' as const), unit: fc.constantFrom(...UNITS), user: fc.constantFrom(...CANDIDATES) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('clear' as const), unit: fc.constantFrom(...UNITS) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('revoke' as const), index: fc.nat(5), actor: fc.constantFrom('pres', 'vice', 'dir1') }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('toggle' as const), user: fc.constantFrom(...TOGGLEABLE) }) },
);

const unitIdOf = (f: FakeOrgDb, code: string) => f.state.units.find((u) => u.code === code)!.id;
const userActive = (f: FakeOrgDb, id: string) => f.state.users.find((u) => u.id === id)?.status === 'ATIVO';
const activeDelegations = (f: FakeOrgDb, code: string) =>
  f.state.delegations.filter((d) => d.unitId === unitIdOf(f, code) && !d.revokedAt);
const isManaged = (f: FakeOrgDb, code: string) =>
  f.state.assignments.some((a) => a.unitId === unitIdOf(f, code) && userActive(f, a.userId));

/** Efeito esperado: só com a unidade vaga, delegação não revogada e assessor ativo. */
function expectedDelegates(f: FakeOrgDb, code: string): string[] {
  if (isManaged(f, code)) return [];
  return activeDelegations(f, code)
    .filter((d) => userActive(f, d.delegateId))
    .map((d) => d.delegateId)
    .sort();
}

async function checkInvariants(f: FakeOrgDb) {
  const auth = await loadUnitAuthorities(UNITS, f.db);
  for (const code of UNITS) {
    // no máximo uma delegação ativa por unidade
    expect(activeDelegations(f, code).length).toBeLessThanOrEqual(1);
    const a = auth[code];
    if (isManaged(f, code)) {
      expect(a.status).toBe('MANAGED');
    } else {
      expect(a.status).toBe('VACANT');
      if (a.status === 'VACANT') expect([...a.delegateIds].sort()).toEqual(expectedDelegates(f, code));
    }
  }
  for (const u of f.state.users) {
    const actor = await loadActorOrgForUnits(f.db, { id: u.id, status: u.status, globalRole: u.globalRole }, UNITS);
    const expectedUnits = UNITS.filter((c) => expectedDelegates(f, c).includes(u.id));
    expect([...actor.org.delegatedUnits].sort()).toEqual([...expectedUnits].sort());
    // sem duplicidade: quem gerencia oficialmente a unidade não tem delegação eficaz nela
    for (const c of actor.org.managedUnits) expect(actor.org.delegatedUnits).not.toContain(c);
  }
}

async function attempt<T>(p: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: OrgServiceError }> {
  try {
    return { ok: true, value: await p };
  } catch (e) {
    if (e instanceof OrgServiceError) return { ok: false, error: e };
    throw e;
  }
}

describe('Property 19: a delegação só tem efeito durante a vacância e termina na nomeação', () => {
  it('eficácia só com unidade vaga; nomear encerra a delegação do nomeado; segunda delegação ativa é recusada', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbOp, { minLength: 1, maxLength: 25 }), async (ops) => {
        const f = createFakeOrgDb();
        await checkInvariants(f);

        for (const op of ops) {
          if (op.kind === 'toggle') {
            const u = f.state.users.find((x) => x.id === op.user)!;
            u.status = u.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
          } else if (op.kind === 'grant') {
            const wasManaged = isManaged(f, op.unit);
            const hadActive = activeDelegations(f, op.unit).length;
            const before = f.state.delegations.length;
            const r = await attempt(grantDelegation(f.db, op.unit, op.user, await f.personFor(op.actor)));
            if (r.ok) {
              // só se concede com a unidade vaga e sem outra delegação ativa
              expect(wasManaged).toBe(false);
              expect(hadActive).toBe(0);
              expect(f.state.delegations).toHaveLength(before + 1);
            } else {
              expect(f.state.delegations).toHaveLength(before);
              if (hadActive > 0 && !wasManaged) {
                // delegado elegível ou não, nunca passa a haver duas ativas
                expect(['DELEGATION_ALREADY_ACTIVE', 'DELEGATE_NOT_ELIGIBLE', 'FORBIDDEN']).toContain(r.error.code);
              }
            }
          } else if (op.kind === 'appoint') {
            const pending = activeDelegations(f, op.unit).find((d) => d.delegateId === op.user);
            const logsBefore = f.state.auditLogs.length;
            const r = await attempt(
              appointManager(f.db, op.unit, op.user, await f.personFor('pres'), { confirmReplace: true }),
            );
            if (r.ok) {
              expect(r.value.fromDelegation).toBe(!!pending);
              const appointed = f.state.auditLogs.slice(logsBefore).find((l) => l.action === 'UNIT_MANAGER_APPOINTED');
              expect(appointed).toBeDefined();
              if (pending) {
                const d = f.state.delegations.find((x) => x.id === pending.id)!;
                expect(d.revokedAt).toBeInstanceOf(Date);
                expect(appointed!.after).toMatchObject({ fromDelegation: true, delegationId: pending.id });
                const me = await loadActorOrgForUnits(
                  f.db,
                  { id: op.user, status: 'ATIVO', globalRole: null },
                  UNITS,
                );
                expect(me.org.managedUnits).toContain(op.unit);
                expect(me.org.delegatedUnits).not.toContain(op.unit);
              }
            } else {
              expect(f.state.auditLogs).toHaveLength(logsBefore);
              if (pending) expect(activeDelegations(f, op.unit)).toContainEqual(expect.objectContaining({ id: pending.id }));
            }
          } else if (op.kind === 'clear') {
            await attempt(clearManager(f.db, op.unit, await f.personFor('pres')));
          } else {
            const d = f.state.delegations[op.index % Math.max(f.state.delegations.length, 1)];
            if (d) await attempt(revokeDelegation(f.db, d.id, await f.personFor(op.actor)));
          }
          await checkInvariants(f);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('exemplo: delegado nomeado vira gerente oficial sem lacuna nem duplicidade', async () => {
    const f = createFakeOrgDb();
    await grantDelegation(f.db, 'DEPT_A', 'a1', await f.personFor('dir1'));
    expect(expectedDelegates(f, 'DEPT_A')).toEqual(['a1']);

    // com gerente oficial, a delegação não tem efeito (mas continua registrada)
    await appointManager(f.db, 'DEPT_A', 'a2', await f.personFor('pres'));
    expect((await loadUnitAuthorities(['DEPT_A'], f.db)).DEPT_A.status).toBe('MANAGED');
    const a1 = await loadActorOrgForUnits(f.db, { id: 'a1', status: 'ATIVO', globalRole: null }, UNITS);
    expect(a1.org.delegatedUnits).toEqual([]);

    // nomear o delegado encerra a delegação
    const res = await appointManager(f.db, 'DEPT_A', 'a1', await f.personFor('pres'), { confirmReplace: true });
    expect(res.fromDelegation).toBe(true);
    expect(activeDelegations(f, 'DEPT_A')).toHaveLength(0);
    const after = await loadActorOrgForUnits(f.db, { id: 'a1', status: 'ATIVO', globalRole: null }, UNITS);
    expect(after.org.managedUnits).toEqual(['DEPT_A']);
    expect(after.org.delegatedUnits).toEqual([]);
  });
});
