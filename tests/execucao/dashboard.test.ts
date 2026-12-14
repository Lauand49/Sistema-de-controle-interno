/**
 * Painel de execução com dublê de banco (tarefa 10.1; R10.1-R10.8). Sem rede e sem Postgres.
 */
import { describe, it, expect } from 'vitest';
import { getExecutionDashboard, type DashboardDb, type LoadActorOrg } from '@/lib/execucao/dashboard';
import { OrgUnavailableError } from '@/lib/org/errors';
import type { Person } from '@/lib/permissions';

const NOW = new Date('2026-06-15T15:00:00Z'); // 12:00 em São Paulo
const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const stage = (id: string, order: number, code: string, status: string, due: string, team: string[] = []) => ({
  id,
  order,
  status,
  dueDateCurrent: D(due),
  unit: { code, name: code },
  team: team.map((userId) => ({ userId })),
});
const openProject = (id: string, status: string, general: string, stages: ReturnType<typeof stage>[]) => ({
  id,
  status,
  generalDueDateCurrent: D(general),
  card: { title: `Projeto ${id}` },
  stages,
  pendencies: [] as { stageId: string; startedAt: Date; endedAt: Date | null }[],
});

interface Fake {
  counts: Record<string, number>;
  open: ReturnType<typeof openProject>[];
  sum: string | null;
  completed: number;
}
function fakeDb(f: Fake) {
  const calls: { aggregate?: { where: { status: string; completedAt: { gte?: Date; lte: Date } } } } = {};
  const db = {
    project: {
      groupBy: async () => Object.entries(f.counts).map(([status, n]) => ({ status, _count: { _all: n } })),
      findMany: async () => f.open,
      aggregate: async (args: never) => {
        calls.aggregate = args;
        return {
          _sum: { completedValue: f.sum === null ? null : { toFixed: () => f.sum as string } },
          _count: { _all: f.completed },
        };
      },
    },
  } as unknown as DashboardDb;
  return { db, calls };
}

const person = (over: Partial<Person> & { org?: Person['org'] } = {}) =>
  ({
    id: 'u1',
    status: 'ATIVO',
    globalRole: null,
    departmentCode: 'MIDIAS',
    departmentRole: 'ASSESSOR',
    sectors: [],
    ...over,
  }) as Person & { id: string; status: string; globalRole: string | null };

const org = (managedUnits: string[] = [], projectAuthority = false) => ({
  roles: [],
  projectAuthority,
  managedUnits,
  coveredUnits: [],
  delegatedUnits: [],
  appointableUnits: [],
});
const loadWith =
  (o: ReturnType<typeof org>): LoadActorOrg =>
    async (_db, actor) =>
      ({ ...actor, org: o }) as Person;

const base: Fake = {
  counts: { AGUARDANDO_ALOCACAO: 1, EM_ANDAMENTO: 2, CONCLUIDO: 3, CANCELADO: 1 },
  open: [
    openProject('a', 'AGUARDANDO_ALOCACAO', '2026-07-30', []),
    openProject('b', 'EM_ANDAMENTO', '2026-07-30', [stage('b1', 1, 'MIDIAS', 'INICIADA', '2026-06-10')]), // atrasada
    openProject('c', 'EM_ANDAMENTO', '2026-07-30', [stage('c1', 1, 'NEGOCIOS', 'LIBERADA', '2026-06-15')]), // hoje, em dia
  ],
  sum: '1500.00',
  completed: 3,
};

describe('getExecutionDashboard', () => {
  it('conta por Status_Geral; atrasado é calculado e sai do estado de origem', async () => {
    const { db } = fakeDb(base);
    const dto = await getExecutionDashboard(db, person(), 'tudo', NOW, loadWith(org()));
    expect(dto.statusCounts).toEqual({
      aguardando_alocacao: 1,
      em_andamento: 1,
      atrasado: 1,
      concluido: 3,
      cancelado: 1,
    });
    expect(dto.total).toBe(7);
  });

  it('soma o valor congelado (inclusive 0.00) e rotula como valor de projetos concluídos', async () => {
    const { db } = fakeDb({ ...base, sum: '0.00', completed: 1 });
    const dto = await getExecutionDashboard(db, person(), 'tudo', NOW, loadWith(org()));
    expect(dto.completedValue.total).toBe('0.00');
    expect(dto.completedValue.projects).toBe(1);
    expect(dto.completedValue.label).toBe('Valor de projetos concluídos');
    expect(dto.completedValue.note).toMatch(/Não representa faturamento/);
  });

  it('filtra só CONCLUIDO e usa a janela do período em São Paulo', async () => {
    const { db, calls } = fakeDb(base);
    await getExecutionDashboard(db, person(), '7d', NOW, loadWith(org()));
    const w = calls.aggregate!.where;
    expect(w.status).toBe('CONCLUIDO');
    expect(w.completedAt.lte).toEqual(NOW);
    expect(w.completedAt.gte?.toISOString()).toBe('2026-06-09T03:00:00.000Z');
    const all = fakeDb(base);
    await getExecutionDashboard(all.db, person(), 'tudo', NOW, loadWith(org()));
    expect(all.calls.aggregate!.where.completedAt.gte).toBeUndefined();
  });

  it('sem valor concluído devolve 0.00', async () => {
    const { db } = fakeDb({ ...base, sum: null, completed: 0 });
    const dto = await getExecutionDashboard(db, person(), '30d', NOW, loadWith(org()));
    expect(dto.completedValue.total).toBe('0.00');
  });

  it('sem acesso ao detalhe, a resposta não traz campos de unidade nem de prazo', async () => {
    const { db } = fakeDb(base);
    const dto = await getExecutionDashboard(db, person(), 'tudo', NOW, loadWith(org()));
    expect(dto.detail).toBeNull();
    expect(JSON.stringify(dto)).not.toMatch(/Projeto b|byUnit|lateStages/);
  });

  it('gerente de unidade participante vê só os projetos da sua unidade', async () => {
    const { db } = fakeDb(base);
    const dto = await getExecutionDashboard(db, person(), 'tudo', NOW, loadWith(org(['MIDIAS'])));
    expect(dto.detail!.byUnit).toEqual([{ code: 'MIDIAS', name: 'MIDIAS', activeStages: 1, lateStages: 1 }]);
    expect(dto.detail!.lateStages.map((s) => s.projectId)).toEqual(['b']);
    expect(dto.detail!.byDeadline.atrasado).toBe(1);
  });

  it('Presidência vê o detalhe de todos os projetos abertos, com prazo por faixa', async () => {
    const { db } = fakeDb(base);
    const dto = await getExecutionDashboard(db, person({ globalRole: 'PRESIDENTE' }), 'tudo', NOW, loadWith(org()));
    expect(dto.detail!.byUnit.map((u) => u.code)).toEqual(['MIDIAS', 'NEGOCIOS']);
    expect(dto.detail!.byDeadline).toEqual({ atrasado: 1, hoje: 1, proximos7Dias: 0, depois: 1 });
  });

  it('falha ao ler a hierarquia propaga OrgUnavailableError, inclusive para a Presidência', async () => {
    const { db } = fakeDb(base);
    const fail: LoadActorOrg = async () => {
      throw new OrgUnavailableError();
    };
    await expect(
      getExecutionDashboard(db, person({ globalRole: 'PRESIDENTE' }), 'tudo', NOW, fail),
    ).rejects.toBeInstanceOf(OrgUnavailableError);
  });

  it('carrega a hierarquia só para as unidades participantes dos projetos abertos', async () => {
    const { db } = fakeDb(base);
    let seen: readonly string[] = [];
    await getExecutionDashboard(db, person(), 'tudo', NOW, async (_d, a, codes) => {
      seen = codes;
      return { ...a, org: org() } as Person;
    });
    expect([...seen].sort()).toEqual(['MIDIAS', 'NEGOCIOS']);
  });
});

/** Dublê que aplica de fato o filtro de `aggregate` sobre linhas com estado, data e valor. */
interface Row {
  status: string;
  completedAt: Date | null;
  value: string | null;
}
function filteringDb(rows: Row[]): DashboardDb {
  return {
    project: {
      groupBy: async () => [],
      findMany: async () => [],
      aggregate: async (args: { where: { status: string; completedAt: { gte?: Date; lte: Date } } }) => {
        const { status, completedAt } = args.where;
        const hit = rows.filter(
          (r) =>
            r.status === status &&
            r.completedAt !== null &&
            r.completedAt <= completedAt.lte &&
            (!completedAt.gte || r.completedAt >= completedAt.gte),
        );
        const sum = hit.reduce((a, r) => a + Math.round(Number(r.value ?? '0') * 100), 0);
        return {
          _sum: { completedValue: hit.some((r) => r.value !== null) ? { toFixed: () => (sum / 100).toFixed(2) } : null },
          _count: { _all: hit.length },
        };
      },
    },
  } as unknown as DashboardDb;
}
const run = (rows: Row[], periodo: '7d' | 'tudo' = '7d') =>
  getExecutionDashboard(filteringDb(rows), person(), periodo, NOW, loadWith(org()));
const done = (iso: string, value: string | null = '100.00'): Row => ({
  status: 'CONCLUIDO',
  completedAt: new Date(iso),
  value,
});
describe('getExecutionDashboard — período e valor concluído', () => {
  it('limites exatos: 00:00 de São Paulo entra; 1 ms antes sai; "agora" entra; 1 ms depois sai', async () => {
    const dto = await run([
      done('2026-06-09T03:00:00.000Z', '10.00'), // primeiro instante da janela
      done('2026-06-09T02:59:59.999Z', '20.00'), // 23:59:59.999 do dia anterior em SP
      done('2026-06-15T15:00:00.000Z', '30.00'), // exatamente now
      done('2026-06-15T15:00:00.001Z', '40.00'), // depois de now
    ]);
    expect(dto.completedValue.projects).toBe(2);
    expect(dto.completedValue.total).toBe('40.00');
    expect(dto.window.from).toBe('2026-06-09T03:00:00.000Z');
  });
  it('"tudo" não tem limite inferior', async () => {
    const dto = await run([done('2000-01-01T00:00:00.000Z', '5.00'), done('2026-06-10T12:00:00.000Z', '7.00')], 'tudo');
    expect(dto.completedValue.projects).toBe(2);
    expect(dto.completedValue.total).toBe('12.00');
  });
  it('projeto cancelado fica fora da soma, mesmo com valor e data de conclusão', async () => {
    const dto = await run([
      done('2026-06-10T12:00:00.000Z', '100.00'),
      { status: 'CANCELADO', completedAt: new Date('2026-06-10T12:00:00.000Z'), value: '999.00' },
    ]);
    expect(dto.completedValue.total).toBe('100.00');
    expect(dto.completedValue.projects).toBe(1);
  });
  it('cancelado cujo Card está em ganho não vira concluído', async () => {
    // O painel olha só o estado do projeto: Card ganho não entra na consulta nem altera a contagem.
    const dto = await run([{ status: 'CANCELADO', completedAt: null, value: null }]);
    expect(dto.completedValue).toMatchObject({ total: '0.00', projects: 0 });
  });
  it('projeto concluído é contado uma única vez', async () => {
    const dto = await run([done('2026-06-10T12:00:00.000Z', '250.50')]);
    expect(dto.completedValue.projects).toBe(1);
    expect(dto.completedValue.total).toBe('250.50');
  });
  it('concluído com valor 0.00 conta como projeto', async () => {
    const dto = await run([done('2026-06-10T12:00:00.000Z', '0.00')]);
    expect(dto.completedValue).toMatchObject({ total: '0.00', projects: 1 });
  });
  it('sem acesso ao detalhe, as chaves do detalhe ficam ausentes e só restam agregados', async () => {
    const { db } = fakeDb(base);
    const dto = await getExecutionDashboard(db, person(), 'tudo', NOW, loadWith(org()));
    expect(Object.keys(dto).sort()).toEqual(
      ['completedValue', 'detail', 'periodo', 'statusCounts', 'total', 'window'].sort(),
    );
    expect(dto.detail).toBeNull();
    expect(JSON.stringify(dto)).not.toMatch(/MIDIAS|NEGOCIOS|effectiveDueDate|byDeadline|projectName|Projeto /);
  });
});

describe('getExecutionDashboard: pendências do cliente (home-paineis-demo 2.5, R4.2)', () => {
  const withPendencies = (): Fake => {
    const p = openProject('p', 'EM_ANDAMENTO', '2026-07-30', [stage('p1', 1, 'MIDIAS', 'INICIADA', '2026-07-01')]);
    p.pendencies = [
      { stageId: 'p1', startedAt: new Date('2026-06-12T12:00:00Z'), endedAt: null, reason: 'Cliente não enviou o logo' },
      { stageId: 'p1', startedAt: new Date('2026-06-01T12:00:00Z'), endedAt: new Date('2026-06-03T12:00:00Z'), reason: 'encerrada' },
    ] as typeof p.pendencies;
    const q = openProject('q', 'EM_ANDAMENTO', '2026-07-30', [stage('q1', 1, 'NEGOCIOS', 'INICIADA', '2026-07-01')]);
    q.pendencies = [{ stageId: 'q1', startedAt: new Date('2026-06-05T12:00:00Z'), endedAt: null, reason: 'Aguardando acesso' }] as typeof q.pendencies;
    return { ...base, open: [p, q] };
  };

  it('só pendências abertas, mais antigas primeiro, com projeto, unidade, início e motivo', async () => {
    const { db } = fakeDb(withPendencies());
    const dto = await getExecutionDashboard(db, person({ globalRole: 'PRESIDENTE' }), 'tudo', NOW, loadWith(org()));
    expect(dto.detail!.clientPendencies).toEqual([
      { projectId: 'q', projectName: 'Projeto q', unit: { code: 'NEGOCIOS', name: 'NEGOCIOS' }, startedAt: '2026-06-05T12:00:00.000Z', reason: 'Aguardando acesso' },
      { projectId: 'p', projectName: 'Projeto p', unit: { code: 'MIDIAS', name: 'MIDIAS' }, startedAt: '2026-06-12T12:00:00.000Z', reason: 'Cliente não enviou o logo' },
    ]);
  });

  it('só de projetos com detalhe visível; sem detalhe, nenhuma pendência na resposta', async () => {
    const manager = await getExecutionDashboard(fakeDb(withPendencies()).db, person(), 'tudo', NOW, loadWith(org(['MIDIAS'])));
    expect(manager.detail!.clientPendencies.map((p) => p.projectId)).toEqual(['p']);
    const none = await getExecutionDashboard(fakeDb(withPendencies()).db, person(), 'tudo', NOW, loadWith(org()));
    expect(none.detail).toBeNull();
    expect(JSON.stringify(none)).not.toMatch(/Aguardando acesso|logo/);
  });
});
