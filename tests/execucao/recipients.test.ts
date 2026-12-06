import { describe, expect, it } from 'vitest';
import {
  projectAuthorityRecipients,
  resolveRecipients,
  unitManagerRecipients,
} from '@/lib/execucao/recipients';
import type { OrgSnapshot } from '@/lib/org/types';

/**
 * Snapshot manual:
 * - NEG: gerente oficial ativo (mgrNeg).
 * - GEN: sem gerente; Superior DIR_GEN tem titular (dirGen) e há uma delegação ativa (asr1) e outra inativa.
 * - SET: sem gerente; DIR_SET sem titular, cobertura sobe para PRES (pres).
 * - DEL: sem gerente; sem titular em toda a cadeia; só delegação ativa (asr2).
 * - UNM: sem gerente, sem titular na cadeia, sem delegação.
 * - Papel_Diretoria_de_Projetos: DIR_PROJ (dirProj1, dirProj2).
 */
function snapshot(): OrgSnapshot {
  return {
    roles: [
      { code: 'PRES', reportsToCode: null, isProjectAuthority: false },
      { code: 'DIR_GEN', reportsToCode: 'PRES', isProjectAuthority: false },
      { code: 'DIR_SET', reportsToCode: 'PRES', isProjectAuthority: false },
      { code: 'DIR_PROJ', reportsToCode: 'PRES', isProjectAuthority: true },
      { code: 'ORFAO', reportsToCode: null, isProjectAuthority: false },
    ],
    unitSuperior: {
      NEG: 'DIR_GEN',
      GEN: 'DIR_GEN',
      SET: 'DIR_SET',
      DEL: 'ORFAO',
      UNM: 'ORFAO',
    },
    roleHolders: {
      PRES: ['pres'],
      DIR_GEN: ['dirGen'],
      DIR_SET: [],
      DIR_PROJ: ['dirProj1', 'dirProj2'],
      ORFAO: [],
    },
    managers: {
      NEG: { userId: 'mgrNeg', active: true },
      GEN: null,
      SET: { userId: 'exMgr', active: false },
      DEL: null,
      UNM: null,
    },
    delegations: [
      { unitCode: 'GEN', delegateId: 'asr1', delegateActive: true },
      { unitCode: 'GEN', delegateId: 'asrInativo', delegateActive: false },
      { unitCode: 'DEL', delegateId: 'asr2', delegateActive: true },
    ],
  };
}

describe('unitManagerRecipients', () => {
  it('unidade com gerente oficial ativo: só o gerente', () => {
    expect(unitManagerRecipients(snapshot(), 'NEG')).toEqual(['mgrNeg']);
  });

  it('vacância com cobertura: Responsavel_Imediato (gerente inativo não conta)', () => {
    expect(unitManagerRecipients(snapshot(), 'SET')).toEqual(['pres']);
  });

  it('vacância com delegação: responsável e delegado eficaz, sem o delegado inativo', () => {
    expect(unitManagerRecipients(snapshot(), 'GEN')).toEqual(['dirGen', 'asr1']);
  });

  it('vacância sem titular na cadeia, só com delegação: apenas o delegado', () => {
    expect(unitManagerRecipients(snapshot(), 'DEL')).toEqual(['asr2']);
  });

  it('unidade UNMANAGED: sem destinatário (o bloqueio é só sinal de interface, P-11)', () => {
    expect(unitManagerRecipients(snapshot(), 'UNM')).toEqual([]);
  });

  it('unidade desconhecida: sem destinatário', () => {
    expect(unitManagerRecipients(snapshot(), 'NAO_EXISTE')).toEqual([]);
  });
});

describe('projectAuthorityRecipients', () => {
  it('devolve os titulares do papel de diretoria de projetos', () => {
    expect(projectAuthorityRecipients(snapshot())).toEqual(['dirProj1', 'dirProj2']);
  });

  it('sem papel marcado: vazio', () => {
    const s = snapshot();
    s.roles = s.roles.map((r) => ({ ...r, isProjectAuthority: false }));
    expect(projectAuthorityRecipients(s)).toEqual([]);
  });
});

describe('resolveRecipients por evento', () => {
  it('PROJECT_CREATED: gerentes das unidades participantes, sem duplicatas', () => {
    const r = resolveRecipients(snapshot(), {
      event: 'PROJECT_CREATED',
      participatingUnitCodes: ['NEG', 'GEN', 'NEG', 'UNM'],
    });
    expect(r).toEqual(['mgrNeg', 'dirGen', 'asr1']);
  });

  it('STAGE_RELEASED: gerente da unidade da etapa', () => {
    expect(resolveRecipients(snapshot(), { event: 'STAGE_RELEASED', unitCode: 'NEG' })).toEqual([
      'mgrNeg',
    ]);
  });

  it('STAGE_RELEASED em vacância: responsável e delegado', () => {
    expect(resolveRecipients(snapshot(), { event: 'STAGE_RELEASED', unitCode: 'GEN' })).toEqual([
      'dirGen',
      'asr1',
    ]);
  });

  it('STAGE_RELEASED em unidade UNMANAGED: ninguém', () => {
    expect(resolveRecipients(snapshot(), { event: 'STAGE_RELEASED', unitCode: 'UNM' })).toEqual([]);
  });

  it('TEAM_CONFIRMED: os membros da equipe, sem duplicatas', () => {
    expect(
      resolveRecipients(snapshot(), { event: 'TEAM_CONFIRMED', teamUserIds: ['a', 'b', 'a'] }),
    ).toEqual(['a', 'b']);
  });

  it('STAGE_COMPLETED: diretoria de projetos e gerente da próxima unidade', () => {
    expect(
      resolveRecipients(snapshot(), { event: 'STAGE_COMPLETED', nextUnitCode: 'NEG' }),
    ).toEqual(['dirProj1', 'dirProj2', 'mgrNeg']);
  });

  it('STAGE_COMPLETED da última etapa: só a diretoria de projetos', () => {
    expect(
      resolveRecipients(snapshot(), { event: 'STAGE_COMPLETED', nextUnitCode: null }),
    ).toEqual(['dirProj1', 'dirProj2']);
  });

  it('FUTURE_STAGES_CHANGED: Diretoria de Projetos e gerentes das unidades afetadas (oficial, cobertura, delegação)', () => {
    expect(
      resolveRecipients(snapshot(), {
        event: 'FUTURE_STAGES_CHANGED',
        affectedUnitCodes: ['SET', 'NEG', 'DEL'],
      }),
    ).toEqual(['dirProj1', 'dirProj2', 'pres', 'mgrNeg', 'asr2']);
  });

  it('FUTURE_STAGES_CHANGED sem unidades afetadas: só a Diretoria de Projetos', () => {
    expect(
      resolveRecipients(snapshot(), { event: 'FUTURE_STAGES_CHANGED', affectedUnitCodes: [] }),
    ).toEqual(['dirProj1', 'dirProj2']);
  });

  it('DEADLINE_SUGGESTED: diretoria de projetos', () => {
    expect(resolveRecipients(snapshot(), { event: 'DEADLINE_SUGGESTED' })).toEqual([
      'dirProj1',
      'dirProj2',
    ]);
  });
});

describe('deduplicação', () => {
  it('mesma pessoa gerente de várias unidades e também da diretoria aparece uma vez', () => {
    const s = snapshot();
    s.roleHolders.DIR_PROJ = ['mgrNeg', 'dirProj2'];
    const r = resolveRecipients(s, { event: 'STAGE_COMPLETED', nextUnitCode: 'NEG' });
    expect(r).toEqual(['mgrNeg', 'dirProj2']);
  });
});

describe('exclusão do autor', () => {
  // Regra confirmada (R9.3): o autor nunca recebe aviso da própria ação, com um ou vários destinatários.
  it('autor é sempre excluído, seja o único destinatário ou um entre vários', () => {
    const s = snapshot();
    expect(
      resolveRecipients(s, { event: 'STAGE_RELEASED', unitCode: 'NEG' }, 'mgrNeg'),
    ).toEqual([]);
    expect(
      resolveRecipients(s, { event: 'STAGE_RELEASED', unitCode: 'GEN' }, 'dirGen'),
    ).toEqual(['asr1']);
  });

  it('autor que também é da Diretoria de Projetos não recebe', () => {
    expect(
      resolveRecipients(snapshot(), { event: 'DEADLINE_SUGGESTED' }, 'dirProj1'),
    ).toEqual(['dirProj2']);
  });

  it('autor que também é gerente de unidade afetada não recebe em FUTURE_STAGES_CHANGED', () => {
    expect(
      resolveRecipients(
        snapshot(),
        { event: 'FUTURE_STAGES_CHANGED', affectedUnitCodes: ['NEG'] },
        'mgrNeg',
      ),
    ).toEqual(['dirProj1', 'dirProj2']);
  });

  it('autor presente em dois papéis (Diretoria e gerente) sai uma só vez e os demais ficam', () => {
    const s = snapshot();
    s.roleHolders.DIR_PROJ = ['mgrNeg', 'dirProj2'];
    expect(
      resolveRecipients(s, { event: 'STAGE_COMPLETED', nextUnitCode: 'NEG' }, 'mgrNeg'),
    ).toEqual(['dirProj2']);
  });

  it('autor duplicado que continua sendo único destinatário após a deduplicação sai da lista', () => {
    expect(
      resolveRecipients(
        snapshot(),
        { event: 'TEAM_CONFIRMED', teamUserIds: ['x', 'x'] },
        'x',
      ),
    ).toEqual([]);
  });

  it('autor que não é destinatário não altera a lista; actorId nulo ou ausente também não', () => {
    const ctx = { event: 'STAGE_RELEASED', unitCode: 'NEG' } as const;
    expect(resolveRecipients(snapshot(), ctx, 'outro')).toEqual(['mgrNeg']);
    expect(resolveRecipients(snapshot(), ctx, null)).toEqual(['mgrNeg']);
    expect(resolveRecipients(snapshot(), ctx)).toEqual(['mgrNeg']);
  });
});
