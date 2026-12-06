/**
 * Repositório de execução com dublê de transação (sem banco): concorrência na criação, guarda otimista da etapa,
 * troca de unidades no plano futuro (índice único linha a linha) e valor exibido de projeto concluído.
 * Os casos equivalentes contra Postgres real ficam em `integration/repository.int.test.ts`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';
import { formatBRL } from '@/lib/ui/format';
import {
  ExecucaoError,
  changeFuturePlan,
  confirmStageTeam,
  createProjectFromCardPlan,
  resolveDisplayedValue,
  completeProject,
} from '@/lib/execucao/repository';
import type { EngineProject } from '@/lib/execucao/project-engine';
import { FakeCardValueReader, FakePlanReader } from './support/fake-ports';
import { FakeProjectDb, p2002 } from './support/fake-project-tx';
import { NOW, OFFICIAL_ACTOR as actor, makeProject, makeStage } from './support/arb-project';

const UNIT_IDS = ['uA', 'uB', 'uC', 'uD'];
let db: FakeProjectDb;

beforeEach(() => {
  db = new FakeProjectDb();
  db.units = UNIT_IDS.map((id) => ({ id, code: `code-${id}` }));
  db.activeUsers = new Set(['m1', 'm2', 'm3', 'm4']);
});

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return e instanceof ExecucaoError ? e.code : `RAW:${String(e)}`;
  }
};

describe('a) criação concorrente para o mesmo Card', () => {
  const plans = new FakePlanReader({
    'card-1': {
      cardId: 'card-1',
      generalDueDate: new Date('2027-05-01T12:00:00Z'),
      units: [
        { unitCode: 'code-uA', plannedSize: 2, dueDate: new Date('2027-03-01T12:00:00Z') },
        { unitCode: 'code-uB', plannedSize: 2, dueDate: new Date('2027-04-01T12:00:00Z') },
      ],
    },
  });
  const winner = (): EngineProject =>
    makeProject([makeStage({ id: 'w1', order: 1, unitId: 'uA', status: 'LIBERADA', releasedAt: NOW })], {
      id: 'winner',
      cardId: 'card-1',
    });

  it('o perdedor da corrida (P2002) devolve o Projeto vencedor e não grava nada', async () => {
    db.hooks.onProjectCreate = () => {
      db.seedProject(winner()); // o outro fechamento confirmou no meio
      throw p2002();
    };
    const result = await createProjectFromCardPlan(db.tx(), { plans }, 'card-1', actor, NOW);
    expect(result.id).toBe('winner');
    expect(db.projects).toHaveLength(1);
    expect(db.events).toEqual([]);
    expect(db.sql).toEqual([expect.stringMatching(/^SAVEPOINT /), expect.stringMatching(/^ROLLBACK TO SAVEPOINT /)]);
  });

  it('P2002 sem projeto vencedor visível e erros que não são P2002 são relançados', async () => {
    db.hooks.onProjectCreate = () => {
      throw p2002();
    };
    expect(await codeOf(createProjectFromCardPlan(db.tx(), { plans }, 'card-1', actor, NOW))).toMatch(/^RAW:/);
    db.hooks.onProjectCreate = () => {
      throw new Error('falha de rede');
    };
    expect(await codeOf(createProjectFromCardPlan(db.tx(), { plans }, 'card-1', actor, NOW))).toMatch(/falha de rede/);
  });

  it('sem corrida cria o projeto, libera o savepoint e grava os eventos', async () => {
    const created = await createProjectFromCardPlan(db.tx(), { plans }, 'card-1', actor, NOW);
    expect(db.projects).toHaveLength(1);
    expect(db.stages).toHaveLength(2);
    expect(db.events.map((e) => e.type)).toEqual(['PROJECT_CREATED', 'STAGE_RELEASED']);
    expect(db.sql[1]).toMatch(/^RELEASE SAVEPOINT /);
    expect((await createProjectFromCardPlan(db.tx(), { plans }, 'card-1', actor, NOW)).id).toBe(created.id);
  });
});

describe('b) confirmar equipe x iniciar etapa', () => {
  const seed = () =>
    db.seedProject(
      makeProject(
        [
          makeStage({ id: 's1', order: 1, unitId: 'uA', status: 'CONCLUIDA', actualSize: 1, team: [], completedAt: NOW }),
          makeStage({ id: 's2', order: 2, unitId: 'uB', status: 'LIBERADA', releasedAt: NOW, actualSize: 2, team: ['m1', 'm2'] }),
        ],
        { status: 'EM_ANDAMENTO' },
      ),
    );

  it('troca a equipe quando nada mudou (mesmo tamanho: 2 → 2)', async () => {
    seed();
    await confirmStageTeam(db.tx(), 's2', ['m3', 'm4'], actor, NOW);
    expect(db.teamOf('s2').sort()).toEqual(['m3', 'm4']);
    expect(db.events.map((e) => e.type)).toEqual(['TEAM_CONFIRMED']);
  });

  it('falha com CONCURRENT_MODIFICATION se a etapa foi iniciada no meio e mantém a equipe', async () => {
    seed();
    db.hooks.afterProjectLoad = () => {
      Object.assign(db.stages.find((s) => s.id === 's2')!, { status: 'INICIADA', startedAt: NOW });
    };
    expect(await codeOf(confirmStageTeam(db.tx(), 's2', ['m3', 'm4'], actor, NOW))).toBe('CONCURRENT_MODIFICATION');
    expect(db.teamOf('s2').sort()).toEqual(['m1', 'm2']);
    expect(db.events).toEqual([]);
  });

  it('falha também se outra confirmação mudou o tamanho da equipe no meio', async () => {
    seed();
    db.hooks.afterProjectLoad = () => {
      Object.assign(db.stages.find((s) => s.id === 's2')!, { actualSize: 3 });
    };
    expect(await codeOf(confirmStageTeam(db.tx(), 's2', ['m3', 'm4'], actor, NOW))).toBe('CONCURRENT_MODIFICATION');
    expect(db.teamOf('s2').sort()).toEqual(['m1', 'm2']);
  });
});

describe('c) changeFuturePlan com troca de unidades (índice único aplicado linha a linha)', () => {
  const seed = (units = ['uA', 'uB', 'uC']) =>
    db.seedProject(
      makeProject(
        units.map((unitId, i) =>
          makeStage({
            id: `s${i + 1}`,
            order: i + 1,
            unitId,
            status: i === 0 ? 'LIBERADA' : 'PENDENTE',
            releasedAt: i === 0 ? NOW : null,
            team: i === 0 ? ['m1'] : [],
            actualSize: i === 0 ? 1 : null,
          }),
        ),
      ),
    );
  const due = new Date('2027-06-01T12:00:00Z');
  const keep = (stageId: string, unitId: string) => ({ stageId, unitId, plannedSize: 2 });

  it('troca A<->B entre duas etapas', async () => {
    seed(['uA', 'uB', 'uC']);
    await changeFuturePlan(db.tx(), 'p1', [keep('s1', 'uB'), keep('s2', 'uA'), keep('s3', 'uC')], actor, NOW);
    expect(db.stageUnits('p1')).toEqual(['uB', 'uA', 'uC']);
    expect(db.teamOf('s1')).toEqual([]); // unidade mudou: equipe zerada pelo motor
    expect(db.stages.find((s) => s.id === 's1')!.unitId).toBe('uB');
    expect(db.stages.find((s) => s.id === 's2')!.unitId).toBe('uA');
  });

  it('rodízio A→B→C→A', async () => {
    seed(['uA', 'uB', 'uC']);
    await changeFuturePlan(db.tx(), 'p1', [keep('s1', 'uB'), keep('s2', 'uC'), keep('s3', 'uA')], actor, NOW);
    expect(db.stageUnits('p1')).toEqual(['uB', 'uC', 'uA']);
  });

  it('cadeia sem ciclo, remoção e etapa nova assumindo unidade liberada', async () => {
    seed(['uA', 'uB', 'uC']);
    // s1 (A) removida; s2 passa para A; s3 passa para B; nova etapa assume C.
    await changeFuturePlan(
      db.tx(),
      'p1',
      [keep('s2', 'uA'), keep('s3', 'uB'), { unitId: 'uC', plannedSize: 1, dueDate: due }],
      actor,
      NOW,
    );
    expect(db.stageUnits('p1')).toEqual(['uA', 'uB', 'uC']);
    expect(db.stages.filter((s) => s.projectId === 'p1')).toHaveLength(3);
    expect(db.stages.find((s) => s.id === 's1')).toBeUndefined();
  });

  it('combina troca (A<->B) com reordenação e mantém só uma etapa por unidade', async () => {
    seed(['uA', 'uB', 'uC']);
    await changeFuturePlan(db.tx(), 'p1', [keep('s3', 'uC'), keep('s2', 'uA'), keep('s1', 'uB')], actor, NOW);
    expect(db.stageUnits('p1')).toEqual(['uC', 'uA', 'uB']);
    expect(new Set(db.stageUnits('p1')).size).toBe(3);
  });

  it('nenhuma unidade temporária fica no banco depois do ciclo', async () => {
    seed(['uA', 'uB']);
    await changeFuturePlan(db.tx(), 'p1', [keep('s1', 'uB'), keep('s2', 'uA')], actor, NOW);
    expect(db.stageUnits('p1')).toEqual(['uB', 'uA']);
  });

  it('ciclo sem unidade livre no banco: erro claro', async () => {
    db.units = db.units.slice(0, 2);
    seed(['uA', 'uB']);
    expect(await codeOf(changeFuturePlan(db.tx(), 'p1', [keep('s1', 'uB'), keep('s2', 'uA')], actor, NOW))).toBe(
      'PLAN_UNIT_SWAP_UNSUPPORTED',
    );
  });
});

describe('6) valor exibido; 7) conclusão exige valor', () => {
  const dec = (v: string) => ({ toFixed: () => v });

  it('CONCLUIDO usa o valor congelado e não consulta o Card; os demais usam o valor atual', async () => {
    const values = new FakeCardValueReader({ c1: '9999.00' });
    let calls = 0;
    const spy = { readFinalNegotiatedValue: (id: string) => (calls++, values.readFinalNegotiatedValue(id)) };
    expect(await resolveDisplayedValue({ status: 'CONCLUIDO', cardId: 'c1', completedValue: dec('1500.00') }, spy)).toBe('1500.00');
    expect(calls).toBe(0);
    expect(await resolveDisplayedValue({ status: 'CONCLUIDO', cardId: 'c1', completedValue: null }, spy)).toBeNull();
    for (const status of ['AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO', 'CANCELADO']) {
      expect(await resolveDisplayedValue({ status, cardId: 'c1', completedValue: null }, spy)).toBe('9999.00');
    }
  });

  it('valor concluído R$ 0,00 (Decimal real) é exibido como congelado, sem cair no valor atual do Card', async () => {
    const zero = new Prisma.Decimal(0);
    const spy = { readFinalNegotiatedValue: async () => '9999.00' };
    const shown = await resolveDisplayedValue({ status: 'CONCLUIDO', cardId: 'c1', completedValue: zero }, spy);
    expect(shown).toBe('0.00');
    expect(`R$ ${formatBRL(shown)}`).toBe('R$ 0,00');
  });

  const seedDone = () =>
    db.seedProject(
      makeProject(
        [makeStage({ id: 's1', order: 1, unitId: 'uA', status: 'CONCLUIDA', actualSize: 1, completedAt: NOW })],
        { status: 'EM_ANDAMENTO' },
      ),
    );

  it('completeProject recusa sem valor final e não grava nada; com valor conclui', async () => {
    seedDone();
    for (const bad of [null, '', '  ']) {
      const values = new FakeCardValueReader({ 'card-1': bad });
      expect(await codeOf(completeProject(db.tx(), { values }, 'p1', 'ok', null, actor, NOW))).toBe('FINAL_VALUE_REQUIRED');
    }
    expect(db.projects[0].status).toBe('EM_ANDAMENTO');
    expect(db.events).toEqual([]);

    const values = new FakeCardValueReader({ 'card-1': '1500.00' });
    const done = await completeProject(db.tx(), { values }, 'p1', 'ok', null, actor, NOW);
    expect(done.completedValue).toBe('1500.00');
    expect(db.events.map((e) => e.type)).toEqual(['PROJECT_COMPLETED']);
  });

  it.each(['0.00', '0'])('completeProject aceita valor final %s', async (zero) => {
    seedDone();
    const values = new FakeCardValueReader({ 'card-1': zero });
    const done = await completeProject(db.tx(), { values }, 'p1', 'ok', null, actor, NOW);
    expect(done.status).toBe('CONCLUIDO');
    expect(done.completedValue).toBe(zero);
  });
});

describe('d) remover etapa futura com histórico é bloqueado (STAGE_HAS_HISTORY)', () => {
  const seed = () =>
    db.seedProject(
      makeProject(
        ['uA', 'uB', 'uC'].map((unitId, i) =>
          makeStage({
            id: `s${i + 1}`,
            order: i + 1,
            unitId,
            status: i === 0 ? 'LIBERADA' : 'PENDENTE',
            releasedAt: i === 0 ? NOW : null,
            team: i === 0 ? ['m1'] : [],
            actualSize: i === 0 ? 1 : null,
          }),
        ),
      ),
    );
  const keep = (stageId: string, unitId: string) => ({ stageId, unitId, plannedSize: 2 });
  // remove s3 (PENDENTE, última)
  const removeS3 = () => changeFuturePlan(db.tx(), 'p1', [keep('s1', 'uA'), keep('s2', 'uB')], actor, NOW);

  it('sem histórico: remove normalmente', async () => {
    seed();
    db.pendencies.push({ id: 'x', stageId: 's2' }); // histórico de OUTRA etapa não bloqueia
    await removeS3();
    expect(db.stageUnits('p1')).toEqual(['uA', 'uB']);
  });

  it.each([
    ['pendência do cliente', (d: FakeProjectDb) => d.pendencies.push({ id: 'x', stageId: 's3' })],
    ['sugestão de prazo', (d: FakeProjectDb) => d.suggestions.push({ id: 'x', stageId: 's3' })],
    [
      'evento da etapa',
      (d: FakeProjectDb) => d.events.push({ projectId: 'p1', type: 'TEAM_CONFIRMED', metadata: { stageId: 's3' } }),
    ],
  ])('%s: bloqueia com 409 e não apaga nada', async (_n, add) => {
    seed();
    add(db);
    const eventsBefore = db.events.length;
    expect(await codeOf(removeS3())).toBe('STAGE_HAS_HISTORY');
    expect(db.stageUnits('p1')).toEqual(['uA', 'uB', 'uC']);
    expect(db.events).toHaveLength(eventsBefore);
  });

  it.each(['STAGE_RELEASED', 'STAGE_RELEASE_REVERTED'])(
    'evento de liberação (%s) conta como histórico e bloqueia',
    async (type) => {
      seed();
      db.events.push({ projectId: 'p1', type, metadata: { stageId: 's3' } });
      expect(await codeOf(removeS3())).toBe('STAGE_HAS_HISTORY');
      expect(db.stageUnits('p1')).toEqual(['uA', 'uB', 'uC']);
    },
  );

  it('etapa PENDENTE nunca liberada e sem eventos ainda pode ser removida', async () => {
    seed();
    db.events.push({ projectId: 'p1', type: 'STAGE_RELEASED', metadata: { stageId: 's1' } }); // evento de OUTRA etapa
    await removeS3();
    expect(db.stageUnits('p1')).toEqual(['uA', 'uB']);
  });
});
