import { describe, expect, it } from 'vitest';
import {
  applySuggestion,
  cancelProject,
  changeFuturePlan,
  completeProject,
  completeStage,
  confirmStageTeam,
  decideProjectCreation,
  reopenLastCompletedStage,
  startStage,
  type EngineProject,
  type EngineResult,
  type EngineSuccess,
  type EngineSuggestion,
} from '@/lib/execucao/project-engine';
import {
  DAY,
  freshProject,
  makePlan,
  makeProject,
  makeStage,
  NOW,
  OFFICIAL_ACTOR as actor,
} from './support/arb-project';

function ok(r: EngineResult): EngineSuccess {
  if (!r.ok) throw new Error(`esperava sucesso, veio ${r.code}`);
  return r;
}
const code = (r: EngineResult) => (r.ok ? 'OK' : r.code);
const stage = (p: EngineProject, id: string) => p.stages.find((s) => s.id === id)!;

/** Projeto com s1 INICIADA (equipe), s2 PENDENTE, s3 PENDENTE. */
function withFirstStarted(): EngineProject {
  let p = freshProject(3);
  p = ok(confirmStageTeam(p, 's1', ['a', 'b'], actor, NOW)).project;
  return ok(startStage(p, 's1', actor, NOW)).project;
}

/** s1 CONCLUIDA, s2 LIBERADA, s3 PENDENTE. */
function withFirstCompleted(): EngineProject {
  return ok(completeStage(withFirstStarted(), 's1', 'feito', null, actor, NOW)).project;
}

describe('decideProjectCreation', () => {
  it('cria projeto com a 1ª etapa liberada e eventos de criação', () => {
    const d = decideProjectCreation([], makePlan(3), actor, NOW);
    if (!d.ok) throw new Error('falhou');
    expect(d.action).toBe('CREATE');
    expect(d.project.status).toBe('AGUARDANDO_ALOCACAO');
    expect(d.project.stages.map((s) => s.status)).toEqual(['LIBERADA', 'PENDENTE', 'PENDENTE']);
    expect(d.events.map((e) => e.type)).toEqual(['PROJECT_CREATED', 'STAGE_RELEASED']);
  });

  it('reutiliza projeto não cancelado do mesmo card e ignora o cancelado', () => {
    const open = freshProject(2);
    const reuse = decideProjectCreation([open], makePlan(2), actor, NOW);
    expect(reuse.ok && reuse.action).toBe('REUSE');
    const cancelled = makeProject(open.stages, { status: 'CANCELADO' });
    const again = decideProjectCreation([cancelled], makePlan(2), actor, NOW);
    expect(again.ok && again.action).toBe('CREATE');
  });

  it('recusa plano vazio e unidade repetida', () => {
    expect(code(decideProjectCreation([], makePlan(0), actor, NOW) as EngineResult)).toBe('EMPTY_PLAN');
    const dup = makePlan(2);
    dup.stages[1].unitId = dup.stages[0].unitId;
    expect(code(decideProjectCreation([], dup, actor, NOW) as EngineResult)).toBe('DUPLICATE_UNIT');
  });
});

describe('startStage', () => {
  it('recusa início sem equipe', () => {
    expect(code(startStage(freshProject(), 's1', actor, NOW))).toBe('STAGE_NEEDS_TEAM');
  });

  it('inicia com equipe e move o projeto para EM_ANDAMENTO', () => {
    const p = withFirstStarted();
    expect(p.status).toBe('EM_ANDAMENTO');
    expect(stage(p, 's1').status).toBe('INICIADA');
    expect(stage(p, 's1').actualSize).toBe(2);
  });

  it('recusa iniciar etapa que não está liberada', () => {
    expect(code(startStage(withFirstStarted(), 's2', actor, NOW))).toBe('STAGE_NOT_ACTIVE');
  });

  it('grava a capacidade e a delegação nos eventos', () => {
    const p = ok(confirmStageTeam(freshProject(), 's1', ['a'], actor, NOW)).project;
    const r = ok(
      startStage(p, 's1', { id: 'd', name: 'D', capacity: 'DELEGATION', delegatedById: 'g' }, NOW),
    );
    expect(r.events[0].metadata).toMatchObject({ capacity: 'DELEGATION', delegatedById: 'g' });
  });
});

describe('completeStage', () => {
  it('recusa concluir etapa não iniciada', () => {
    expect(code(completeStage(freshProject(), 's1', 'x', null, actor, NOW))).toBe('STAGE_NOT_ACTIVE');
  });

  it('recusa nota vazia', () => {
    expect(code(completeStage(withFirstStarted(), 's1', '   ', null, actor, NOW))).toBe(
      'BLANK_REQUIRED_TEXT',
    );
  });

  it('libera a próxima etapa sem iniciá-la', () => {
    const p = withFirstCompleted();
    expect(stage(p, 's1').status).toBe('CONCLUIDA');
    expect(stage(p, 's2').status).toBe('LIBERADA');
    expect(stage(p, 's2').startedAt).toBeNull();
    expect(stage(p, 's3').status).toBe('PENDENTE');
  });
});

describe('reopenLastCompletedStage', () => {
  it('reabre e volta a seguinte LIBERADA para PENDENTE, com eventos de reversão', () => {
    const r = ok(reopenLastCompletedStage(withFirstCompleted(), 's1', 'erro na entrega', actor, NOW));
    expect(stage(r.project, 's1').status).toBe('LIBERADA');
    expect(stage(r.project, 's1').reopenJustification).toBe('erro na entrega');
    expect(stage(r.project, 's2').status).toBe('PENDENTE');
    expect(stage(r.project, 's2').releasedAt).toBeNull();
    expect(r.events.map((e) => e.type)).toEqual(['STAGE_REOPENED', 'STAGE_RELEASE_REVERTED']);
    // A liberação original fica preservada no evento anterior (o motor não apaga o histórico).
    expect(r.events[0].metadata.previousCompletionNote).toBe('feito');
  });

  it('D-26: releasedAt nulo após a reversão, novo releasedAt na reliberação e evento original intacto', () => {
    const t1 = new Date(NOW.getTime() + DAY);
    const t2 = new Date(NOW.getTime() + 2 * DAY);
    const t3 = new Date(NOW.getTime() + 3 * DAY);
    const first = ok(completeStage(withFirstStarted(), 's1', 'feito', null, actor, NOW));
    const originalRelease = first.events.find((e) => e.type === 'STAGE_RELEASED')!;
    const snapshot = JSON.stringify(originalRelease);
    expect(stage(first.project, 's2').releasedAt).toEqual(NOW);

    const reopened = ok(reopenLastCompletedStage(first.project, 's1', 'erro', actor, t1));
    expect(stage(reopened.project, 's2').status).toBe('PENDENTE');
    expect(stage(reopened.project, 's2').releasedAt).toBeNull();
    expect(reopened.events.map((e) => e.type)).toEqual(['STAGE_REOPENED', 'STAGE_RELEASE_REVERTED']);
    expect(reopened.events.some((e) => e.type === 'STAGE_RELEASED')).toBe(false);

    let p = ok(startStage(reopened.project, 's1', actor, t2)).project;
    const again = ok(completeStage(p, 's1', 'refeito', null, actor, t3));
    p = again.project;
    expect(stage(p, 's2').status).toBe('LIBERADA');
    expect(stage(p, 's2').releasedAt).toEqual(t3);
    expect(again.events.map((e) => e.type)).toContain('STAGE_RELEASED');
    expect(JSON.stringify(originalRelease)).toBe(snapshot);
  });
  it('recusa quando a seguinte já foi iniciada', () => {
    let p = withFirstCompleted();
    p = ok(confirmStageTeam(p, 's2', ['c'], actor, NOW)).project;
    p = ok(startStage(p, 's2', actor, NOW)).project;
    expect(code(reopenLastCompletedStage(p, 's1', 'x', actor, NOW))).toBe('NOT_LAST_COMPLETED_STAGE');
  });

  it('recusa etapa que não é a última concluída e justificativa vazia', () => {
    expect(code(reopenLastCompletedStage(withFirstStarted(), 's1', 'x', actor, NOW))).toBe(
      'NOT_LAST_COMPLETED_STAGE',
    );
    expect(code(reopenLastCompletedStage(withFirstCompleted(), 's1', ' ', actor, NOW))).toBe(
      'BLANK_REQUIRED_TEXT',
    );
  });
});

describe('changeFuturePlan', () => {
  it('troca etapas futuras, preserva a iniciada e não altera prazos originais', () => {
    const p = withFirstStarted();
    const due = new Date(NOW.getTime() + 99 * DAY);
    const r = ok(
      changeFuturePlan(
        p,
        [
          { stageId: 's3', unitId: 'unit-3', plannedSize: 4, dueDate: due },
          { newId: 'n1', unitId: 'unit-9', plannedSize: 1, dueDate: due },
        ],
        actor,
        NOW,
      ),
    );
    expect(r.project.stages.map((s) => s.id)).toEqual(['s1', 's3', 'n1']);
    expect(r.project.stages.map((s) => s.order)).toEqual([1, 2, 3]);
    expect(stage(r.project, 's1').status).toBe('INICIADA');
    expect(stage(r.project, 's3').dueDateCurrent).toEqual(due);
    expect(stage(r.project, 's3').dueDateOriginal).toEqual(p.stages[2].dueDateOriginal);
    expect(r.events[0].type).toBe('PLAN_CHANGED');
  });

  it('recusa mexer em etapa iniciada ou concluída', () => {
    const p = withFirstStarted();
    expect(
      code(changeFuturePlan(p, [{ stageId: 's1', unitId: 'unit-1', plannedSize: 1 }], actor, NOW)),
    ).toBe('PLAN_LOCKED');
  });

  it('recusa unidade repetida', () => {
    const p = withFirstStarted();
    expect(
      code(
        changeFuturePlan(p, [{ newId: 'n', unitId: 'unit-1', plannedSize: 1, dueDate: NOW }], actor, NOW),
      ),
    ).toBe('DUPLICATE_UNIT');
  });
});

describe('applySuggestion', () => {
  const proposed = new Date(NOW.getTime() + 200 * DAY);
  const base: EngineSuggestion = {
    id: 'sg1',
    stageId: 's2',
    proposedDueDate: proposed,
    proposedDeliverable: null,
    status: 'PENDENTE',
    decidedById: null,
    decisionReason: null,
    decidedAt: null,
  };

  it('aprovada muda só o prazo vigente da etapa', () => {
    const p = withFirstStarted();
    const r = applySuggestion(p, base, { approve: true }, actor, NOW);
    if (!r.ok) throw new Error('falhou');
    expect(stage(r.project, 's2').dueDateCurrent).toEqual(proposed);
    expect(stage(r.project, 's2').dueDateOriginal).toEqual(stage(p, 's2').dueDateOriginal);
    expect(r.suggestion.status).toBe('APROVADA');
  });

  it('recusada exige motivo e não altera prazos', () => {
    const p = withFirstStarted();
    expect(code(applySuggestion(p, base, { approve: false, reason: ' ' }, actor, NOW))).toBe(
      'BLANK_REQUIRED_TEXT',
    );
    const r = applySuggestion(p, base, { approve: false, reason: 'sem folga' }, actor, NOW);
    if (!r.ok) throw new Error('falhou');
    expect(r.suggestion.status).toBe('RECUSADA');
    expect(r.project.stages).toEqual(p.stages);
  });

  it('sugestão geral altera o prazo geral vigente; já decidida é recusada', () => {
    const p = withFirstStarted();
    const g = applySuggestion(p, { ...base, stageId: null }, { approve: true }, actor, NOW);
    if (!g.ok) throw new Error('falhou');
    expect(g.project.generalDueDateCurrent).toEqual(proposed);
    expect(g.project.generalDueDateOriginal).toEqual(p.generalDueDateOriginal);
    expect(code(applySuggestion(p, { ...base, status: 'APROVADA' }, { approve: true }, actor, NOW))).toBe(
      'SUGGESTION_ALREADY_DECIDED',
    );
  });
});

describe('completeProject', () => {
  it('recusa com etapa não concluída', () => {
    expect(code(completeProject(withFirstStarted(), 'ok', null, '100.00', actor, NOW))).toBe(
      'STAGES_PENDING',
    );
  });

  it('recusa projeto que ainda não está em andamento', () => {
    expect(code(completeProject(freshProject(1), 'ok', null, '1', actor, NOW))).toBe(
      'PROJECT_NOT_IN_PROGRESS',
    );
  });

  function allDone(): EngineProject {
    let p = withFirstCompleted();
    for (const id of ['s2', 's3']) {
      p = ok(confirmStageTeam(p, id, ['c'], actor, NOW)).project;
      p = ok(startStage(p, id, actor, NOW)).project;
      p = ok(completeStage(p, id, 'feito', null, actor, NOW)).project;
    }
    return p;
  }

  it('conclui, congela o valor, limpa a equipe e preserva o tamanho real; é idempotente', () => {
    const r = ok(completeProject(allDone(), 'entrega final', null, '1500.00', actor, NOW));
    expect(r.project.status).toBe('CONCLUIDO');
    expect(r.project.completedValue).toBe('1500.00');
    expect(r.project.stages.every((s) => s.team.length === 0)).toBe(true);
    expect(stage(r.project, 's1').actualSize).toBe(2);
    const again = ok(completeProject(r.project, 'x', null, '9', actor, NOW));
    expect(again.changed).toBe(false);
    expect(again.events).toEqual([]);
    expect(again.project.completedValue).toBe('1500.00');
  });

  it('recusa concluir sem valor final válido e não altera o projeto', () => {
    for (const bad of [null, '', '   ', 'abc', '12,50', '-1.00', '1.234']) {
      const p = allDone();
      const snapshot = JSON.stringify(p);
      expect(code(completeProject(p, 'ok', null, bad, actor, NOW))).toBe('FINAL_VALUE_REQUIRED');
      expect(JSON.stringify(p)).toBe(snapshot);
      expect(p.status).toBe('EM_ANDAMENTO');
    }
    expect(ok(completeProject(allDone(), 'ok', null, '0.00', actor, NOW)).project.completedValue).toBe('0.00');
    expect(ok(completeProject(allDone(), 'ok', null, '0', actor, NOW)).project.completedValue).toBe('0');
    expect(ok(completeProject(allDone(), 'ok', null, '0.0', actor, NOW)).project.completedValue).toBe('0.0');
    expect(ok(completeProject(allDone(), 'ok', null, ' 1500 ', actor, NOW)).project.completedValue).toBe('1500');
  });

  it('repetir a conclusão não exige valor (idempotente)', () => {
    const done = ok(completeProject(allDone(), 'ok', null, '10.00', actor, NOW)).project;
    const again = ok(completeProject(done, 'x', null, null, actor, NOW));
    expect(again.changed).toBe(false);
    expect(again.project.completedValue).toBe('10.00');
  });

  it('exige nota ou link', () => {
    expect(code(completeProject(allDone(), ' ', ' ', '1', actor, NOW))).toBe('BLANK_REQUIRED_TEXT');
  });
});

describe('cancelProject', () => {
  it('recusa cancelar projeto concluído', () => {
    const done = makeProject([makeStage({ id: 's1', order: 1, status: 'CONCLUIDA' })], {
      status: 'CONCLUIDO',
    });
    expect(code(cancelProject(done, 'motivo', actor, NOW))).toBe('PROJECT_ALREADY_COMPLETED');
  });

  it('cancela removendo a equipe, mantendo actualSize e sem valor concluído', () => {
    const p = withFirstStarted();
    const r = ok(cancelProject(p, 'cliente desistiu', actor, NOW));
    expect(r.project.status).toBe('CANCELADO');
    expect(r.project.completedValue).toBeNull();
    expect(stage(r.project, 's1').team).toEqual([]);
    expect(stage(r.project, 's1').actualSize).toBe(2);
    expect(r.events[0].type).toBe('PROJECT_CANCELLED');
  });

  it('reversão comercial gera evento próprio; repetir é idempotente; motivo vazio recusado', () => {
    const r = ok(cancelProject(freshProject(), 'ganho revertido', actor, NOW, 'COMMERCIAL_REVERSAL'));
    expect(r.project.cancelledByReversal).toBe(true);
    expect(r.events[0].type).toBe('COMMERCIAL_REVERSAL');
    expect(ok(cancelProject(r.project, 'x', actor, NOW)).changed).toBe(false);
    expect(code(cancelProject(freshProject(), ' ', actor, NOW))).toBe('BLANK_REQUIRED_TEXT');
  });
});

describe('imutabilidade das entradas', () => {
  it('as funções não mudam o projeto recebido', () => {
    const p = withFirstStarted();
    const snapshot = JSON.stringify(p);
    completeStage(p, 's1', 'x', null, actor, NOW);
    cancelProject(p, 'x', actor, NOW);
    changeFuturePlan(p, [], actor, NOW);
    expect(JSON.stringify(p)).toBe(snapshot);
  });
});
