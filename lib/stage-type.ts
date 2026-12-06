import { normalizePhaseName } from '@/lib/validations';

export const STAGE_TYPES = [
  'REUNIAO_MARCADA',
  'RD',
  'RP',
  'GANHO',
  'PERDIDO',
  'OUTRA',
  'NAO_CLASSIFICADA',
] as const;

export type StageType = (typeof STAGE_TYPES)[number];

export const UNIQUE_STAGE_TYPES: readonly StageType[] = [
  'REUNIAO_MARCADA',
  'RD',
  'RP',
  'GANHO',
  'PERDIDO',
];

/** Sugere uma classificação a partir do nome; a pessoa ainda precisa confirmá-la. */
export function suggestStageType(phaseName: string): StageType {
  const normalized = normalizePhaseName(phaseName);

  if (normalized.includes('perdido')) return 'PERDIDO';
  if (normalized.includes('ganho') || normalized.includes('fechado')) return 'GANHO';
  if (normalized.includes('proposta') || normalized === 'rp') return 'RP';
  if (normalized.includes('diagnostico') || normalized === 'rd') return 'RD';
  if (normalized.includes('reuniao')) return 'REUNIAO_MARCADA';
  return 'NAO_CLASSIFICADA';
}

export function validatePipeStageTypes(
  phases: readonly { id: string; stageType: StageType; isFinal: boolean }[],
): { ok: true } | { ok: false; error: string } {
  for (const stageType of UNIQUE_STAGE_TYPES) {
    if (phases.filter((phase) => phase.stageType === stageType).length > 1) {
      return { ok: false, error: `Só pode haver uma etapa do tipo ${stageType} por funil.` };
    }
  }

  if (phases.some((phase) => (phase.stageType === 'GANHO' || phase.stageType === 'PERDIDO') && !phase.isFinal)) {
    return { ok: false, error: 'Etapas do tipo GANHO ou PERDIDO precisam estar marcadas como finais.' };
  }

  return { ok: true };
}
