/**
 * Testes unitários do `manager-service` com banco simulado (Spec execucao-projetos, tarefa 4.5).
 * Requisitos 4.1, 4.2, 4.10, 4.11, 4.12, 4.14.
 */
import { describe, expect, it } from 'vitest';
import {
  appointManager,
  clearAllManagerships,
  clearManager,
  grantDelegation,
  OrgServiceError,
  revokeDelegation,
} from '@/lib/org/manager-service';
import { createFakeOrgDb } from './support/fake-org-db';

async function expectOrgError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(OrgServiceError);
  expect((err as OrgServiceError).status).toBe(status);
  expect((err as OrgServiceError).code).toBe(code);
  return err as OrgServiceError;
}

const actions = (f: ReturnType<typeof createFakeOrgDb>) => f.state.auditLogs.map((l) => l.action);

describe('appointManager', () => {
  it('nomeia em unidade vaga: grava a atribuição, espelha o legado e audita', async () => {
    const f = createFakeOrgDb();
    const res = await appointManager(f.db, 'DEPT_A', 'a1', await f.personFor('pres'));

    expect(res).toEqual({ replaced: null, fromDelegation: false });
    expect(f.state.assignments).toHaveLength(1);
    expect(f.state.assignments[0]).toMatchObject({ unitId: 'unit-a', userId: 'a1', appointedById: 'pres' });
    expect(f.state.users.find((u) => u.id === 'a1')!.departmentRole).toBe('GERENTE');
    expect(actions(f)).toEqual(['UNIT_MANAGER_APPOINTED']);
  });

  it('nomeia gerente de setor e espelha em SectorMember', async () => {
    const f = createFakeOrgDb();
    await appointManager(f.db, 'SET_X', 'x1', await f.personFor('pres'));
    expect(f.state.sectorMembers.find((m) => m.userId === 'x1')!.role).toBe('GERENTE');
  });

  it('em unidade ocupada sem confirmação devolve 409 e não altera nada', async () => {
    const f = createFakeOrgDb();
    const pres = await f.personFor('pres');
    await appointManager(f.db, 'DEPT_A', 'a1', pres);
    const logs = f.state.auditLogs.length;

    const err = await expectOrgError(appointManager(f.db, 'DEPT_A', 'a2', pres), 409, 'CONFIRM_REPLACE');
    expect(err.extra).toMatchObject({ requiresConfirmation: true, currentManager: { id: 'a1' } });
    expect(f.state.assignments[0].userId).toBe('a1');
    expect(f.state.auditLogs).toHaveLength(logs);
  });

  it('com confirmação substitui e rebaixa o anterior, com duas auditorias', async () => {
    const f = createFakeOrgDb();
    const pres = await f.personFor('pres');
    await appointManager(f.db, 'DEPT_A', 'a1', pres);

    const res = await appointManager(f.db, 'DEPT_A', 'a2', pres, { confirmReplace: true });

    expect(res.replaced).toMatchObject({ id: 'a1' });
    expect(f.state.assignments).toHaveLength(1);
    expect(f.state.assignments[0].userId).toBe('a2');
    expect(f.state.users.find((u) => u.id === 'a1')!.departmentRole).toBe('ASSESSOR');
    expect(f.state.users.find((u) => u.id === 'a2')!.departmentRole).toBe('GERENTE');
    expect(actions(f)).toEqual(['UNIT_MANAGER_APPOINTED', 'MANAGER_DEMOTED', 'UNIT_MANAGER_APPOINTED']);
  });

  it('recusa quem já é o gerente, inativo, Presidente/Vice e quem não tem permissão', async () => {
    const f = createFakeOrgDb();
    const pres = await f.personFor('pres');
    await appointManager(f.db, 'DEPT_A', 'a1', pres);
    await expectOrgError(appointManager(f.db, 'DEPT_A', 'a1', pres, { confirmReplace: true }), 400, 'ALREADY_MANAGER');
    await expectOrgError(appointManager(f.db, 'DEPT_B', 'off', pres), 400, 'MANAGER_NOT_ACTIVE');
    await expectOrgError(appointManager(f.db, 'DEPT_B', 'vice', pres), 400, 'MANAGER_IS_GLOBAL');
    await expectOrgError(appointManager(f.db, 'DEPT_B', 'b1', await f.personFor('a2')), 403, 'FORBIDDEN');
    await expectOrgError(appointManager(f.db, 'NAO_EXISTE', 'b1', pres), 404, 'UNIT_NOT_FOUND');
  });

  it('a mesma pessoa pode gerir seu departamento e setores de que é membro (Property 16)', async () => {
    const f = createFakeOrgDb();
    const pres = await f.personFor('pres');
    f.addSectorMember('a1', 'SET_X');
    await appointManager(f.db, 'DEPT_A', 'a1', pres);
    await appointManager(f.db, 'SET_X', 'a1', pres, { confirmReplace: true });

    expect(f.state.assignments.filter((a) => a.userId === 'a1').map((a) => a.unitId).sort()).toEqual(['unit-a', 'unit-x']);
    expect(f.state.users.find((u) => u.id === 'a1')!.departmentRole).toBe('GERENTE');
    expect(f.state.sectorMembers.find((m) => m.userId === 'a1' && m.unitId === 'unit-x')!.role).toBe('GERENTE');
  });

  it('recusa nomear quem não é membro da unidade (422 MANAGER_NOT_MEMBER)', async () => {
    const f = createFakeOrgDb();
    const pres = await f.personFor('pres');
    // departamento alheio
    const e1 = await expectOrgError(appointManager(f.db, 'DEPT_B', 'a1', pres), 422, 'MANAGER_NOT_MEMBER');
    expect(e1.message).toMatch(/membro/);
    await expectOrgError(appointManager(f.db, 'DEPT_A', 'b1', pres), 422, 'MANAGER_NOT_MEMBER');
    // setor sem SectorMember
    await expectOrgError(appointManager(f.db, 'SET_X', 'a1', pres), 422, 'MANAGER_NOT_MEMBER');
    expect(f.state.assignments).toHaveLength(0);
    expect(f.state.auditLogs).toHaveLength(0);
  });
});

describe('clearManager / clearAllManagerships (desativação)', () => {
  it('remove a gerência e rebaixa no legado', async () => {
    const f = createFakeOrgDb();
    const pres = await f.personFor('pres');
    await appointManager(f.db, 'DEPT_A', 'a1', pres);

    const res = await clearManager(f.db, 'DEPT_A', pres);

    expect(res.removed.id).toBe('a1');
    expect(f.state.assignments).toHaveLength(0);
    expect(f.state.users.find((u) => u.id === 'a1')!.departmentRole).toBe('ASSESSOR');
    await expectOrgError(clearManager(f.db, 'DEPT_A', pres), 400, 'NO_MANAGER');
  });

  it('desativação limpa todos os vínculos da pessoa, sem exigir permissão, e audita o motivo', async () => {
    const f = createFakeOrgDb();
    const pres = await f.personFor('pres');
    f.addSectorMember('a1', 'SET_X');
    await appointManager(f.db, 'DEPT_A', 'a1', pres);
    await appointManager(f.db, 'SET_X', 'a1', pres);
    await appointManager(f.db, 'DEPT_B', 'b1', pres);

    const codes = await clearAllManagerships(f.db, 'a1', await f.personFor('a2'), 'DESATIVACAO');

    expect(codes.sort()).toEqual(['DEPT_A', 'SET_X']);
    expect(f.state.assignments.map((a) => a.userId)).toEqual(['b1']);
    expect(f.state.users.find((u) => u.id === 'a1')!.departmentRole).toBe('ASSESSOR');
    const cleared = f.state.auditLogs.filter((l) => l.action === 'UNIT_MANAGER_CLEARED');
    expect(cleared).toHaveLength(2);
    expect(cleared[0].after).toMatchObject({ reason: 'DESATIVACAO' });
  });
});

describe('grantDelegation', () => {
  it('concede a um assessor da unidade vaga e audita', async () => {
    const f = createFakeOrgDb();
    const { delegationId } = await grantDelegation(f.db, 'DEPT_A', 'a1', await f.personFor('dir1'), '  férias  ');

    expect(f.state.delegations).toHaveLength(1);
    expect(f.state.delegations[0]).toMatchObject({
      id: delegationId,
      unitId: 'unit-a',
      delegateId: 'a1',
      grantedById: 'dir1',
      reason: 'férias',
      revokedAt: null,
    });
    expect(actions(f)).toEqual(['MANAGER_DELEGATION_GRANTED']);
  });

  it('concede em setor a um membro do setor', async () => {
    const f = createFakeOrgDb();
    await grantDelegation(f.db, 'SET_X', 'x1', await f.personFor('dir1'));
    expect(f.state.delegations[0].delegateId).toBe('x1');
  });

  it('recusa com unidade ocupada (409 UNIT_NOT_VACANT)', async () => {
    const f = createFakeOrgDb();
    // Pessoa carregada antes da nomeação (cobertura "velha"): o serviço relê a vacância na transação.
    const staleDir = await f.personFor('dir1');
    await appointManager(f.db, 'DEPT_A', 'a2', await f.personFor('pres'));
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'a1', staleDir), 409, 'UNIT_NOT_VACANT');
    // Com a pessoa recarregada, já nem tem permissão.
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'a1', await f.personFor('dir1')), 403, 'FORBIDDEN');
    expect(f.state.delegations).toHaveLength(0);
  });

  it('recusa assessor de outra unidade, gerente, inativo e quem não é do setor (422)', async () => {
    const f = createFakeOrgDb();
    const dir = await f.personFor('dir1');
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'b1', dir), 422, 'DELEGATE_NOT_ELIGIBLE');
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'off', dir), 422, 'DELEGATE_NOT_ELIGIBLE');
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'ninguem', dir), 422, 'DELEGATE_NOT_ELIGIBLE');
    await expectOrgError(grantDelegation(f.db, 'SET_X', 'a1', dir), 422, 'DELEGATE_NOT_ELIGIBLE');

    // gerente (de outra unidade) não é elegível, mesmo sendo da unidade vaga
    f.addSectorMember('a2', 'SET_X');
    await appointManager(f.db, 'SET_X', 'a2', await f.personFor('pres'));
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'a2', await f.personFor('dir1')), 422, 'DELEGATE_NOT_ELIGIBLE');
    // outro gerente de setor (substitui a2)
    await appointManager(f.db, 'SET_X', 'x2', await f.personFor('pres'), { confirmReplace: true });
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'x2', await f.personFor('dir1')), 422, 'DELEGATE_NOT_ELIGIBLE');
    expect(f.state.delegations).toHaveLength(0);
  });

  it('uma unidade só tem uma delegação ativa: nova é recusada (mesmo assessor ou outro) até revogar', async () => {
    const f = createFakeOrgDb();
    const dir = await f.personFor('dir1');
    const { delegationId } = await grantDelegation(f.db, 'DEPT_A', 'a1', dir);
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'a1', dir), 409, 'DELEGATION_ALREADY_ACTIVE');
    await expectOrgError(grantDelegation(f.db, 'DEPT_A', 'a2', dir), 409, 'DELEGATION_ALREADY_ACTIVE');
    expect(f.state.delegations).toHaveLength(1);

    await revokeDelegation(f.db, delegationId, dir);
    await grantDelegation(f.db, 'DEPT_A', 'a2', dir);
    expect(f.state.delegations.filter((d) => !d.revokedAt)).toHaveLength(1);
  });

  it('recusa quem não cobre a unidade', async () => {
    const f = createFakeOrgDb();
    await expectOrgError(grantDelegation(f.db, 'DEPT_B', 'b1', await f.personFor('a1')), 403, 'FORBIDDEN');
  });
});

describe('revokeDelegation', () => {
  async function withDelegation() {
    const f = createFakeOrgDb();
    const { delegationId } = await grantDelegation(f.db, 'DEPT_A', 'a1', await f.personFor('dir1'));
    return { f, delegationId };
  }

  it('quem concedeu revoga e audita', async () => {
    const { f, delegationId } = await withDelegation();
    const res = await revokeDelegation(f.db, delegationId, await f.personFor('dir1'));
    expect(res).toEqual({ alreadyRevoked: false });
    expect(f.state.delegations[0].revokedAt).toBeInstanceOf(Date);
    expect(f.state.delegations[0].revokedById).toBe('dir1');
    expect(actions(f)).toEqual(['MANAGER_DELEGATION_GRANTED', 'MANAGER_DELEGATION_REVOKED']);
  });

  it.each(['pres', 'vice'])('%s (Presidência/Vice) revoga', async (who) => {
    const { f, delegationId } = await withDelegation();
    const res = await revokeDelegation(f.db, delegationId, await f.personFor(who));
    expect(res.alreadyRevoked).toBe(false);
    expect(f.state.delegations[0].revokedById).toBe(who);
  });

  it('nega a outro titular que não concedeu', async () => {
    const { f, delegationId } = await withDelegation();
    await expectOrgError(revokeDelegation(f.db, delegationId, await f.personFor('dir2')), 403, 'FORBIDDEN');
    expect(f.state.delegations[0].revokedAt).toBeNull();
  });

  it('revogar de novo não grava auditoria; id inexistente dá 404', async () => {
    const { f, delegationId } = await withDelegation();
    const dir = await f.personFor('dir1');
    await revokeDelegation(f.db, delegationId, dir);
    const logs = f.state.auditLogs.length;
    expect(await revokeDelegation(f.db, delegationId, dir)).toEqual({ alreadyRevoked: true });
    expect(f.state.auditLogs).toHaveLength(logs);
    await expectOrgError(revokeDelegation(f.db, 'nao-existe', dir), 404, 'DELEGATION_NOT_FOUND');
  });
});

describe('nomeação do delegado', () => {
  it('encerra a delegação dele na mesma operação e marca fromDelegation', async () => {
    const f = createFakeOrgDb();
    const { delegationId } = await grantDelegation(f.db, 'DEPT_A', 'a1', await f.personFor('dir1'));

    const res = await appointManager(f.db, 'DEPT_A', 'a1', await f.personFor('pres'));

    expect(res.fromDelegation).toBe(true);
    const d = f.state.delegations.find((x) => x.id === delegationId)!;
    expect(d.revokedAt).toBeInstanceOf(Date);
    expect(d.revokedById).toBe('pres');
    const appointed = f.state.auditLogs.find((l) => l.action === 'UNIT_MANAGER_APPOINTED')!;
    expect(appointed.after).toMatchObject({ fromDelegation: true, delegationId });
  });

  it('nomear outra pessoa não encerra a delegação do assessor', async () => {
    const f = createFakeOrgDb();
    await grantDelegation(f.db, 'DEPT_A', 'a1', await f.personFor('dir1'));
    const res = await appointManager(f.db, 'DEPT_A', 'a2', await f.personFor('pres'));
    expect(res.fromDelegation).toBe(false);
    expect(f.state.delegations[0].revokedAt).toBeNull();
  });
});
