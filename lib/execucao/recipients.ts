/**
 * Destinatários dos avisos do módulo de execução (puro: sem Prisma, sem Node, sem relógio).
 * Requisitos 4.2, 4.3, 4.5, 4.7, 5.7, 9.3, 9.7, 9.8.
 *
 * Tudo é derivado do `OrgSnapshot` no momento da chamada (R4.18). Devolve só ids de pessoas, sem
 * duplicatas, na ordem de primeira aparição.
 */
import { unitAuthority } from '@/lib/org/graph';
import type { OrgSnapshot } from '@/lib/org/types';

export type NotificationEvent =
  | 'PROJECT_CREATED'
  | 'STAGE_RELEASED'
  | 'TEAM_CONFIRMED'
  | 'STAGE_COMPLETED'
  | 'FUTURE_STAGES_CHANGED'
  | 'DEADLINE_SUGGESTED';

export type RecipientContext =
  | { event: 'PROJECT_CREATED'; participatingUnitCodes: readonly string[] }
  | { event: 'STAGE_RELEASED'; unitCode: string }
  | { event: 'TEAM_CONFIRMED'; teamUserIds: readonly string[] }
  | {
    event: 'STAGE_COMPLETED';
    /** Unidade da próxima etapa liberada; null quando a etapa concluída era a última. */
    nextUnitCode: string | null;
  }
  | { event: 'FUTURE_STAGES_CHANGED'; affectedUnitCodes: readonly string[] }
  | { event: 'DEADLINE_SUGGESTED' };

/**
 * Quem recebe o aviso endereçado ao "gerente da unidade":
 * gerente oficial ativo; em Vacancia, o Responsavel_Imediato e o assessor com delegação eficaz (R4.7, R9.7);
 * `UNMANAGED`, ninguém (o sinal de "designar alguém" é só de interface, P-11/P-14).
 */
export function unitManagerRecipients(snapshot: OrgSnapshot, unitCode: string): string[] {
  const auth = unitAuthority(snapshot, unitCode);
  if (auth.status === 'MANAGED') return [auth.managerId];
  if (auth.status === 'VACANT') return [...auth.responsibleIds, ...auth.delegateIds];
  return [];
}

/** Titulares ativos do(s) Papel_Diretoria_de_Projetos. */
export function projectAuthorityRecipients(snapshot: OrgSnapshot): string[] {
  const out: string[] = [];
  for (const role of snapshot.roles) {
    if (role.isProjectAuthority) out.push(...(snapshot.roleHolders[role.code] ?? []));
  }
  return out;
}

function dedupe(ids: readonly string[]): string[] {
  return Array.from(new Set(ids));
}

function managersOf(snapshot: OrgSnapshot, unitCodes: readonly string[]): string[] {
  return unitCodes.flatMap((code) => unitManagerRecipients(snapshot, code));
}

/**
 * @param actorId autor da ação. Sempre removido da lista, em qualquer evento (decisão confirmada,
 *   R9.3: não se avisa a pessoa do que ela mesma fez). A ação continua no histórico (ProjectEvent).
 */
export function resolveRecipients(
  snapshot: OrgSnapshot,
  ctx: RecipientContext,
  actorId?: string | null,
): string[] {
  let raw: string[];
  switch (ctx.event) {
    case 'PROJECT_CREATED':
      raw = managersOf(snapshot, ctx.participatingUnitCodes);
      break;
    case 'STAGE_RELEASED':
      raw = unitManagerRecipients(snapshot, ctx.unitCode);
      break;
    case 'TEAM_CONFIRMED':
      raw = [...ctx.teamUserIds];
      break;
    case 'STAGE_COMPLETED':
      raw = [
        ...projectAuthorityRecipients(snapshot),
        ...(ctx.nextUnitCode ? unitManagerRecipients(snapshot, ctx.nextUnitCode) : []),
      ];
      break;
    case 'FUTURE_STAGES_CHANGED':
      // Diretoria de Projetos + gerentes das unidades afetadas (oficial, cobertura ou delegação).
      raw = [
        ...projectAuthorityRecipients(snapshot),
        ...managersOf(snapshot, ctx.affectedUnitCodes),
      ];
      break;
    case 'DEADLINE_SUGGESTED':
      raw = projectAuthorityRecipients(snapshot);
      break;
  }
  const unique = dedupe(raw);
  return actorId ? unique.filter((id) => id !== actorId) : unique;
}
