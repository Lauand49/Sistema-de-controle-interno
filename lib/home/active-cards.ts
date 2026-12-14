/**
 * Cards ativos da Home (puro e isomórfico).
 *
 * Card_Ativo: Card sem `cancelledAt` numa Etapa aberta, isto é, Etapa não final cujo Tipo_Efetivo não é ganho
 * nem perdido. O Tipo_Efetivo vem de `stageEffectiveKind` (`lib/funnel-gate.ts`): o tipo da Etapa quando
 * classificada e `phaseKind(nome)` quando NAO_CLASSIFICADA (Req. 1.2, 1.3).
 */
import { stageEffectiveKind, type PhaseKind } from '@/lib/funnel-gate';
import type { StageType } from '@/lib/stage-type';

export type EffectiveKind = PhaseKind;

export interface HomePhase {
  name: string;
  stageType: StageType;
}

export function effectiveKind(phase: HomePhase): EffectiveKind {
  return stageEffectiveKind(phase);
}

export function isOpenPhase(phase: HomePhase & { isFinal: boolean }): boolean {
  if (phase.isFinal) return false;
  const kind = effectiveKind(phase);
  return kind !== 'ganho' && kind !== 'perdido';
}

export function countActiveCards(
  phases: readonly (HomePhase & { isFinal: boolean; cards: readonly { cancelledAt: Date | null }[] })[],
): number {
  let total = 0;
  for (const phase of phases) {
    if (!isOpenPhase(phase)) continue;
    for (const card of phase.cards) if (card.cancelledAt === null) total++;
  }
  return total;
}
