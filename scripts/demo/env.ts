/**
 * Preparação comum dos scripts de demonstração (`fixtures.ts`, `clean.ts`, `verify.ts`).
 *
 * Regras (AGENTS.md, Requirement 6):
 * - Só `TEST_DATABASE_URL` (ambiente ou `.env.test`); `DATABASE_URL` herdado é IGNORADO e sobrescrito pela URL de
 *   teste, para que `@/lib/prisma` (usado pelas funções reais do repositório) nunca aponte para outro banco.
 * - `assertTestDatabase` antes de abrir qualquer conexão: o nome do banco precisa terminar em `_test`.
 * - A URL nunca é impressa.
 *
 * Este módulo deve ser o PRIMEIRO import de cada script: ele também neutraliza o pacote `server-only` (que lança
 * fora do runtime do Next), como o alias do `vitest.config.ts`.
 */
import Module from 'node:module';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { assertTestDatabase, databaseNameFromUrl, rawTestDatabaseUrl } from '../../tests/support/assert-test-db';

const STUB = path.resolve(__dirname, '../../tests/setup/server-only-stub.ts');
type ResolveFn = (request: string, ...rest: unknown[]) => string;
const mod = Module as unknown as { _resolveFilename: ResolveFn };
const originalResolve = mod._resolveFilename;
mod._resolveFilename = function patched(this: unknown, request: string, ...rest: unknown[]) {
  if (request === 'server-only') return STUB;
  return originalResolve.call(this, request, ...rest);
};

/** URL validada do banco de demonstração (`*_test`). Sobrescreve `DATABASE_URL` do processo com ela. */
export function demoDatabaseUrl(context: string): string {
  const url = assertTestDatabase(rawTestDatabaseUrl(), `demonstração: ${context} (TEST_DATABASE_URL)`);
  process.env.DATABASE_URL = url;
  return url;
}

export function demoDatabaseName(url: string): string {
  return databaseNameFromUrl(url) ?? '?';
}

/** Cliente próprio, sempre com a URL de teste explícita; confere no servidor o banco conectado. */
export async function openDemoDb(context: string): Promise<{ url: string; db: PrismaClient }> {
  const url = demoDatabaseUrl(context);
  const db = new PrismaClient({ datasources: { db: { url } } });
  const [{ current }] = await db.$queryRaw<{ current: string }[]>`SELECT current_database() AS current`;
  assertTestDatabase(`postgres://x/${current}`, `demonstração: ${context} (banco conectado)`);
  return { url, db };
}

/** Confere o banco do `prisma` global (o das funções reais) antes de usá-lo para escrever. */
export async function assertGlobalPrismaIsTest(context: string): Promise<void> {
  assertTestDatabase(process.env.DATABASE_URL, `demonstração: ${context} (DATABASE_URL fixada)`);
  const { prisma } = await import('@/lib/prisma');
  const [{ current }] = await prisma.$queryRaw<{ current: string }[]>`SELECT current_database() AS current`;
  assertTestDatabase(`postgres://x/${current}`, `demonstração: ${context} (prisma global)`);
}
