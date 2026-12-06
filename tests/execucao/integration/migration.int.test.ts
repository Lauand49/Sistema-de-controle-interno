/**
 * Teste de integração da migração `20261205160857_execucao_projetos` (Tarefa 3.4).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`; `npm run test:int`).
 *
 * Fluxo: cria um banco descartável (`execmig_*_test`) no mesmo servidor de `TEST_DATABASE_URL`,
 * aplica as migrações anteriores (cópia de `prisma/migrations` sem a migração testada, num diretório
 * temporário), insere gerentes legados por SQL, aplica a migração nova com `prisma migrate deploy`
 * e verifica backfill, idempotência, índices únicos e a estrutura inicial D-16. O banco descartável
 * é removido no fim; nenhum outro banco é lido ou alterado.
 * Requisitos: 11.2, 12.2, 12.5.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { RUN_INTEGRATION, assertTestDatabase, testDatabaseUrl } from '../../support/assert-test-db';

const ROOT = path.resolve(__dirname, '../../..');
const NEW_MIGRATION = '20261205160857_execucao_projetos';

const LEGACY_INDEXES = [
  'User_one_manager_per_department',
  'SectorMember_one_manager_per_sector',
  'MiningRun_one_active_per_author_params',
];

type Row = Record<string, unknown>;

function deploy(schemaPath: string, url: string): void {
  assertTestDatabase(url, 'migrate deploy de teste');
  execFileSync('npx', ['prisma', 'migrate', 'deploy', '--schema', schemaPath], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}

/** Instruções do bloco de backfill/carga inicial da migração (após os índices parciais). */
function seedStatementsFromMigration(): string[] {
  const sql = fs.readFileSync(path.join(ROOT, 'prisma/migrations', NEW_MIGRATION, 'migration.sql'), 'utf8');
  const start = sql.indexOf('INSERT INTO "UnitManagerAssignment"');
  expect(start, 'bloco de backfill encontrado na migração').toBeGreaterThan(-1);
  return sql
    .slice(start)
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function expectRejects(p: Promise<unknown>, label: string): Promise<void> {
  await expect(p, label).rejects.toThrow();
}

describe.skipIf(!RUN_INTEGRATION)('execucao-projetos — migração aditiva (Postgres)', () => {
  const dbName = `execmig_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}_test`;
  let admin: PrismaClient | null = null;
  let db: PrismaClient | null = null;
  let tmpDir: string | null = null;
  let created = false;
  let indexesBefore: { indexname: string; indexdef: string }[] = [];
  let checksBefore: string[] = [];
  let unitsBefore: Row[] = [];
  let usersBefore: Row[] = [];

  beforeAll(async () => {
    const baseUrl = assertTestDatabase(testDatabaseUrl(), 'migração de teste (servidor)');
    const url = new URL(baseUrl);
    url.pathname = `/${dbName}`;
    // O banco descartável também precisa ser `*_test` antes de qualquer CREATE/DROP DATABASE.
    const testUrl = assertTestDatabase(url.toString(), 'migração de teste (banco descartável)');

    admin = new PrismaClient({ datasources: { db: { url: baseUrl } } });
    await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    created = true;

    // Migrações anteriores à testada, num diretório temporário.
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'execmig-'));
    const schemaPath = path.join(tmpDir, 'schema.prisma');
    fs.copyFileSync(path.join(ROOT, 'prisma/schema.prisma'), schemaPath);
    fs.cpSync(path.join(ROOT, 'prisma/migrations'), path.join(tmpDir, 'migrations'), {
      recursive: true,
      filter: (src) => !/^\d{14}_/.test(path.basename(src)) || path.basename(src) < NEW_MIGRATION,
    });
    deploy(schemaPath, testUrl);

    db = new PrismaClient({ datasources: { db: { url: testUrl } } });
    await seedLegacyManagers(db);

    indexesBefore = await db.$queryRawUnsafe(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`,
    );
    checksBefore = (
      await db.$queryRawUnsafe<{ conname: string }[]>(`SELECT conname FROM pg_constraint WHERE contype = 'c'`)
    ).map((r) => r.conname);
    unitsBefore = await db.$queryRawUnsafe<Row[]>(`SELECT id, code, name, type::text AS type FROM "Unit" ORDER BY code`);
    usersBefore = await db.$queryRawUnsafe<Row[]>(
      `SELECT id, name, email, "departmentId", "departmentRole"::text AS "departmentRole" FROM "User" ORDER BY id`,
    );

    // Aplica a migração testada.
    fs.cpSync(path.join(ROOT, 'prisma/migrations', NEW_MIGRATION), path.join(tmpDir, 'migrations', NEW_MIGRATION), {
      recursive: true,
    });
    // Conexão nova: instruções preparadas antes da migração têm o formato antigo das tabelas.
    await db.$disconnect();
    deploy(schemaPath, testUrl);
    db = new PrismaClient({ datasources: { db: { url: testUrl } } });
  }, 240_000);

  afterAll(async () => {
    await db?.$disconnect();
    if (admin) {
      if (created) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      await admin.$disconnect();
    }
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }, 60_000);

  async function assignments(): Promise<{ code: string; userId: string }[]> {
    return db!.$queryRawUnsafe(
      `SELECT u."code" AS code, a."userId" AS "userId"
         FROM "UnitManagerAssignment" a JOIN "Unit" u ON u."id" = a."unitId" ORDER BY u."code"`,
    );
  }

  it('o backfill reproduz exatamente os gerentes legados (departamento e setor)', async () => {
    expect(await assignments()).toEqual([
      { code: 'DADOS_INTELIGENCIA', userId: 'exm_u1' },
      { code: 'MIDIAS', userId: 'exm_u2' },
      { code: 'NEGOCIOS', userId: 'exm_u1' },
      { code: 'TEC_SOFTWARE', userId: 'exm_u3' },
    ]);
  });

  it('reaplicar o backfill e a carga inicial é idempotente', async () => {
    const count = async (t: string) =>
      (await db!.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${t}"`))[0]!.n;
    const before = { a: await count('UnitManagerAssignment'), r: await count('OrgRole'), h: await count('OrgRoleHolder') };
    const assignmentsBefore = await assignments();
    const unitRolesBefore = await db!.$queryRawUnsafe<Row[]>(
      `SELECT "code", "reportsToRoleId" FROM "Unit" ORDER BY "code"`,
    );

    for (const stmt of seedStatementsFromMigration()) await db!.$executeRawUnsafe(stmt);

    expect(await count('UnitManagerAssignment')).toBe(before.a);
    expect(await count('OrgRole')).toBe(before.r);
    expect(await count('OrgRoleHolder')).toBe(before.h);
    expect(await assignments()).toEqual(assignmentsBefore);
    expect(await db!.$queryRawUnsafe(`SELECT "code", "reportsToRoleId" FROM "Unit" ORDER BY "code"`)).toEqual(
      unitRolesBefore,
    );
  });

  it('não altera unidades nem usuários existentes e mantém índices e CHECKs anteriores', async () => {
    expect(await db!.$queryRawUnsafe(`SELECT id, code, name, type::text AS type FROM "Unit" ORDER BY code`)).toEqual(
      unitsBefore,
    );
    expect(
      await db!.$queryRawUnsafe(
        `SELECT id, name, email, "departmentId", "departmentRole"::text AS "departmentRole" FROM "User" ORDER BY id`,
      ),
    ).toEqual(usersBefore);

    const after = await db!.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'`,
    );
    const afterMap = new Map(after.map((i) => [i.indexname, i.indexdef]));
    for (const idx of indexesBefore) expect(afterMap.get(idx.indexname), idx.indexname).toBe(idx.indexdef);
    for (const name of LEGACY_INDEXES) expect(afterMap.get(name), name).toMatch(/WHERE/);
    for (const name of ['Project_one_open_per_card', 'ManagerDelegation_one_active_per_unit', 'OrgRoleHolder_active']) {
      expect(afterMap.get(name), name).toMatch(/WHERE/);
    }

    const checksAfter = (
      await db!.$queryRawUnsafe<{ conname: string }[]>(`SELECT conname FROM pg_constraint WHERE contype = 'c'`)
    ).map((r) => r.conname);
    expect(checksBefore.length).toBeGreaterThan(0);
    for (const c of checksBefore) expect(checksAfter).toContain(c);
  });

  it('rejeita um segundo gerente oficial para a mesma unidade', async () => {
    await expectRejects(
      db!.$executeRawUnsafe(
        `INSERT INTO "UnitManagerAssignment" (id, "unitId", "userId", "updatedAt")
         SELECT 'exm_dup', "id", 'exm_u2', now() FROM "Unit" WHERE "code" = 'NEGOCIOS'`,
      ),
      'gerente oficial duplicado',
    );
  });

  it('rejeita duas delegações ativas na mesma unidade e aceita uma nova após revogar', async () => {
    const unit = `(SELECT "id" FROM "Unit" WHERE "code" = 'GENTE')`;
    await db!.$executeRawUnsafe(
      `INSERT INTO "ManagerDelegation" (id, "unitId", "delegateId", "grantedById") VALUES ('exm_d1', ${unit}, 'exm_u3', 'exm_u1')`,
    );
    await expectRejects(
      db!.$executeRawUnsafe(
        `INSERT INTO "ManagerDelegation" (id, "unitId", "delegateId", "grantedById") VALUES ('exm_d2', ${unit}, 'exm_u2', 'exm_u1')`,
      ),
      'segunda delegação ativa',
    );
    await db!.$executeRawUnsafe(
      `UPDATE "ManagerDelegation" SET "revokedAt" = now(), "revokedById" = 'exm_u1' WHERE id = 'exm_d1'`,
    );
    await db!.$executeRawUnsafe(
      `INSERT INTO "ManagerDelegation" (id, "unitId", "delegateId", "grantedById") VALUES ('exm_d2', ${unit}, 'exm_u2', 'exm_u1')`,
    );
  });

  it('rejeita dois Projects não cancelados para o mesmo Card e aceita novo após cancelar', async () => {
    await db!.$executeRawUnsafe(
      `INSERT INTO "Pipe" (id, name, "unitId", "updatedAt")
       SELECT 'exm_pipe', 'Funil', "id", now() FROM "Unit" WHERE "code" = 'NEGOCIOS'`,
    );
    await db!.$executeRawUnsafe(`INSERT INTO "Phase" (id, name, "order", "pipeId", "updatedAt") VALUES ('exm_ph', 'Fechado', 0, 'exm_pipe', now())`);
    await db!.$executeRawUnsafe(`INSERT INTO "Card" (id, title, "phaseId", "updatedAt") VALUES ('exm_card', 'Cliente', 'exm_ph', now())`);

    const insert = (id: string, status: string) =>
      db!.$executeRawUnsafe(
        `INSERT INTO "Project" (id, "cardId", status, "generalDueDateOriginal", "generalDueDateCurrent", "updatedAt")
         VALUES ('${id}', 'exm_card', '${status}', now(), now(), now())`,
      );

    await insert('exm_p1', 'AGUARDANDO_ALOCACAO');
    await expectRejects(insert('exm_p2', 'EM_ANDAMENTO'), 'segundo Project não cancelado');
    await insert('exm_p_cancelled', 'CANCELADO'); // cancelados não contam
    await db!.$executeRawUnsafe(`UPDATE "Project" SET status = 'CANCELADO' WHERE id = 'exm_p1'`);
    await insert('exm_p2', 'AGUARDANDO_ALOCACAO');
  });

  it('cria a estrutura inicial D-16 sem nenhum titular', async () => {
    const roles = await db!.$queryRawUnsafe<
      { code: string; globalRole: string | null; isProjectAuthority: boolean; reportsTo: string | null }[]
    >(
      `SELECT r."code", r."globalRole"::text AS "globalRole", r."isProjectAuthority", p."code" AS "reportsTo"
         FROM "OrgRole" r LEFT JOIN "OrgRole" p ON p."id" = r."reportsToId" ORDER BY r."code"`,
    );
    expect(roles).toEqual([
      { code: 'DIRETORIA_COMERCIAL', globalRole: null, isProjectAuthority: false, reportsTo: 'PRESIDENCIA' },
      { code: 'DIRETORIA_PROJETOS', globalRole: null, isProjectAuthority: true, reportsTo: 'PRESIDENCIA' },
      { code: 'PRESIDENCIA', globalRole: 'PRESIDENTE', isProjectAuthority: false, reportsTo: null },
      { code: 'VICE_PRESIDENCIA', globalRole: 'VICE_PRESIDENTE', isProjectAuthority: false, reportsTo: 'PRESIDENCIA' },
    ]);

    const units = await db!.$queryRawUnsafe<{ code: string; role: string | null }[]>(
      `SELECT u."code", r."code" AS role FROM "Unit" u LEFT JOIN "OrgRole" r ON r."id" = u."reportsToRoleId" ORDER BY u."code"`,
    );
    expect(Object.fromEntries(units.map((u) => [u.code, u.role]))).toEqual({
      ADMJURFIN: 'VICE_PRESIDENCIA',
      GENTE: 'VICE_PRESIDENCIA',
      NEGOCIOS: 'DIRETORIA_COMERCIAL',
      MIDIAS: 'DIRETORIA_COMERCIAL',
      DESIGN_CONCEPCAO: 'DIRETORIA_PROJETOS',
      TEC_SOFTWARE: 'DIRETORIA_PROJETOS',
      DADOS_INTELIGENCIA: 'DIRETORIA_PROJETOS',
      CIENCIA_CONSULTORIA: 'DIRETORIA_PROJETOS',
      ENG_INOVACAO: 'DIRETORIA_PROJETOS',
    });

    const [{ n }] = await db!.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "OrgRoleHolder"`);
    expect(n).toBe(0);
  });
});

/**
 * Gerentes no formato legado (antes da migração): u1 gerencia o departamento Negócios e o setor
 * Dados e Inteligência; u2 gerencia Mídias; u3 gerencia o setor Tecnologia e Software; u4 é Assessor.
 */
async function seedLegacyManagers(db: PrismaClient): Promise<void> {
  const dept = (code: string) => `(SELECT "id" FROM "Unit" WHERE "code" = '${code}')`;
  const sql = [
    `INSERT INTO "User" (id, name, email, status, "departmentId", "departmentRole", "updatedAt") VALUES
       ('exm_u1', 'Gerente Negócios', 'exm.u1@scitecjr.com', 'ATIVO', ${dept('NEGOCIOS')}, 'GERENTE', now()),
       ('exm_u2', 'Gerente Mídias', 'exm.u2@scitecjr.com', 'ATIVO', ${dept('MIDIAS')}, 'GERENTE', now()),
       ('exm_u3', 'Gerente Setor TI', 'exm.u3@scitecjr.com', 'ATIVO', ${dept('GENTE')}, 'ASSESSOR', now()),
       ('exm_u4', 'Assessor', 'exm.u4@scitecjr.com', 'ATIVO', ${dept('NEGOCIOS')}, 'ASSESSOR', now())`,
    `INSERT INTO "SectorMember" (id, "userId", "unitId", role) VALUES
       ('exm_sm1', 'exm_u1', ${dept('DADOS_INTELIGENCIA')}, 'GERENTE'),
       ('exm_sm2', 'exm_u3', ${dept('TEC_SOFTWARE')}, 'GERENTE'),
       ('exm_sm3', 'exm_u4', ${dept('TEC_SOFTWARE')}, 'MEMBRO')`,
  ];
  for (const s of sql) await db.$executeRawUnsafe(s);
}
