import 'server-only';
/**
 * Único escritor da gerência oficial, da delegação temporária e da nomeação (Spec execucao-projetos,
 * tarefa 4.2; requisitos 4.1, 4.2, 4.10–4.14, 11.6, 11.7).
 *
 * - Todas as funções recebem `db` (cliente ou `tx` de `prisma.$transaction`) por parâmetro, para que o
 *   chamador controle a transação e os testes usem um dublê. Nenhuma função abre transação própria:
 *   quem chama deve passar o `tx`, para que as várias escritas sejam atômicas.
 * - A gerência oficial vive em `UnitManagerAssignment` (um por unidade). As colunas legadas
 *   (`User.departmentRole`, `SectorMember.role`) são mantidas em espelho, para o restante do sistema.
 * - Erros são lançados como `OrgServiceError` (status HTTP + código + corpo extra); as rotas (4.3/4.4)
 *   os traduzem para a resposta. Mensagens em português, sem detalhe técnico.
 */
import type { Prisma } from '@prisma/client';
import { audit } from '@/lib/audit';
import { ApiError } from '@/lib/api-error';
import {
  canDelegateManager,
  canManageManagers,
  canRevokeDelegation,
  type Person,
} from '@/lib/permissions';
import { loadUnitAuthorities } from './load';

export type ManagerDb = Prisma.TransactionClient;

export class OrgServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'OrgServiceError';
  }
}

type UnitRow = { id: string; code: string; type: 'DEPARTAMENTO' | 'SETOR' };

async function getUnit(db: ManagerDb, unitCode: string): Promise<UnitRow> {
  const unit = await db.unit.findUnique({
    where: { code: unitCode },
    select: { id: true, code: true, type: true },
  });
  if (!unit) throw new OrgServiceError(404, 'Unidade não encontrada.', 'UNIT_NOT_FOUND');
  return unit;
}

/** Rebaixa, nas colunas legadas, todo gerente da unidade que não seja `exceptUserId`. */
async function demoteLegacy(db: ManagerDb, unit: UnitRow, exceptUserId: string | null) {
  const not = exceptUserId ? { not: exceptUserId } : undefined;
  if (unit.type === 'DEPARTAMENTO') {
    await db.user.updateMany({
      where: { departmentId: unit.id, departmentRole: 'GERENTE', ...(not ? { id: not } : {}) },
      data: { departmentRole: 'ASSESSOR' },
    });
  } else {
    await db.sectorMember.updateMany({
      where: { unitId: unit.id, role: 'GERENTE', ...(not ? { userId: not } : {}) },
      data: { role: 'MEMBRO' },
    });
  }
}

const demotedRole = (unit: UnitRow) => (unit.type === 'DEPARTAMENTO' ? 'ASSESSOR' : 'MEMBRO');

export interface AppointResult {
  replaced: { id: string; name: string } | null;
  fromDelegation: boolean;
}

/**
 * Nomeia o gerente oficial da unidade (Nomeacao_Formal).
 * Há gerente anterior e `confirmReplace` falso -> 409 com `requiresConfirmation` e `currentManager`.
 * Se o nomeado tinha delegação ativa nesta unidade, ela é encerrada na mesma transação.
 */
export async function appointManager(
  db: ManagerDb,
  unitCode: string,
  userId: string,
  actor: Person,
  opts: { confirmReplace?: boolean } = {},
): Promise<AppointResult> {
  if (!canManageManagers(actor, unitCode)) {
    throw new OrgServiceError(403, 'Você não pode nomear o gerente desta unidade.', 'FORBIDDEN');
  }
  const unit = await getUnit(db, unitCode);

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true, globalRole: true, departmentId: true },
  });
  if (!target || target.status !== 'ATIVO') {
    throw new OrgServiceError(400, 'Apenas membros ativos podem ser gerentes.', 'MANAGER_NOT_ACTIVE');
  }
  if (target.globalRole) {
    throw new OrgServiceError(400, 'Presidente e Vice não ocupam gerências.', 'MANAGER_IS_GLOBAL');
  }
  // O gerente precisa ser membro ativo da própria unidade (departamento: departmentId; setor: SectorMember).
  const isMember =
    unit.type === 'DEPARTAMENTO'
      ? target.departmentId === unit.id
      : (await db.sectorMember.count({ where: { userId: target.id, unitId: unit.id } })) > 0;
  if (!isMember) {
    throw new OrgServiceError(
      422,
      'Só um membro ativo da própria unidade pode ser nomeado gerente dela.',
      'MANAGER_NOT_MEMBER',
    );
  }

  const assignment = await db.unitManagerAssignment.findUnique({
    where: { unitId: unit.id },
    select: { userId: true, user: { select: { id: true, name: true } } },
  });
  const previous = assignment?.user ?? null;
  if (previous?.id === target.id) {
    throw new OrgServiceError(400, 'Este membro já é o gerente desta unidade.', 'ALREADY_MANAGER');
  }
  if (previous && !opts.confirmReplace) {
    throw new OrgServiceError(
      409,
      `${previous.name} já é gerente desta unidade. Confirme para substituir.`,
      'CONFIRM_REPLACE',
      { requiresConfirmation: true, currentManager: previous },
    );
  }

  // Oficial: um por unidade (unitId único).
  await db.unitManagerAssignment.upsert({
    where: { unitId: unit.id },
    create: { unitId: unit.id, userId: target.id, appointedById: actor.id },
    update: { userId: target.id, appointedById: actor.id, appointedAt: new Date() },
  });

  // Espelho legado. Rebaixa antes de promover (índices parciais: um gerente por unidade).
  await demoteLegacy(db, unit, target.id);
  if (unit.type === 'DEPARTAMENTO') {
    // Já validado acima: a unidade é o departamento da pessoa.
    await db.user.update({ where: { id: target.id }, data: { departmentRole: 'GERENTE' } });
  } else {
    await db.sectorMember.update({
      where: { userId_unitId: { userId: target.id, unitId: unit.id } },
      data: { role: 'GERENTE' },
    });
  }

  // Nomeação formal do delegado encerra a delegação dele nesta unidade (R4.14).
  const delegation = await db.managerDelegation.findFirst({
    where: { unitId: unit.id, delegateId: target.id, revokedAt: null },
    select: { id: true },
  });
  if (delegation) {
    await db.managerDelegation.update({
      where: { id: delegation.id },
      data: { revokedAt: new Date(), revokedById: actor.id },
    });
  }
  const fromDelegation = !!delegation;

  if (previous) {
    await audit(db, {
      actorId: actor.id,
      action: 'MANAGER_DEMOTED',
      targetUserId: previous.id,
      unitId: unit.id,
      before: { unit: unit.code, role: 'GERENTE' },
      after: { unit: unit.code, role: demotedRole(unit), replacedBy: target.id },
    });
  }
  await audit(db, {
    actorId: actor.id,
    action: 'UNIT_MANAGER_APPOINTED',
    targetUserId: target.id,
    unitId: unit.id,
    before: previous ? { unit: unit.code, previousManager: previous.id } : null,
    after: { unit: unit.code, role: 'GERENTE', fromDelegation, ...(delegation ? { delegationId: delegation.id } : {}) },
  });

  return { replaced: previous, fromDelegation };
}

/**
 * Remove o gerente oficial da unidade (ele vira Assessor/Membro).
 * `checkPermission: false` é para fluxos do sistema já autorizados por outra regra (desativação de
 * conta, troca de departamento); o padrão exige `canManageManagers`.
 */
export async function clearManager(
  db: ManagerDb,
  unitCode: string,
  actor: Person,
  opts: { checkPermission?: boolean; reason?: string } = {},
): Promise<{ removed: { id: string; name: string } }> {
  if (opts.checkPermission !== false && !canManageManagers(actor, unitCode)) {
    throw new OrgServiceError(403, 'Você não pode remover o gerente desta unidade.', 'FORBIDDEN');
  }
  const unit = await getUnit(db, unitCode);
  const assignment = await db.unitManagerAssignment.findUnique({
    where: { unitId: unit.id },
    select: { user: { select: { id: true, name: true } } },
  });
  if (!assignment) throw new OrgServiceError(400, 'Esta unidade não tem gerente.', 'NO_MANAGER');
  const removed = assignment.user;

  await db.unitManagerAssignment.delete({ where: { unitId: unit.id } });
  await demoteLegacy(db, unit, null);

  await audit(db, {
    actorId: actor.id,
    action: 'UNIT_MANAGER_CLEARED',
    targetUserId: removed.id,
    unitId: unit.id,
    before: { unit: unit.code, role: 'GERENTE' },
    after: { unit: unit.code, role: demotedRole(unit), ...(opts.reason ? { reason: opts.reason } : {}) },
  });
  return { removed };
}

/**
 * Remove todas as gerências oficiais de uma pessoa (desativação, transferência, Vice). Fluxos já
 * autorizados por outra regra: não exige `canManageManagers`. Devolve os códigos das unidades.
 */
export async function clearAllManagerships(
  db: ManagerDb,
  userId: string,
  actor: Person,
  reason: string,
): Promise<string[]> {
  const rows = await db.unitManagerAssignment.findMany({
    where: { userId },
    select: { unit: { select: { code: true } } },
  });
  const codes: string[] = [];
  for (const r of rows) {
    await clearManager(db, r.unit.code, actor, { checkPermission: false, reason });
    codes.push(r.unit.code);
  }
  return codes;
}

/** Converte `OrgServiceError` no `ApiError` das rotas (mesmo status, mensagem e corpo extra). */
export async function withOrgErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof OrgServiceError) throw new ApiError(e.status, e.message, e.extra);
    throw e;
  }
}

/**
 * Elegibilidade (D-18, R4.10/4.11): pessoa ativa, do tipo Assessor (sem globalRole e sem gerência
 * em nenhuma unidade) e membro da própria unidade em vacância.
 */
export async function isEligibleDelegate(db: ManagerDb, unit: UnitRow, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true, globalRole: true, departmentId: true, departmentRole: true },
  });
  if (!user || user.status !== 'ATIVO' || user.globalRole) return false;
  if (user.departmentRole === 'GERENTE') return false;

  const [officialCount, sectorManagerCount] = await Promise.all([
    db.unitManagerAssignment.count({ where: { userId } }),
    db.sectorMember.count({ where: { userId, role: 'GERENTE' } }),
  ]);
  if (officialCount > 0 || sectorManagerCount > 0) return false;

  if (unit.type === 'DEPARTAMENTO') return user.departmentId === unit.id;
  const membership = await db.sectorMember.count({ where: { userId, unitId: unit.id } });
  return membership > 0;
}

/** Concede delegação temporária a um assessor da unidade em vacância. */
export async function grantDelegation(
  db: ManagerDb,
  unitCode: string,
  delegateId: string,
  actor: Person,
  reason?: string | null,
): Promise<{ delegationId: string }> {
  if (!canDelegateManager(actor, unitCode)) {
    throw new OrgServiceError(403, 'Você não pode delegar a gerência desta unidade.', 'FORBIDDEN');
  }
  const unit = await getUnit(db, unitCode);

  // Vacância avaliada agora, dentro da transação (R4.11, R4.18).
  const authorities = await loadUnitAuthorities([unitCode], db);
  if (authorities[unitCode].status !== 'VACANT') {
    throw new OrgServiceError(
      409,
      'A delegação só é possível enquanto a unidade estiver sem gerente ativo.',
      'UNIT_NOT_VACANT',
    );
  }
  if (!(await isEligibleDelegate(db, unit, delegateId))) {
    throw new OrgServiceError(
      422,
      'Só um assessor ativo da própria unidade pode receber a delegação.',
      'DELEGATE_NOT_ELIGIBLE',
    );
  }
  const existing = await db.managerDelegation.findFirst({
    where: { unitId: unit.id, revokedAt: null },
    select: { id: true },
  });
  if (existing) {
    throw new OrgServiceError(409, 'Esta unidade já tem uma delegação ativa.', 'DELEGATION_ALREADY_ACTIVE');
  }

  const cleanReason = reason?.trim() ? reason.trim() : null;
  const created = await db.managerDelegation.create({
    data: { unitId: unit.id, delegateId, grantedById: actor.id, reason: cleanReason },
    select: { id: true },
  });
  await audit(db, {
    actorId: actor.id,
    action: 'MANAGER_DELEGATION_GRANTED',
    targetUserId: delegateId,
    unitId: unit.id,
    before: null,
    after: { unit: unit.code, delegationId: created.id, reason: cleanReason },
  });
  return { delegationId: created.id };
}

/**
 * Revoga a delegação (quem concedeu, Presidência ou Vice). Encerra só as permissões delegadas;
 * a cobertura do Responsavel_Imediato não é tocada. Revogar o que já foi revogado não grava nada.
 */
export async function revokeDelegation(
  db: ManagerDb,
  delegationId: string,
  actor: Person,
): Promise<{ alreadyRevoked: boolean }> {
  const delegation = await db.managerDelegation.findUnique({
    where: { id: delegationId },
    select: {
      id: true,
      delegateId: true,
      grantedById: true,
      revokedAt: true,
      unit: { select: { id: true, code: true } },
    },
  });
  if (!delegation) throw new OrgServiceError(404, 'Delegação não encontrada.', 'DELEGATION_NOT_FOUND');
  if (!canRevokeDelegation(actor, delegation)) {
    throw new OrgServiceError(403, 'Você não pode revogar esta delegação.', 'FORBIDDEN');
  }
  if (delegation.revokedAt) return { alreadyRevoked: true };

  await db.managerDelegation.update({
    where: { id: delegation.id },
    data: { revokedAt: new Date(), revokedById: actor.id },
  });
  await audit(db, {
    actorId: actor.id,
    action: 'MANAGER_DELEGATION_REVOKED',
    targetUserId: delegation.delegateId,
    unitId: delegation.unit.id,
    before: { unit: delegation.unit.code, delegationId: delegation.id },
    after: null,
  });
  return { alreadyRevoked: false };
}
