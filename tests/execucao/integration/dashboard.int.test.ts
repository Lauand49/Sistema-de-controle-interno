/**
 * Teste de integração do painel de execução (Tarefa 10.2; R10.1 a R10.8).
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`; `npm run test:int`).
 *
 * Os dados usam o prefixo `exd_` e são apagados no início e no fim. Como o banco pode ter outros
 * projetos, os asserts comparam a diferença contra uma leitura-base feita com o mesmo `now`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { RUN_INTEGRATION, assertTestDatabase, testDatabaseUrl } from '../../support/assert-test-db';
import type { Person } from '@/lib/permissions';
import type { DashboardDb } from '@/lib/execucao/dashboard';
type Dash = typeof import('@/lib/execucao/dashboard');
const P = 'exd_';
const NOW = new Date('2027-03-15T15:00:00.000Z'); // 12:00 em São Paulo
const presidente: Person & { id: string; status: string; globalRole: string | null } = {
  id: `${P}u1`,
  status: 'ATIVO',
  globalRole: 'PRESIDENTE',
  departmentCode: null,
  departmentRole: null,
  sectors: [],
};
describe.skipIf(!RUN_INTEGRATION)('execucao-projetos — painel (Postgres)', () => {
  let db: PrismaClient;
  let dash: Dash;
  let seq = 0;
  async function cleanup(): Promise<void> {
    await db.project.deleteMany({ where: { cardId: { startsWith: `${P}card` } } });
    await db.card.deleteMany({ where: { id: { startsWith: `${P}card` } } });
    await db.pipe.deleteMany({ where: { id: { startsWith: P } } });
    await db.user.deleteMany({ where: { id: { startsWith: P } } });
  }
  async function addProject(status: 'CONCLUIDO' | 'CANCELADO', completedAt: Date | null, value: string | null) {
    const cardId = `${P}card${++seq}`;
    await db.card.create({ data: { id: cardId, title: `Cliente ${seq}`, phaseId: `${P}phase` } });
    await db.project.create({
      data: {
        cardId,
        status,
        generalDueDateOriginal: new Date('2027-06-30T12:00:00.000Z'),
        generalDueDateCurrent: new Date('2027-06-30T12:00:00.000Z'),
        completedAt,
        completedValue: value,
        cancelledAt: status === 'CANCELADO' ? NOW : null,
      },
    });
  }
  const read = () => dash.getExecutionDashboard(db as unknown as DashboardDb, presidente, '7d', NOW);
  beforeAll(async () => {
    const url = assertTestDatabase(testDatabaseUrl(), 'painel de execução (TEST_DATABASE_URL)');
    db = new PrismaClient({ datasources: { db: { url } } });
    dash = await import('@/lib/execucao/dashboard');
    await cleanup();
    const unit = await db.unit.findUniqueOrThrow({ where: { code: 'NEGOCIOS' }, select: { id: true } });
    await db.user.create({
      data: { id: `${P}u1`, name: 'Presidente exd', email: 'exd.u1@scitecjr.com', status: 'ATIVO' },
    });
    await db.pipe.create({ data: { id: `${P}pipe`, name: 'Funil exd', unitId: unit.id } });
    await db.phase.create({ data: { id: `${P}phase`, name: 'Fechado', order: 0, pipeId: `${P}pipe` } });
  }, 60_000);
  afterAll(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  }, 60_000);
  it('janela em São Paulo, cancelado fora da soma e concluído contado uma vez', async () => {
    const before = await read();
    const baseTotal = Number(before.completedValue.total);
    await addProject('CONCLUIDO', new Date('2027-03-09T03:00:00.000Z'), '10.00'); // primeiro instante da janela
    await addProject('CONCLUIDO', new Date('2027-03-09T02:59:59.999Z'), '20.00'); // fora (1 ms antes)
    await addProject('CONCLUIDO', NOW, '30.00'); // exatamente now
    await addProject('CANCELADO', new Date('2027-03-10T12:00:00.000Z'), '999.00'); // nunca entra
    const after = await read();
    expect(after.completedValue.projects - before.completedValue.projects).toBe(2);
    expect(Number(after.completedValue.total) - baseTotal).toBeCloseTo(40, 2);
    expect(after.statusCounts.concluido - before.statusCounts.concluido).toBe(3);
    expect(after.statusCounts.cancelado - before.statusCounts.cancelado).toBe(1);
    expect(after.total - before.total).toBe(4);
  });
  it('concluído com valor 0.00 conta como projeto e não altera a soma', async () => {
    const before = await read();
    await addProject('CONCLUIDO', new Date('2027-03-12T12:00:00.000Z'), '0.00');
    const after = await read();
    expect(after.completedValue.projects - before.completedValue.projects).toBe(1);
    expect(after.completedValue.total).toBe(before.completedValue.total);
  });
});
