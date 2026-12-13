/**
 * Apoio dos testes de integração do fluxo comercial (spec `fluxo-comercial-funil-dashboard`, tarefas 4.4 e 10.x).
 *
 * Não é um arquivo de teste (o Vitest só descobre `*.test.ts`). Ele só toca o banco de TESTE:
 * usa `TEST_DATABASE_URL` (nunca `DATABASE_URL`) e passa por `assertTestDatabase` antes de qualquer
 * migração, escrita ou limpeza. Sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL`, os testes que o importam
 * ficam pulados (`describe.skipIf(!RUN_INTEGRATION)`); este módulo não abre conexão ao ser importado.
 *
 * Como usar num arquivo `*.int.test.ts` (ver `reunioes-legado.int.test.ts`):
 *
 * ```ts
 * import { RUN_INTEGRATION, authModuleMock, openCommercialDb, createFixtures, cleanupCommercial, callRoute } from './support';
 * vi.mock('@/auth', async () => (await import('./support')).authModuleMock()); // sessão simulada
 * describe.skipIf(!RUN_INTEGRATION)('...', () => {
 *   const prefix = uniquePrefix('meu');                  // todo id criado começa com o prefixo
 *   beforeAll(async () => { ({ db } = await openCommercialDb()); fx = createFixtures(db, prefix); await cleanupCommercial(db, prefix); });
 *   afterAll(async () => { await cleanupCommercial(db, prefix); await db.$disconnect(); });
 * });
 * ```
 *
 * Blocos:
 *  1. Banco: `openCommercialDb` (banco de teste migrado), `createScratchDatabase` (banco descartável para
 *     testar migrações), `cleanupCommercial` (limpeza por prefixo, na ordem das FKs `Restrict`).
 *  2. Rotas: `authModuleMock` + `callRoute` (handler real do App Router com sessão simulada, JSON ou multipart).
 *  3. Dados: `createFixtures(db, prefix)` com builders de usuário, funil classificado, Card, reunião, documento,
 *     anexo PROPOSTA, plano confirmado e Card ganho (`closedWonCard`, pelas funções reais do repositório).
 *  4. Utilitários: `loadRepository`, `pdfBytes`, `expectDbRejects`.
 */
import { execFileSync } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { RUN_INTEGRATION, assertTestDatabase, testDatabaseUrl } from '../../support/assert-test-db';

export { RUN_INTEGRATION, assertTestDatabase };

export const ROOT = path.resolve(__dirname, '../../..');
export const EXECUCAO_MIGRATION = '20261205160857_execucao_projetos';
export const COMMERCIAL_MIGRATION = '20261206034814_fluxo_comercial';

// ───────────────────────────── 1. Banco ─────────────────────────────

/** Aplica `prisma migrate deploy` num banco `*_test`. `schemaPath` opcional (cópia do schema + migrações num diretório temporário). */
export function deployMigrations(url: string, schemaPath?: string): void {
  assertTestDatabase(url, 'migrate deploy de teste');
  execFileSync('npx', ['prisma', 'migrate', 'deploy', ...(schemaPath ? ['--schema', schemaPath] : [])], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
    timeout: 180_000,
  });
}

/** Prefixo único por arquivo/execução. Todo id criado pelos builders começa com ele; a limpeza só apaga o que o tem. */
export function uniquePrefix(label: string): string {
  return `cm_${label}_${Date.now().toString(36)}${randomBytes(2).toString('hex')}_`;
}

export interface CommercialDb {
  url: string;
  db: PrismaClient;
}

/**
 * Abre o banco de teste: valida `TEST_DATABASE_URL` (`*_test`), fixa `process.env.DATABASE_URL` nele (para que
 * `@/lib/prisma`, usado por repositório e rotas, nunca aponte para outro banco), aplica as migrações e devolve um
 * `PrismaClient` próprio. Chame no `beforeAll`. Desconecte o `db` no `afterAll`.
 */
export async function openCommercialDb(): Promise<CommercialDb> {
  const url = assertTestDatabase(testDatabaseUrl(), 'fluxo comercial (TEST_DATABASE_URL)');
  process.env.DATABASE_URL = url;
  deployMigrations(url);
  const db = new PrismaClient({ datasources: { db: { url } } });
  return { url, db };
}

type Repo = typeof import('@/lib/commercial/repository');

/** Importa o repositório comercial só depois de confirmar que `DATABASE_URL` é o banco de teste (o repositório usa o `prisma` global). */
export async function loadRepository(): Promise<Repo> {
  assertTestDatabase(process.env.DATABASE_URL, 'repositório comercial (DATABASE_URL já fixada em teste)');
  return import('@/lib/commercial/repository');
}

export interface ScratchDatabase {
  name: string;
  url: string;
  db: PrismaClient;
  /** Aplica as migrações presentes no diretório temporário. */
  deploy(): void;
  /** Copia uma migração de `prisma/migrations` para o diretório temporário (e reabre o cliente, p/ não reutilizar instruções preparadas). */
  addMigration(name: string): Promise<void>;
  /** Apaga o banco descartável. Idempotente. */
  dispose(): Promise<void>;
}

/**
 * Cria um banco descartável `<label>_<ts>_<rand>_test` no MESMO servidor de `TEST_DATABASE_URL` e prepara um schema com as
 * migrações de `prisma/migrations` anteriores a `migrationsBefore` (exclusivo; sem o argumento, todas). Serve para testar
 * migrações: insira dados legados, `addMigration(...)`, `deploy()` e compare. Nenhum outro banco é lido ou alterado.
 */
export async function createScratchDatabase(label: string, migrationsBefore?: string): Promise<ScratchDatabase> {
  const baseUrl = assertTestDatabase(testDatabaseUrl(), 'banco descartável (servidor)');
  const name = `${label}_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}_test`;
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${name}`;
  const url = assertTestDatabase(parsed.toString(), 'banco descartável');
  const admin = new PrismaClient({ datasources: { db: { url: baseUrl } } });
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`));
  const schemaPath = path.join(tmpDir, 'schema.prisma');
  fs.copyFileSync(path.join(ROOT, 'prisma/schema.prisma'), schemaPath);
  fs.cpSync(path.join(ROOT, 'prisma/migrations'), path.join(tmpDir, 'migrations'), {
    recursive: true,
    filter: (src) => {
      const base = path.basename(src);
      return !migrationsBefore || !/^\d{14}_/.test(base) || base < migrationsBefore;
    },
  });
  let db = new PrismaClient({ datasources: { db: { url } } });
  let disposed = false;
  return {
    name,
    url,
    get db() {
      return db;
    },
    deploy: () => deployMigrations(url, schemaPath),
    async addMigration(migration: string) {
      fs.cpSync(path.join(ROOT, 'prisma/migrations', migration), path.join(tmpDir, 'migrations', migration), { recursive: true });
      await db.$disconnect();
      db = new PrismaClient({ datasources: { db: { url } } });
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      await db.$disconnect().catch(() => undefined);
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => undefined);
      await admin.$disconnect();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  } as ScratchDatabase;
}

/**
 * Apaga tudo o que um prefixo criou, na ordem exigida pelas FKs `Restrict` (Project, CommercialEvent e CardMeeting
 * bloqueiam a exclusão do Card; OrgRoleHolder.grantedBy bloqueia a do usuário). Chame no início e no fim do arquivo.
 */
export async function cleanupCommercial(db: PrismaClient, prefix: string): Promise<void> {
  assertTestDatabase(process.env.DATABASE_URL, 'limpeza de fluxo comercial');
  const cards = await db.card.findMany({ where: { phase: { pipeId: { startsWith: prefix } } }, select: { id: true } });
  const cardIds = cards.map((card) => card.id);
  if (cardIds.length) {
    await db.project.deleteMany({ where: { cardId: { in: cardIds } } }); // cascata: etapas, equipe, eventos, pendências
    await db.commercialEvent.deleteMany({ where: { cardId: { in: cardIds } } });
    await db.cardMeeting.deleteMany({ where: { cardId: { in: cardIds } } }); // cascata: documentos de reunião
    await db.card.deleteMany({ where: { id: { in: cardIds } } }); // cascata: valores, atividades, anexos, plano
  }
  await db.pipe.deleteMany({ where: { id: { startsWith: prefix } } }); // cascata: fases e campos
  await db.orgRoleHolder.deleteMany({ where: { OR: [{ userId: { startsWith: prefix } }, { grantedById: { startsWith: prefix } }] } });
  await db.user.deleteMany({ where: { id: { startsWith: prefix } } });
}

// ───────────────────────────── 2. Rotas ─────────────────────────────

/** Sessão simulada por requisição (AsyncLocalStorage). `callRoute` a preenche; o `@/auth` mockado a lê. */
export const sessionStore = new AsyncLocalStorage<string | null>();

/** Corpo do `vi.mock('@/auth', ...)`: `auth()` devolve `{ user: { id } }` da sessão corrente, ou `null`. O `withAuth` real lê o ator do banco. */
export function authModuleMock() {
  return {
    auth: async () => {
      const id = sessionStore.getStore();
      return id ? { user: { id } } : null;
    },
  };
}

type AnyHandler = (req: Request, ctx: { params: Record<string, string> }) => Promise<Response>;

export interface RouteResult {
  status: number;
  body: any;
  headers: Headers;
  /** Bytes da resposta, para rotas que devolvem arquivos. */
  raw: Uint8Array;
}

/**
 * Invoca o handler real de uma rota como `userId` (`null` = sem sessão). `json` envia JSON; `form` envia multipart.
 * Ex.: `callRoute(u.id, hideRoute.POST, { params: { id, meetingId }, json: { justification: 'x' } })`.
 */
export async function callRoute(
  userId: string | null,
  handler: unknown,
  opts: { method?: string; path?: string; json?: unknown; form?: FormData; params?: Record<string, string> } = {},
): Promise<RouteResult> {
  const method = opts.method ?? (opts.json !== undefined || opts.form ? 'POST' : 'GET');
  const init: RequestInit = { method };
  if (opts.json !== undefined) {
    init.body = JSON.stringify(opts.json);
    init.headers = { 'content-type': 'application/json' };
  } else if (opts.form) {
    init.body = opts.form;
  }
  const req = new Request(`http://localhost${opts.path ?? '/api/cards'}`, init);
  const res = await sessionStore.run(userId, () => (handler as AnyHandler)(req, { params: opts.params ?? {} }));
  const raw = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(raw);
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* corpo não-JSON */
  }
  return { status: res.status, body, headers: res.headers, raw };
}

/** Formulário multipart com o campo `file` (o que as rotas de anexo e de documento do diagnóstico leem). */
export function fileForm(bytes: Uint8Array, fileName: string, mimeType = 'application/pdf'): FormData {
  const form = new FormData();
  form.set('file', new File([bytes as BlobPart], fileName, { type: mimeType }));
  return form;
}

// ───────────────────────────── 4. Utilitários ─────────────────────────────

/** PDF mínimo reconhecido pela assinatura `%PDF-`. `seed` torna o conteúdo distinguível entre arquivos. */
export function pdfBytes(seed = 'doc'): Uint8Array {
  return new TextEncoder().encode(`%PDF-1.4\n% ${seed}\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n`);
}

/** Espera que a operação falhe no banco e que a mensagem cite o código SQLSTATE ou o nome da constraint/índice. */
export async function expectDbRejects(operation: Promise<unknown>, expected: { sqlstate?: string; name?: string }, label: string): Promise<void> {
  let message = '';
  try {
    await operation;
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message, `${label}: a operação deveria ser recusada pelo banco`).not.toBe('');
  const matches = (expected.sqlstate && message.includes(expected.sqlstate)) || (expected.name && message.includes(expected.name));
  expect(matches, `${label}: mensagem inesperada: ${message}`).toBeTruthy();
}

// ───────────────────────────── 3. Dados ─────────────────────────────

export type StageKey = 'REUNIAO_MARCADA' | 'RD' | 'RP' | 'GANHO' | 'PERDIDO';
export type UserKind = 'PRESIDENTE' | 'VICE' | 'ASSESSOR' | 'DIRETORIA_PROJETOS';

export interface UserFixture {
  id: string;
  name: string;
  email: string;
}

export interface FunnelFixture {
  pipeId: string;
  unitCode: string;
  unitId: string;
  /** Etapas por tipo, em ordem 0..4 (REUNIAO_MARCADA, RD, RP, GANHO, PERDIDO); GANHO e PERDIDO são finais. */
  phases: Record<StageKey, { id: string; order: number }>;
  /** Campo `diagnostic_conclusions` (opcional, texto) da etapa RD. */
  diagnosticFieldId: string;
}

export interface CardFixture {
  id: string;
  title: string;
}

export interface ClosedWonFixture {
  card: CardFixture;
  rdMeetingId: string;
  rpMeetingId: string;
  planId: string;
  /** Linha do PDF da proposta (versão 1). */
  proposalId: string;
  /** Presente só com `diagnosticDocument: true`. */
  diagnosticDocumentId: string | null;
  diagnosticDocumentBytes: Uint8Array | null;
}

/** Instante estável usado pelos builders (dias a partir de 2027-03-01 12:00 UTC). */
export const T0 = new Date('2027-03-01T12:00:00.000Z');
export const at = (days: number): Date => new Date(T0.getTime() + days * 86_400_000);

export function createFixtures(db: PrismaClient, prefix: string) {
  let seq = 0;
  const next = (kind: string) => `${prefix}${kind}${++seq}`;
  let directorGrantor: UserFixture | null = null;

  async function unit(code: string) {
    return db.unit.findUniqueOrThrow({ where: { code }, select: { id: true, code: true } });
  }

  /**
   * Cria uma pessoa ATIVA. `PRESIDENTE`/`VICE`: cargo global, sem departamento (editam qualquer unidade).
   * `ASSESSOR`: assessor do departamento `unitCode` (padrão NEGOCIOS). `DIRETORIA_PROJETOS`: titular ativo do papel
   * `DIRETORIA_PROJETOS` (OrgRoleHolder concedido por um Presidente criado sob o mesmo prefixo).
   */
  async function user(kind: UserKind = 'PRESIDENTE', opts: { name?: string; unitCode?: string } = {}): Promise<UserFixture> {
    const id = next('u');
    const name = opts.name ?? `Pessoa ${kind} ${seq}`;
    const email = `${id}@commercial-int.test`;
    const base = { id, name, email, status: 'ATIVO' as const };
    if (kind === 'PRESIDENTE' || kind === 'VICE') {
      await db.user.create({ data: { ...base, globalRole: kind === 'PRESIDENTE' ? 'PRESIDENTE' : 'VICE_PRESIDENTE' } });
    } else if (kind === 'ASSESSOR') {
      const dept = await unit(opts.unitCode ?? 'NEGOCIOS');
      await db.user.create({ data: { ...base, departmentId: dept.id, departmentRole: 'ASSESSOR' } });
    } else {
      directorGrantor ??= await user('PRESIDENTE', { name: 'Presidente (concede a Diretoria)' });
      const role = await db.orgRole.findUniqueOrThrow({ where: { code: 'DIRETORIA_PROJETOS' }, select: { id: true } });
      await db.user.create({ data: base });
      await db.orgRoleHolder.create({ data: { roleId: role.id, userId: id, grantedById: directorGrantor.id } });
    }
    return { id, name, email };
  }

  /** Funil de vendas classificado (uma etapa por tipo oficial) na unidade `unitCode` (padrão NEGOCIOS). */
  async function funnel(opts: { unitCode?: string } = {}): Promise<FunnelFixture> {
    const owner = await unit(opts.unitCode ?? 'NEGOCIOS');
    const pipeId = next('pipe');
    await db.pipe.create({ data: { id: pipeId, name: `Funil ${seq}`, unitId: owner.id } });
    const spec: { key: StageKey; name: string; isFinal: boolean }[] = [
      { key: 'REUNIAO_MARCADA', name: 'Reunião marcada', isFinal: false },
      { key: 'RD', name: 'Reunião de diagnóstico', isFinal: false },
      { key: 'RP', name: 'Reunião de proposta', isFinal: false },
      { key: 'GANHO', name: 'Ganho', isFinal: true },
      { key: 'PERDIDO', name: 'Perdido', isFinal: true },
    ];
    const phases = {} as FunnelFixture['phases'];
    for (const [order, item] of spec.entries()) {
      const id = next('phase');
      await db.phase.create({ data: { id, name: item.name, order, pipeId, isFinal: item.isFinal, stageType: item.key } });
      phases[item.key] = { id, order };
    }
    const diagnosticFieldId = next('field');
    await db.field.create({ data: { id: diagnosticFieldId, name: 'diagnostic_conclusions', label: 'Conclusão do diagnóstico', type: 'TEXTAREA', phaseId: phases.RD.id } });
    return { pipeId, unitCode: owner.code, unitId: owner.id, phases, diagnosticFieldId };
  }

  /** Card na etapa `stage` do funil. `createdDirectlyInRp` só faz sentido com `stage: 'RP'`. */
  async function card(f: FunnelFixture, stage: StageKey, opts: { title?: string; createdDirectlyInRp?: boolean } = {}): Promise<CardFixture> {
    const id = next('card');
    const title = opts.title ?? `Cliente ${seq}`;
    await db.card.create({ data: { id, title, phaseId: f.phases[stage].id, createdDirectlyInRp: opts.createdDirectlyInRp ?? false } });
    return { id, title };
  }

  /** Reunião gravada direto no banco (sem passar pela janela de etapas, para montar cenários). */
  async function meeting(cardId: string, type: 'RD' | 'RP', actor: UserFixture, opts: { scheduledAt?: Date | null; heldAt?: Date | null; createdAt?: Date; notes?: string } = {}) {
    return db.cardMeeting.create({
      data: { id: next('mtg'), cardId, type, scheduledAt: opts.scheduledAt ?? null, heldAt: opts.heldAt ?? null, notes: opts.notes ?? null, createdById: actor.id, createdByName: actor.name, ...(opts.createdAt ? { createdAt: opts.createdAt } : {}) },
    });
  }

  /** Documento do diagnóstico (um por reunião RD). */
  async function diagnosticDocument(cardId: string, meetingId: string, uploader: UserFixture, bytes: Uint8Array = pdfBytes(`diagnostico-${seq}`)) {
    // `version` é a sequência interna por Card (única em cardId+purpose+version), como na rota real.
    const last = await db.cardDocumentAttachment.aggregate({ where: { cardId, purpose: 'DIAGNOSTICO' }, _max: { version: true } });
    return db.cardDocumentAttachment.create({
      data: { id: next('doc'), cardId, meetingId, purpose: 'DIAGNOSTICO', version: (last._max.version ?? 0) + 1, fileName: 'diagnostico.pdf', mimeType: 'application/pdf', sizeBytes: bytes.byteLength, data: Buffer.from(bytes), uploadedById: uploader.id },
    });
  }

  /** Versão `version` do PDF da proposta (`CardDocumentAttachment`, finalidade PROPOSTA). */
  async function proposalAttachment(cardId: string, version: number, uploader: UserFixture, bytes: Uint8Array = pdfBytes(`proposta-v${version}`)) {
    return db.cardDocumentAttachment.create({
      data: { id: next('prop'), cardId, purpose: 'PROPOSTA', version, fileName: `proposta-v${version}.pdf`, mimeType: 'application/pdf', sizeBytes: bytes.byteLength, data: Buffer.from(bytes), uploadedById: uploader.id },
    });
  }

  /** Anexo legado de proposta (`CardAttachment`, um por Card): dado de teste que o fluxo novo ignora (D-59). */
  async function legacyAttachment(cardId: string, uploader: UserFixture) {
    const bytes = pdfBytes('legado');
    return db.cardAttachment.create({ data: { id: next('legacy'), cardId, fileName: 'legado.pdf', mimeType: 'application/pdf', sizeBytes: bytes.byteLength, data: Buffer.from(bytes), uploadedById: uploader.id } });
  }

  /** Plano do projeto (padrão: confirmado) com uma linha por unidade, na ordem dada. Prazos em 2030-04 (sempre no futuro). */
  async function plan(cardId: string, by: UserFixture, opts: { unitCodes?: string[]; confirmed?: boolean } = {}) {
    const unitCodes = opts.unitCodes ?? ['TEC_SOFTWARE', 'DESIGN_CONCEPCAO'];
    const confirmed = opts.confirmed ?? true;
    const units = await db.unit.findMany({ where: { code: { in: unitCodes } }, select: { id: true, code: true } });
    const idByCode = new Map(units.map((u) => [u.code, u.id]));
    return db.cardProjectPlan.create({
      data: {
        id: next('plan'),
        cardId,
        generalDueDate: new Date('2030-04-30T12:00:00.000Z'),
        confirmed,
        confirmedAt: confirmed ? T0 : null,
        confirmedById: confirmed ? by.id : null,
        units: { create: unitCodes.map((code, index) => ({ id: next('pu'), unitId: idByCode.get(code)!, order: index + 1, plannedSize: 2 + index, dueDate: new Date(`2030-04-${String(10 + index * 5).padStart(2, '0')}T12:00:00.000Z`), source: 'MANUAL' })) },
      },
      include: { units: { orderBy: { order: 'asc' } } },
    });
  }

  /**
   * Leva um Card novo de REUNIAO_MARCADA a GANHO pelas funções REAIS do repositório (`moveCommercialCard`), deixando
   * `CLOSED_WON`, `RP_CONCLUDED`, o Projeto (AGUARDANDO_ALOCACAO) e o plano confirmado. Reuniões, PDF da proposta e plano
   * são gravados direto no banco; só as movimentações passam pelo gate e pelo motor.
   * `diagnosticDocument: true` anexa um documento (bytes distintos) à reunião RD antes da saída da RD.
   */
  async function closedWonCard(f: FunnelFixture, actor: UserFixture, opts: { diagnosticDocument?: boolean; value?: string; unitCodes?: string[] } = {}): Promise<ClosedWonFixture> {
    const repo = await loadRepository();
    const value = opts.value ?? '5000.00';
    const actorRef = { id: actor.id, name: actor.name };
    const c = await card(f, 'REUNIAO_MARCADA');
    const rd = await meeting(c.id, 'RD', actor, { scheduledAt: at(1), heldAt: at(2) });
    await repo.moveCommercialCard({ cardId: c.id, targetPhaseId: f.phases.RD.id, actor: actorRef });
    let documentId: string | null = null;
    let documentBytes: Uint8Array | null = null;
    if (opts.diagnosticDocument) {
      documentBytes = pdfBytes(`diagnostico-${c.id}`);
      documentId = (await diagnosticDocument(c.id, rd.id, actor, documentBytes)).id;
    }
    await repo.moveCommercialCard({ cardId: c.id, targetPhaseId: f.phases.RP.id, fieldValues: { [f.diagnosticFieldId]: 'Conclusões do diagnóstico.' }, actor: actorRef });
    const rp = await meeting(c.id, 'RP', actor, { scheduledAt: at(4), heldAt: at(5) });
    const proposal = await proposalAttachment(c.id, 1, actor);
    const planRow = await plan(c.id, actor, { unitCodes: opts.unitCodes });
    await repo.moveCommercialCard({ cardId: c.id, targetPhaseId: f.phases.GANHO.id, originalProposalValue: value, finalNegotiatedValue: value, actor: actorRef });
    return { card: c, rdMeetingId: rd.id, rpMeetingId: rp.id, planId: planRow.id, proposalId: proposal.id, diagnosticDocumentId: documentId, diagnosticDocumentBytes: documentBytes };
  }

  return { user, funnel, card, meeting, diagnosticDocument, proposalAttachment, legacyAttachment, plan, closedWonCard };
}

export type Fixtures = ReturnType<typeof createFixtures>;
