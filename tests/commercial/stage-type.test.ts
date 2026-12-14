/** Tarefa 2.8: suggestStageType e validatePipeStageTypes (R1.6, R1.7, R16.3, R16.4, R17.5). */
import { describe, expect, it } from 'vitest';
import { STAGE_TYPES, UNIQUE_STAGE_TYPES, suggestStageType, validatePipeStageTypes, type StageType } from '@/lib/stage-type';

const phase = (id: string, stageType: StageType, isFinal = false) => ({ id, stageType, isFinal });

describe('suggestStageType', () => {
  it.each([
    ['Diagnóstico', 'RD'],
    ['diagnostico', 'RD'],
    ['Reunião de diagnóstico', 'RD'],
    ['RD', 'RD'],
    ['Proposta', 'RP'],
    ['Reunião de proposta', 'RP'],
    ['RP', 'RP'],
    ['Reunião marcada', 'REUNIAO_MARCADA'],
    ['Reunião', 'REUNIAO_MARCADA'],
    ['Fechado/Ganho', 'GANHO'],
    ['Ganho', 'GANHO'],
    ['Fechado', 'GANHO'],
    ['Perdido', 'PERDIDO'],
    ['PERDIDO', 'PERDIDO'],
  ] as const)('"%s" sugere %s', (name, expected) => {
    expect(suggestStageType(name)).toBe(expected);
  });

  it.each(['Qualificação', 'Negociação', 'Contrato', '', '   ', 'xyz'])('nome sem correspondência ("%s") sugere NAO_CLASSIFICADA', (name) => {
    expect(suggestStageType(name)).toBe('NAO_CLASSIFICADA');
  });

  it('a sugestão é sempre um tipo conhecido e nunca é OUTRA (só a pessoa escolhe OUTRA)', () => {
    for (const name of ['Diagnóstico', 'Proposta', 'Qualquer coisa', 'Perdido']) {
      const suggested = suggestStageType(name);
      expect(STAGE_TYPES).toContain(suggested);
      expect(suggested).not.toBe('OUTRA');
    }
  });
});

describe('validatePipeStageTypes', () => {
  it('aceita o funil padrão da SciTec', () => {
    const phases = [
      phase('a', 'REUNIAO_MARCADA'), phase('b', 'RD'), phase('c', 'RP'), phase('d', 'GANHO', true), phase('e', 'PERDIDO', true),
    ];
    expect(validatePipeStageTypes(phases)).toEqual({ ok: true });
  });

  it.each(UNIQUE_STAGE_TYPES)('recusa duas Etapas do tipo %s, com mensagem em português', (type) => {
    const isFinal = type === 'GANHO' || type === 'PERDIDO';
    const result = validatePipeStageTypes([phase('a', type, isFinal), phase('b', type, isFinal)]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(`Só pode haver uma etapa do tipo ${type} por funil.`);
  });

  it.each(['GANHO', 'PERDIDO'] as const)('recusa Etapa %s que não seja final', (type) => {
    const result = validatePipeStageTypes([phase('a', type, false)]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('Etapas do tipo GANHO ou PERDIDO precisam estar marcadas como finais.');
  });

  it('aceita funil sem RD (e sem RP): a falta de uma etapa não é erro (R17.5)', () => {
    expect(validatePipeStageTypes([phase('a', 'REUNIAO_MARCADA'), phase('b', 'GANHO', true), phase('c', 'PERDIDO', true)])).toEqual({ ok: true });
    expect(validatePipeStageTypes([])).toEqual({ ok: true });
  });

  it('OUTRA e NAO_CLASSIFICADA podem se repetir', () => {
    expect(validatePipeStageTypes([
      phase('a', 'OUTRA'), phase('b', 'OUTRA'), phase('c', 'NAO_CLASSIFICADA'), phase('d', 'NAO_CLASSIFICADA'),
    ])).toEqual({ ok: true });
  });

  it('Etapa RD/RP/REUNIAO_MARCADA/OUTRA pode ser final ou não (só GANHO e PERDIDO exigem final)', () => {
    expect(validatePipeStageTypes([phase('a', 'RD', true), phase('b', 'OUTRA', true), phase('c', 'RP', false)])).toEqual({ ok: true });
  });

  it('a repetição é recusada mesmo com tipos únicos diferentes no meio', () => {
    expect(validatePipeStageTypes([phase('a', 'RD'), phase('b', 'RP'), phase('c', 'RD')]).ok).toBe(false);
  });
});
