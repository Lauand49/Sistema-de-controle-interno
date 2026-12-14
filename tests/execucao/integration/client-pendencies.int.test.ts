/**
 * home-paineis-demo 2.7 (R4.2, R7.2): pendências do cliente no painel de execução, com Postgres real.
 * Pulado sem `RUN_DB_TESTS=1` + `TEST_DATABASE_URL` (banco `*_test`); rode só com `npm run test:int`.
 *
 * Dados com o prefixo `cpd_`, apagados no início e no fim. O banco pode ter outros projetos, então os asserts
 * olham só as pendências dos projetos deste arquivo.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { RUN_INTEGRATION, assertTestDatabase, testDatabaseUrl } from '../../support/assert-test-db';
import type { Person } from '@/lib/permissions';
import type { DashboardDb } from '@/lib/execucao/dashboard';

type Dash = typeof import('@/lib/execucao/dashboard');
type Actor = Person & { id: string; status: string; globalRole: string | null };
const P = 'cpd_';
const NOW = new Date('2027-03-15T15:00:00.000Z');
const D = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

const presidente: Actor = { id: `${P}pres`, status: 'ATIVO', globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, sectors: [] };
const assessorGente: Actor = { id: `${P}gente`, status: 'ATIVO', globalRole: null, departmentCode: 'GENTE', departmentRole: 'ASSESSOR', sectors: [] };

describe.skipIf(!RUN_INTEGRATION)('execucao-projetos — pendências do cliente no painel (Postgres)', () => {
  let db: PrismaClient;
  let dash: Dash;

  async function cleanup(): Promise<void> {
    await db.project.deleteMany({ where: { cardId: { startsWith: `${P}card` } } });
    await db.card.deleteMany({ where: { id: { startsWith: `${P}card` } } });
    await db.pipe.deleteMany({ where: { id: { startsWith: P } } });
    await db.user.deleteMany({ where: { id: { startsWith: P } } });
  }

  const read = (actor: Actor) => dash.getExecutionDashboard(db as unknown as DashboardDb, actor, '30d', NOW);
  const ours = (list: { projectId: string }[] | undefined, ids: string[]) => (list ?? []).filter((p) => ids.includes(p.projectId));
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const url = assertTestDatabase(testDatabaseUrl(), 'pendências do cliente (TEST_DATABASE_URL)');
    db = new PrismaClient({ datasources: { db: { url } } });
    dash = await import('@/lib/execucao/dashboard');
    await cleanup();
    const [neg, midias, gente] = await Promise.all(
      ['NEGOCIOS', 'MIDIAS', 'GENTE'].map((code) => db.unit.findUniqueOrThrow({ where: { code }, select: { id: true } })),
    );
    await db.user.create({ data: { id: presidente.id, name: 'Presidente cpd', email: 'cpd.pres@scitecjr.com', status: 'ATIVO', globalRole: 'PRESIDENTE' } });
    await db.user.create({
      data: { id: assessorGente.id, name: 'Assessor cpd', email: 'cpd.gente@scitecjr.com', status: 'ATIVO', departmentId: gente.id, departmentRole: 'ASSESSOR' },
    });
    await db.pipe.create({ data: { id: `${P}pipe`, name: 'Funil cpd', unitId: neg.id } });
    await db.phase.create({ data: { id: `${P}phase`, name: 'Ganho', order: 0, pipeId: `${P}pipe` } });

    const project = async (key: string, status: 'EM_ANDAMENTO' | 'CONCLUIDO') => {
      const cardId = `${P}card-${key}`;
      await db.card.create({ data: { id: cardId, title: `[cpd] Projeto ${key}`, phaseId: `${P}phase` } });
      const pr = await db.project.create({
        data: {
          cardId,
          status,
          generalDueDateOriginal: D('2027-06-30'),
          generalDueDateCurrent: D('2027-06-30'),
          completedAt: status === 'CONCLUIDO' ? NOW : null,
          completedValue: status === 'CONCLUIDO' ? '10.00' : null,
        },
      });
      const stage = await db.projectStage.create({
        data: { projectId: pr.id, unitId: midias.id, order: 1, status: 'INICIADA', plannedSize: 5, dueDateOriginal: D('2027-04-30'), dueDateCurrent: D('2027-04-30') },
      });
      ids[key] = pr.id;
      return { projectId: pr.id, stageId: stage.id };
    };

    const open = await project('aberto', 'EM_ANDAMENTO');
    await db.clientPendency.create({
      data: { ...open, reason: 'Cliente não enviou o briefing', startedAt: new Date('2027-03-10T13:00:00.000Z'), startedById: presidente.id },
    });
    await db.clientPendency.create({
      data: {
        ...open,
        reason: 'Pendência já encerrada',
        startedAt: new Date('2027-03-01T13:00:00.000Z'),
        endedAt: new Date('2027-03-03T13:00:00.000Z'),
        startedById: presidente.id,
        endedById: presidente.id,
      },
    });
    // Projeto concluído com pendência ainda aberta: fora (só projetos abertos entram no detalhe).
    const done = await project('concluido', 'CONCLUIDO');
    await db.clientPendency.create({ data: { ...done, reason: 'Esquecida no concluído', startedAt: new Date('2027-03-05T13:00:00.000Z'), startedById: presidente.id } });
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  }, 60_000);

  it('Presidência vê só a pendência aberta do projeto aberto, com projeto, unidade, início e motivo', async () => {
    const dto = await read(presidente);
    expect(ours(dto.detail?.clientPendencies, [ids.aberto, ids.concluido])).toEqual([
      {
        projectId: ids.aberto,
        projectName: '[cpd] Projeto aberto',
        unit: { code: 'MIDIAS', name: expect.any(String) },
        startedAt: '2027-03-10T13:00:00.000Z',
        reason: 'Cliente não enviou o briefing',
      },
    ]);
  });

  it('quem não pode ver o detalhe do projeto não recebe a pendência', async () => {
    const dto = await read(assessorGente);
    expect(ours(dto.detail?.clientPendencies, [ids.aberto, ids.concluido])).toEqual([]);
    expect(JSON.stringify(dto)).not.toContain('Cliente não enviou o briefing');
  });
});
