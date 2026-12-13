import { normalizePhaseName } from '@/lib/validations';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';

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

export type PipeClassification = 'LEGADO' | 'CLASSIFICADO' | 'MISTO';

/**
 * Situação de classificação do funil, a partir dos tipos das Etapas (Spec fluxo comercial R1.3/R1.4).
 * A Spec define o comportamento por Etapa, não por funil; aqui:
 * - LEGADO: todas as Etapas NAO_CLASSIFICADA (vale o comportamento antigo, por nome);
 * - CLASSIFICADO: nenhuma Etapa NAO_CLASSIFICADA (vale só o tipo);
 * - MISTO: Etapas dos dois tipos; na Precificação segue a regra do CLASSIFICADO (D-64).
 */
export function classifyPipe(phases: readonly { stageType: string }[]): PipeClassification {
  const unclassified = phases.filter((phase) => phase.stageType === 'NAO_CLASSIFICADA').length;
  if (unclassified === 0) return 'CLASSIFICADO';
  return unclassified === phases.length ? 'LEGADO' : 'MISTO';
}

export function isClassifiedStageType(stageType: string | null | undefined): boolean {
  return !!stageType && stageType !== 'NAO_CLASSIFICADA';
}

/** Código estável da recusa de mover um Card de Etapa classificada para uma sem classificação (L-6). */
export const UNCLASSIFIED_TARGET_STAGE = 'UNCLASSIFIED_TARGET_STAGE';

/**
 * Fluxo comercial = funil da unidade de vendas (`COMMERCIAL_CONFIG.salesUnitCode`), o mesmo critério que decide
 * onde o StageTypeClassifier aparece e quem pode classificar etapas. Ter uma etapa OUTRA não torna um funil comercial (D-66).
 */
export function isCommercialFlowUnit(unitCode: string | null | undefined): boolean {
  return !!unitCode && unitCode === COMMERCIAL_CONFIG.salesUnitCode;
}

/** Quem edita a unidade classifica etapas, mas só no funil comercial (espelha a rota de classificação e a tela). */
export function canClassifyStages(unitCode: string | null | undefined, canEdit = true): boolean {
  return canEdit && isCommercialFlowUnit(unitCode);
}

/**
 * Ponto único de decisão (D-65/D-66): no fluxo comercial, Card em Etapa classificada (inclusive OUTRA) não vai para
 * Etapa NAO_CLASSIFICADA, nem por movimentação nem por reabertura. Card em Etapa NAO_CLASSIFICADA (funil legado ou misto)
 * segue livre. Funis operacionais seguem as regras normais, inclusive OUTRA → NAO_CLASSIFICADA.
 */
export function isUnclassifiedTargetBlocked(
  source: { stageType?: string | null },
  target: { stageType?: string | null },
  unitCode: string | null | undefined,
): boolean {
  return isCommercialFlowUnit(unitCode) && isClassifiedStageType(source.stageType) && !isClassifiedStageType(target.stageType);
}

export function unclassifiedTargetMessage(
  targetName: string,
  options: { canClassify?: boolean; action?: 'move' | 'reopen' } = {},
): string {
  const { canClassify = true, action = 'move' } = options;
  const verb = action === 'reopen' ? 'reabrir este Card nela' : 'mover este Card para ela';
  if (canClassify) {
    return `A etapa "${targetName}" ainda não foi classificada. Escolha outra etapa ou classifique-a no funil (tipo comercial da etapa) antes de ${verb}.`;
  }
  return `A etapa "${targetName}" ainda não foi classificada. Escolha outra etapa ou peça a quem gerencia o funil de vendas para classificá-la antes de ${verb}.`;
}
/**
 * D-70: a leitura do PDF por IA só vale em Etapa classificada como RP. Uma Etapa NAO_CLASSIFICADA, mesmo chamada "Proposta",
 * não é elegível (nem pelo nome). A rota de extração responde 422 com este código e `canClassify`.
 */
export const STAGE_NOT_CLASSIFIED_RP = 'STAGE_NOT_CLASSIFIED_RP';
export function stageNotClassifiedRpMessage(canClassify: boolean): string {
  const base = 'A leitura do PDF por IA só está disponível em etapa classificada como Reunião de Proposta (RP), e esta etapa ainda não foi classificada.';
  return canClassify
    ? `${base} Classifique a etapa no funil para usar a leitura automática; enquanto isso, preencha os campos manualmente.`
    : `${base} Peça a quem gerencia o funil de vendas para classificar a etapa; enquanto isso, preencha os campos manualmente.`;
}
