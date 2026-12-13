/**
 * Teste de integração do `manager-service` (Spec execucao-projetos, tarefa 4.10).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`; `npm run test:int`).
 *
 * Usa um `PrismaClient` próprio apontado para `TEST_DATABASE_URL` e injeta a transação (`tx`) nas
 * funções de `lib/org/manager-service.ts` e `lib/org/load.ts`. Os módulos são importados
 * dinamicamente, só quando o teste roda de fato, para que o arquivo pulado nunca carregue `@/lib/prisma`.
 *
 * Dados: usuários com prefixo `exm_` (apagados no início e no fim) e as unidades da carga inicial
 * (NEGOCIOS, GENTE, TEC_SOFTWARE, DESIGN_CONCEPCAO). Antes de cada teste, a gerência oficial, as
 * delegações e o espelho legado (`GERENTE`) dessas quatro unidades são zerados: use um banco descartável.
 *
 * Regras cobertas: a pessoa pertence a um departamento e a vários setores (D-37, D-39, D-48); nomear quem
 * não é membro da unidade é recusado com `MANAGER_NOT_MEMBER`; no máximo uma delegação ativa por unidade.
 * Requisitos: 4.1, 4.2, 4.14, 12.5.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient, type Prisma } from '@prisma/client';
import { RUN_INTEGRATION, assertTestDatabase, testDatabaseUrl } from '../../support/assert-test-db';
import type { Person } from '@/lib/permissions';

type Svc = typeof import('@/lib/org/manager-service');
type Load = typeof import('@/lib/org/load');
type Tx = Prisma.TransactionClient;

const P = 'exm_';
const DEPTS = ['NEGOCIOS', 'GENTE'] as const;
const SECTORS = ['TEC_SOFTWARE', 'DESIGN_CONCEPCAO'] as const;
const UNIT_CODES: string[] = [...DEPTS, ...SECTORS];

const id = (n: string) => `${P}${n}`;

/** Presidente: nomeia e revoga. */
const pres: Person = {
  id: id('pres'),
  status: 'ATIVO',
  globalRole: 'PRESIDENTE',
  departmentCode: null,
  departmentRole: null,
  sectors: [],
};
/** Titular da Diretoria de Projetos: Responsavel_Imediato dos setores em vacância (delega por cobertura). */
const dir: Person = {
  id: id('dir'),
  status: 'ATIVO',
  globalRole: null,
  departmentCode: null,
  departmentRole: null,
  sectors: [],
};

describe.skipIf(!RUN_INTEGRATION)('execucao-projetos — manager-service (Postgres)', () => {
  let db: PrismaClient;
  let svc: Svc;
  let load: Load;
  const unitId: Record<string, string> = {};

  const run = <T>(fn: (tx: Tx) => Promise<T>) => db.$transaction(fn);

  /** Pessoa com `org` calculado na própria transação, como as rotas fazem antes de delegar. */
  const withOrg = async (tx: Tx, person: Person, code: string): Promise<Person> => ({
    ...person,
    org: (await load.loadActorOrgForUnits(tx, person, [code])).org,
  });

  const appoint = (code: string, userId: string, confirmReplace = false) =>
    run((tx) => svc.appointManager(tx, code, userId, pres, { confirmReplace }));

  const grant = (code: string, delegateId: string) =>
    run(async (tx) => svc.grantDelegation(tx, code, delegateId, await withOrg(tx, dir, code), 'Vacância'));

  async function cleanup(): Promise<void> {
    await db.auditLog.deleteMany({
      where: { OR: [{ actorId: { startsWith: P } }, { targetUserId: { startsWith: P } }] },
    });
    await db.managerDelegation.deleteMany({ where: { grantedById: { startsWith: P } } });
    await db.managerDelegation.deleteMany({ where: { delegateId: { startsWith: P } } });
    await db.unitManagerAssignment.deleteMany({ where: { userId: { startsWith: P } } });
    await db.orgRoleHolder.deleteMany({ where: { userId: { startsWith: P } } });
    await db.user.deleteMany({ where: { id: { startsWith: P } } }); // cascata: SectorMember
  }

  /** Zera a gerência (oficial e legada) e as delegações das quatro unidades usadas. */
  async function resetUnits(): Promise<void> {
    const ids = UNIT_CODES.map((c) => unitId[c]);
    await db.auditLog.deleteMany({
      where: { OR: [{ actorId: { startsWith: P } }, { targetUserId: { startsWith: P } }] },
    });
    await db.managerDelegation.deleteMany({ where: { unitId: { in: ids } } });
    await db.unitManagerAssignment.deleteMany({ where: { unitId: { in: ids } } });
    await db.user.updateMany({
      where: { departmentId: { in: ids }, departmentRole: 'GERENTE' },
      data: { departmentRole: 'ASSESSOR' },
    });
    await db.sectorMember.updateMany({ where: { unitId: { in: ids }, role: 'GERENTE' }, data: { role: 'MEMBRO' } });
  }

  /** unitCode -> userId, segundo a gerência oficial. */
  async function officialManagers(): Promise<Record<string, string>> {
    const rows = await db.unitManagerAssignment.findMany({
      where: { unit: { code: { in: UNIT_CODES } } },
      select: { userId: true, unit: { select: { code: true } } },
    });
    return Object.fromEntries(rows.map((r) => [r.unit.code, r.userId]));
  }

  /** unitCode -> userId, segundo as colunas legadas (`User.departmentRole`, `SectorMember.role`). */
  async function legacyManagers(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const users = await db.user.findMany({
      where: { departmentRole: 'GERENTE', departmentId: { in: DEPTS.map((c) => unitId[c]) } },
      select: { id: true, department: { select: { code: true } } },
    });
    for (const u of users) out[u.department!.code] = u.id;
    const members = await db.sectorMember.findMany({
      where: { role: 'GERENTE', unitId: { in: SECTORS.map((c) => unitId[c]) } },
      select: { userId: true, unit: { select: { code: true } } },
    });
    for (const m of members) out[m.unit.code] = m.userId;
    return out;
  }

  const activeDelegations = (code: string) =>
    db.managerDelegation.findMany({ where: { unit: { code }, revokedAt: null } });
  const auditActions = async () =>
    (await db.auditLog.findMany({ where: { actorId: { startsWith: P } }, orderBy: { createdAt: 'asc' } })).map(
      (l) => l.action,
    );

  beforeAll(async () => {
    const url = assertTestDatabase(testDatabaseUrl(), 'manager-service de execução (TEST_DATABASE_URL)');
    db = new PrismaClient({ datasources: { db: { url } } });
    svc = await import('@/lib/org/manager-service');
    load = await import('@/lib/org/load');
    await cleanup();

    for (const u of await db.unit.findMany({ where: { code: { in: UNIT_CODES } }, select: { id: true, code: true } })) {
      unitId[u.code] = u.id;
    }
    for (const c of UNIT_CODES) expect(unitId[c], `unidade ${c} da carga inicial`).toBeTruthy();

    const mk = (n: string, extra: Partial<Prisma.UserUncheckedCreateInput> = {}) => ({
      id: id(n),
      name: `Pessoa ${n}`,
      email: `exm.${n}@scitecjr.com`,
      status: 'ATIVO' as const,
      ...extra,
    });
    await db.user.createMany({
      data: [
        mk('pres', { globalRole: 'PRESIDENTE' }),
        mk('dir'),
        mk('n1', { departmentId: unitId.NEGOCIOS, departmentRole: 'ASSESSOR' }),
        mk('n2', { departmentId: unitId.NEGOCIOS, departmentRole: 'ASSESSOR' }),
        mk('n3', { departmentId: unitId.NEGOCIOS, departmentRole: 'ASSESSOR' }),
        mk('g1', { departmentId: unitId.GENTE, departmentRole: 'ASSESSOR' }),
      ],
    });
    // Setores: n1 em dois (D-48), n2 e n3 em TEC_SOFTWARE, g1 (outro departamento) em DESIGN_CONCEPCAO.
    await db.sectorMember.createMany({
      data: [
        { userId: id('n1'), unitId: unitId.TEC_SOFTWARE },
        { userId: id('n1'), unitId: unitId.DESIGN_CONCEPCAO },
        { userId: id('n2'), unitId: unitId.TEC_SOFTWARE },
        { userId: id('n3'), unitId: unitId.TEC_SOFTWARE },
        { userId: id('g1'), unitId: unitId.DESIGN_CONCEPCAO },
      ],
    });
    const diretoria = await db.orgRole.findUniqueOrThrow({ where: { code: 'DIRETORIA_PROJETOS' }, select: { id: true } });
    await db.orgRoleHolder.create({ data: { roleId: diretoria.id, userId: id('dir'), grantedById: id('pres') } });
  }, 60_000);

  beforeEach(async () => {
    await resetUnits();
  }, 30_000);

  afterAll(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  }, 60_000);

  it('gerente oficial único por unidade: substituir exige confirmação e o banco barra duplicatas', async () => {
    await appoint('NEGOCIOS', id('n1'));
    expect(await officialManagers()).toEqual({ NEGOCIOS: id('n1') });

    // Sem confirmação: 409, nada muda.
    await expect(appoint('NEGOCIOS', id('n3'))).rejects.toMatchObject({ status: 409, code: 'CONFIRM_REPLACE' });
    expect(await officialManagers()).toEqual({ NEGOCIOS: id('n1') });

    // Com confirmação: troca, rebaixa o anterior no espelho legado e audita as duas pontas.
    const res = await appoint('NEGOCIOS', id('n3'), true);
    expect(res.replaced).toMatchObject({ id: id('n1') });
    expect(await officialManagers()).toEqual({ NEGOCIOS: id('n3') });
    expect((await db.user.findUniqueOrThrow({ where: { id: id('n1') } })).departmentRole).toBe('ASSESSOR');
    expect((await db.user.findUniqueOrThrow({ where: { id: id('n3') } })).departmentRole).toBe('GERENTE');
    expect(await auditActions()).toEqual(['UNIT_MANAGER_APPOINTED', 'MANAGER_DEMOTED', 'UNIT_MANAGER_APPOINTED']);

    // Os índices do banco impedem um segundo gerente, oficial ou legado.
    await expect(
      db.unitManagerAssignment.create({ data: { unitId: unitId.NEGOCIOS, userId: id('n2') } }),
    ).rejects.toThrow();
    await expect(
      db.user.update({ where: { id: id('n1') }, data: { departmentRole: 'GERENTE' } }),
    ).rejects.toThrow();
    expect(await officialManagers()).toEqual({ NEGOCIOS: id('n3') });
  });

  it('a mesma pessoa gerencia o seu departamento e os setores de que é membro', async () => {
    await appoint('NEGOCIOS', id('n1'));
    await appoint('TEC_SOFTWARE', id('n1'));
    await appoint('DESIGN_CONCEPCAO', id('n1'));

    expect(await db.unitManagerAssignment.count({ where: { userId: id('n1') } })).toBe(3);
    expect(await officialManagers()).toEqual({
      NEGOCIOS: id('n1'),
      TEC_SOFTWARE: id('n1'),
      DESIGN_CONCEPCAO: id('n1'),
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: id('n1') } })).departmentRole).toBe('GERENTE');
    expect(await legacyManagers()).toEqual(await officialManagers());
  });

  it('nomear quem não é membro da unidade é recusado com MANAGER_NOT_MEMBER e não grava nada', async () => {
    // Departamento que não é o da pessoa.
    await expect(appoint('GENTE', id('n1'))).rejects.toMatchObject({ status: 422, code: 'MANAGER_NOT_MEMBER' });
    await expect(appoint('NEGOCIOS', id('g1'))).rejects.toMatchObject({ status: 422, code: 'MANAGER_NOT_MEMBER' });
    // Setor de que não é membro.
    await expect(appoint('DESIGN_CONCEPCAO', id('n2'))).rejects.toMatchObject({ status: 422, code: 'MANAGER_NOT_MEMBER' });

    expect(await officialManagers()).toEqual({});
    expect(await legacyManagers()).toEqual({});
    expect(await auditActions()).toEqual([]);
    expect((await db.user.findUniqueOrThrow({ where: { id: id('n1') } })).departmentRole).toBe('ASSESSOR');
  });

  it('delegação única ativa por unidade: recusa a segunda, o índice barra a duplicata e revogar libera', async () => {
    const first = await grant('TEC_SOFTWARE', id('n2'));
    expect(await activeDelegations('TEC_SOFTWARE')).toHaveLength(1);

    await expect(grant('TEC_SOFTWARE', id('n3'))).rejects.toMatchObject({
      status: 409,
      code: 'DELEGATION_ALREADY_ACTIVE',
    });
    await expect(
      db.managerDelegation.create({
        data: { unitId: unitId.TEC_SOFTWARE, delegateId: id('n3'), grantedById: id('dir') },
      }),
    ).rejects.toThrow();
    expect(await activeDelegations('TEC_SOFTWARE')).toHaveLength(1);

    // Revogar pela Presidência encerra; repetir não grava nada; então cabe uma nova delegação.
    expect(await run((tx) => svc.revokeDelegation(tx, first.delegationId, pres))).toEqual({ alreadyRevoked: false });
    expect(await run((tx) => svc.revokeDelegation(tx, first.delegationId, pres))).toEqual({ alreadyRevoked: true });
    expect(await activeDelegations('TEC_SOFTWARE')).toHaveLength(0);
    await grant('TEC_SOFTWARE', id('n3'));
    expect(await activeDelegations('TEC_SOFTWARE')).toHaveLength(1);
    expect(await db.managerDelegation.count({ where: { unit: { code: 'TEC_SOFTWARE' } } })).toBe(2); // nunca apagada

    expect(await auditActions()).toEqual([
      'MANAGER_DELEGATION_GRANTED',
      'MANAGER_DELEGATION_REVOKED',
      'MANAGER_DELEGATION_GRANTED',
    ]);
  });

  it('duas delegações simultâneas na mesma unidade: só uma fica ativa', async () => {
    const results = await Promise.allSettled([grant('TEC_SOFTWARE', id('n2')), grant('TEC_SOFTWARE', id('n3'))]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await activeDelegations('TEC_SOFTWARE')).toHaveLength(1);
  });

  it('só delega em unidade em vacância, a assessor membro da própria unidade', async () => {
    // Cobertura "velha" (carregada antes da nomeação): o serviço relê a vacância na transação e recusa com 409.
    const staleDir = await run((tx) => withOrg(tx, dir, 'TEC_SOFTWARE'));
    await appoint('TEC_SOFTWARE', id('n1'));
    await expect(run((tx) => svc.grantDelegation(tx, 'TEC_SOFTWARE', id('n2'), staleDir, 'Vacância'))).rejects.toMatchObject({ status: 409, code: 'UNIT_NOT_VACANT' });
    // Com a pessoa recarregada, a unidade ocupada já nem está na cobertura: 403.
    await expect(grant('TEC_SOFTWARE', id('n2'))).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await resetUnits();
    // g1 não é membro de TEC_SOFTWARE; n1 é gerente de outra unidade (não é Assessor).
    await expect(grant('TEC_SOFTWARE', id('g1'))).rejects.toMatchObject({ status: 422, code: 'DELEGATE_NOT_ELIGIBLE' });
    await appoint('DESIGN_CONCEPCAO', id('n1'));
    await expect(grant('TEC_SOFTWARE', id('n1'))).rejects.toMatchObject({ status: 422, code: 'DELEGATE_NOT_ELIGIBLE' });
    expect(await db.managerDelegation.count({ where: { unitId: unitId.TEC_SOFTWARE } })).toBe(0);
  });

  it('nomear o delegado encerra a delegação e grava o AuditLog', async () => {
    const { delegationId } = await grant('TEC_SOFTWARE', id('n2'));

    const res = await appoint('TEC_SOFTWARE', id('n2'));
    expect(res).toEqual({ replaced: null, fromDelegation: true });

    const delegation = await db.managerDelegation.findUniqueOrThrow({ where: { id: delegationId } });
    expect(delegation.revokedAt).not.toBeNull();
    expect(delegation.revokedById).toBe(id('pres'));
    expect(await activeDelegations('TEC_SOFTWARE')).toHaveLength(0);
    expect(await officialManagers()).toEqual({ TEC_SOFTWARE: id('n2') });

    const logs = await db.auditLog.findMany({ where: { actorId: { startsWith: P } }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['MANAGER_DELEGATION_GRANTED', 'UNIT_MANAGER_APPOINTED']);
    const appointed = logs[1];
    expect(appointed.targetUserId).toBe(id('n2'));
    expect(appointed.unitId).toBe(unitId.TEC_SOFTWARE);
    expect(appointed.after).toMatchObject({ unit: 'TEC_SOFTWARE', role: 'GERENTE', fromDelegation: true, delegationId });
  });

  it('o espelho legado fica coerente com a gerência oficial depois de nomeações, trocas e remoções', async () => {
    await appoint('NEGOCIOS', id('n1'));
    await appoint('TEC_SOFTWARE', id('n1'));
    await appoint('DESIGN_CONCEPCAO', id('g1'));
    await appoint('NEGOCIOS', id('n2'), true); // troca
    await appoint('TEC_SOFTWARE', id('n3'), true); // troca
    await appoint('GENTE', id('g1'));
    await run((tx) => svc.clearManager(tx, 'GENTE', pres));
    await run((tx) => svc.clearAllManagerships(tx, id('n3'), pres, 'Desativação'));
    await appoint('TEC_SOFTWARE', id('n1'));

    const official = await officialManagers();
    expect(official).toEqual({ NEGOCIOS: id('n2'), TEC_SOFTWARE: id('n1'), DESIGN_CONCEPCAO: id('g1') });
    expect(await legacyManagers()).toEqual(official);

    // Reaplicar o backfill da migração (escopo `exm_`) sobre esse estado não cria nem altera nada.
    const before = await db.unitManagerAssignment.findMany({
      where: { userId: { startsWith: P } },
      orderBy: { unitId: 'asc' },
    });
    const like = `${P}%`;
    const insertedDept = await db.$executeRaw`
      INSERT INTO "UnitManagerAssignment" ("id", "unitId", "userId", "appointedAt", "updatedAt")
      SELECT gen_random_uuid()::text, usr."departmentId", usr."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM "User" usr
      WHERE usr."departmentRole" = 'GERENTE' AND usr."departmentId" IS NOT NULL AND usr."id" LIKE ${like}
      ON CONFLICT ("unitId") DO NOTHING`;
    const insertedSector = await db.$executeRaw`
      INSERT INTO "UnitManagerAssignment" ("id", "unitId", "userId", "appointedAt", "updatedAt")
      SELECT gen_random_uuid()::text, sm."unitId", sm."userId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM "SectorMember" sm
      WHERE sm."role" = 'GERENTE' AND sm."userId" LIKE ${like}
      ON CONFLICT ("unitId") DO NOTHING`;
    expect(insertedDept).toBe(0);
    expect(insertedSector).toBe(0);
    const after = await db.unitManagerAssignment.findMany({
      where: { userId: { startsWith: P } },
      orderBy: { unitId: 'asc' },
    });
    expect(after.map((a) => [a.id, a.unitId, a.userId])).toEqual(before.map((a) => [a.id, a.unitId, a.userId]));

    // Quem perdeu a gerência voltou a Assessor/Membro.
    expect((await db.user.findUniqueOrThrow({ where: { id: id('n3') } })).departmentRole).toBe('ASSESSOR');
    expect(
      (await db.sectorMember.findUniqueOrThrow({ where: { userId_unitId: { userId: id('n3'), unitId: unitId.TEC_SOFTWARE } } }))
        .role,
    ).toBe('MEMBRO');
  });
});
