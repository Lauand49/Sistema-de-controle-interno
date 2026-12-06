import { describe, expect, it } from 'vitest';
import {
  allowedTransitions,
  computeStatusGeral,
  type ProjectStatus,
} from '@/lib/execucao/status';

describe('computeStatusGeral', () => {
  it('devolve cada rótulo para o estado correspondente quando não há atraso', () => {
    expect(computeStatusGeral({ status: 'AGUARDANDO_ALOCACAO', isLateOverall: false })).toBe(
      'aguardando_alocacao',
    );
    expect(computeStatusGeral({ status: 'EM_ANDAMENTO', isLateOverall: false })).toBe('em_andamento');
    expect(computeStatusGeral({ status: 'CONCLUIDO', isLateOverall: false })).toBe('concluido');
    expect(computeStatusGeral({ status: 'CANCELADO', isLateOverall: false })).toBe('cancelado');
  });

  it('marca "atrasado" em projeto aberto com atraso', () => {
    expect(computeStatusGeral({ status: 'AGUARDANDO_ALOCACAO', isLateOverall: true })).toBe('atrasado');
    expect(computeStatusGeral({ status: 'EM_ANDAMENTO', isLateOverall: true })).toBe('atrasado');
  });

  it('concluído e cancelado nunca são "atrasado", mesmo com isLateOverall', () => {
    expect(computeStatusGeral({ status: 'CONCLUIDO', isLateOverall: true })).toBe('concluido');
    expect(computeStatusGeral({ status: 'CANCELADO', isLateOverall: true })).toBe('cancelado');
  });

  it('atrasado tem precedência sobre aguardando alocação e em andamento', () => {
    const open: ProjectStatus[] = ['AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO'];
    for (const status of open) {
      expect(computeStatusGeral({ status, isLateOverall: true })).toBe('atrasado');
      expect(computeStatusGeral({ status, isLateOverall: false })).not.toBe('atrasado');
    }
  });
});

describe('allowedTransitions', () => {
  it('permite apenas as arestas previstas', () => {
    expect(allowedTransitions('AGUARDANDO_ALOCACAO').sort()).toEqual(['CANCELADO', 'EM_ANDAMENTO']);
    expect(allowedTransitions('EM_ANDAMENTO').sort()).toEqual(['CANCELADO', 'CONCLUIDO']);
  });

  it('CONCLUIDO e CANCELADO não têm saída', () => {
    expect(allowedTransitions('CONCLUIDO')).toEqual([]);
    expect(allowedTransitions('CANCELADO')).toEqual([]);
  });

  it('proíbe voltar e pular etapas', () => {
    expect(allowedTransitions('EM_ANDAMENTO')).not.toContain('AGUARDANDO_ALOCACAO');
    expect(allowedTransitions('AGUARDANDO_ALOCACAO')).not.toContain('CONCLUIDO');
  });

  it('devolve cópia: alterar o resultado não afeta chamadas futuras', () => {
    allowedTransitions('EM_ANDAMENTO').push('AGUARDANDO_ALOCACAO');
    expect(allowedTransitions('EM_ANDAMENTO')).not.toContain('AGUARDANDO_ALOCACAO');
  });
});
