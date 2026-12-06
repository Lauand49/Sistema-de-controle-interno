/**
 * Carga escopada da hierarquia (`loadActorOrgForUnits` / `loadUnitAuthorities`): lê só as relações
 * das unidades pedidas, reaproveita as regras puras e NUNCA guarda cache entre chamadas.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { derivePersonOrg } from '@/lib/org/graph';
import {
  loadActorOrgForUnits,
  loadOrgSnapshot,
  loadUnitAuthorities,
  type OrgDb,
} from '@/lib/org/load';
import { createFakeOrgDb } from './support/fake-org-db';

interface Call {
  table: string;
  method: string;
  where: any;
}

/** Envolve o banco simulado e registra cada consulta (tabela, método e `where`). */
function counting(f: ReturnType<typeof createFakeOrgDb>) {
  const calls: Call[] = [];
  const db = new Proxy(f.db as unknown as Record<string, any>, {
    get(target, table: string) {
      const t = target[table];
      if (!t || typeof t !== 'object') return t;
      return new Proxy(t, {
        get(tt, method: string) {
          const fn = tt[method];
          if (typeof fn !== 'function') return fn;
          return (args: any) => {
            calls.push({ table, method, where: args?.where });
            return fn.call(tt, args);
          };
        },
      });
    },
  }) as unknown as OrgDb;
  return { db, calls };
}

const actorOf = (f: ReturnType<typeof createFakeOrgDb>, id: string) => {
  const u = f.state.users.find((x) => x.id === id)!;
  return { id: u.id, status: u.status, globalRole: u.globalRole };
};

describe('carga escopada', () => {
  it('lê só as relações da unidade pedida e nunca a hierarquia inteira', async () => {
    const f = createFakeOrgDb();
    // Papel e titular fora da cadeia de DEPT_A: não podem ser lidos.
    f.state.orgRoles.push({ id: 'r2', code: 'OUTRO', globalRole: null, isProjectAuthority: false, reportsToCode: null });
    f.state.roleHolders.push({ userId: 'b1', roleCode: 'OUTRO', revokedAt: null });
    const { db, calls } = counting(f);

    const scoped = await loadActorOrgForUnits(db, actorOf(f, 'dir1'), ['DEPT_A']);
    expect(scoped.org.appointableUnits).toEqual(['DEPT_A']);

    for (const c of calls) {
      if (c.table === 'unit') expect(c.where).toEqual({ code: { in: ['DEPT_A'] } });
      if (c.table === 'unitManagerAssignment') expect(c.where).toEqual({ unit: { code: { in: ['DEPT_A'] } } });
      if (c.table === 'managerDelegation') expect(c.where.unit).toEqual({ code: { in: ['DEPT_A'] } });
      if (c.table === 'orgRoleHolder' && c.where.role) {
        expect(c.where.role.code.in).toEqual(['DIRETORIA']); // só a cadeia de DEPT_A
      }
      // Nenhuma consulta sem filtro (a leitura ampla faria findMany sem where).
      expect(c.where).toBeDefined();
    }
    expect(calls.some((c) => JSON.stringify(c.where).includes('OUTRO'))).toBe(false);
    expect(calls.some((c) => c.table === 'unit' && !c.where)).toBe(false);
  });

  it('paridade: o resultado coincide com a carga ampla restrita às mesmas unidades', async () => {
    const f = createFakeOrgDb();
    f.state.assignments.push({ unitId: 'unit-b', userId: 'b1', appointedById: null, appointedAt: new Date() });
    f.state.delegations.push({
      id: 'd1', unitId: 'unit-a', delegateId: 'a1', grantedById: 'dir1', reason: null,
      revokedAt: null, revokedById: null, createdAt: new Date(),
    });
    const { snapshot, unitCodes } = await loadOrgSnapshot(f.db);
    for (const id of ['pres', 'vice', 'dir1', 'dir2', 'a1', 'a2', 'b1', 'x1', 'off']) {
      for (const units of [['DEPT_A'], ['DEPT_B', 'SET_X'], ['DEPT_A', 'DEPT_B', 'SET_X']]) {
        const full = derivePersonOrg(snapshot, id, unitCodes);
        const scoped = (await loadActorOrgForUnits(f.db, actorOf(f, id), units)).org;
        const only = (xs: string[]) => xs.filter((c) => units.includes(c)).sort();
        expect(only(scoped.managedUnits)).toEqual(only(full.managedUnits));
        expect(only(scoped.coveredUnits)).toEqual(only(full.coveredUnits));
        expect(only(scoped.delegatedUnits)).toEqual(only(full.delegatedUnits));
        expect(only(scoped.appointableUnits)).toEqual(only(full.appointableUnits));
        expect(scoped.roles.sort()).toEqual([...full.roles].sort());
      }
    }
  });

  it('sem cache: revogar uma delegação entre duas chamadas tem efeito imediato', async () => {
    const f = createFakeOrgDb();
    f.state.delegations.push({
      id: 'd1', unitId: 'unit-a', delegateId: 'a1', grantedById: 'dir1', reason: null,
      revokedAt: null, revokedById: null, createdAt: new Date(),
    });
    const { db, calls } = counting(f);
    const a1 = actorOf(f, 'a1');

    const before = await loadActorOrgForUnits(db, a1, ['DEPT_A']);
    expect(before.org.delegatedUnits).toEqual(['DEPT_A']);
    const callsFirst = calls.length;

    f.state.delegations[0].revokedAt = new Date();

    const after = await loadActorOrgForUnits(db, a1, ['DEPT_A']);
    expect(after.org.delegatedUnits).toEqual([]);
    // A segunda chamada voltou ao banco (mesma quantidade de consultas, nada reaproveitado).
    expect(calls.length).toBe(callsFirst * 2);
  });

  it('projectAuthority só é lido quando pedido', async () => {
    const f = createFakeOrgDb();
    const without = counting(f);
    const r1 = await loadActorOrgForUnits(without.db, actorOf(f, 'dir1'), ['DEPT_A']);
    expect(without.calls.some((c) => c.table === 'orgRole' && c.where?.isProjectAuthority === true)).toBe(false);
    const withAuth = counting(f);
    const r2 = await loadActorOrgForUnits(withAuth.db, actorOf(f, 'dir1'), ['DEPT_A'], { projectAuthority: true });
    expect(withAuth.calls.some((c) => c.table === 'orgRole' && c.where?.isProjectAuthority === true)).toBe(true);
    expect(r1.org.roles).toEqual(['DIRETORIA']);
    expect(r2.org.projectAuthority).toBe(true);
  });

  it('loadUnitAuthorities: escopada à unidade pedida e com a mesma resposta de antes', async () => {
    const f = createFakeOrgDb();
    f.state.assignments.push({ unitId: 'unit-b', userId: 'b1', appointedById: null, appointedAt: new Date() });
    const { db, calls } = counting(f);
    const out = await loadUnitAuthorities(['DEPT_A'], db);
    expect(out.DEPT_A).toMatchObject({ status: 'VACANT', responsibleRole: 'DIRETORIA' });
    expect(out.DEPT_A.status === 'VACANT' && out.DEPT_A.responsibleIds.sort()).toEqual(['dir1', 'dir2']);
    expect(calls.some((c) => JSON.stringify(c.where ?? {}).includes('DEPT_B'))).toBe(false);
  });

  it('erro de leitura: OrgUnavailableError, nunca org vazio', async () => {
    const f = createFakeOrgDb();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = {
      ...(f.db as object),
      unit: { findMany: async () => { throw new Error('boom'); } },
    } as unknown as OrgDb;
    await expect(loadActorOrgForUnits(broken, actorOf(f, 'pres'), ['DEPT_A'])).rejects.toMatchObject({
      status: 503,
      code: 'ORG_UNAVAILABLE',
    });
    await expect(loadUnitAuthorities(['DEPT_A'], broken)).rejects.toMatchObject({ status: 503 });
  });
});
