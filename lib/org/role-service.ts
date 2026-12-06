import 'server-only';
/**
 * Concessão e revogação de Papel_de_Direcao (Spec execucao-projetos, tarefa 4.4; R11.4, R11.5).
 * Papéis de fonte `globalRole` (Presidência/Vice) são recusados: seus titulares vêm do cargo global.
 */
import { audit } from '@/lib/audit';
import { canManageOrgRoles, type Person } from '@/lib/permissions';
import { OrgServiceError, type ManagerDb } from './manager-service';

async function loadRole(db: ManagerDb, code: string) {
  const role = await db.orgRole.findUnique({
    where: { code },
    select: { id: true, code: true, name: true, globalRole: true },
  });
  if (!role) throw new OrgServiceError(404, 'Papel não encontrado.', 'ROLE_NOT_FOUND');
  if (role.globalRole) {
    throw new OrgServiceError(
      422,
      'Este papel é definido pelo cargo de Presidente ou Vice e não pode ser alterado aqui.',
      'ROLE_FROM_GLOBAL_ROLE',
    );
  }
  return role;
}

export async function grantOrgRole(db: ManagerDb, code: string, userId: string, actor: Person) {
  if (!canManageOrgRoles(actor)) {
    throw new OrgServiceError(403, 'Você não pode conceder papéis de direção.', 'FORBIDDEN');
  }
  const role = await loadRole(db, code);
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, status: true } });
  if (!user || user.status !== 'ATIVO') {
    throw new OrgServiceError(400, 'Apenas membros ativos podem receber papéis de direção.', 'HOLDER_NOT_ACTIVE');
  }
  const existing = await db.orgRoleHolder.findFirst({
    where: { roleId: role.id, userId, revokedAt: null },
    select: { id: true },
  });
  if (existing) throw new OrgServiceError(409, 'Esta pessoa já ocupa este papel.', 'ALREADY_HOLDER');

  const holder = await db.orgRoleHolder.create({
    data: { roleId: role.id, userId, grantedById: actor.id },
    select: { id: true },
  });
  await audit(db, {
    actorId: actor.id,
    action: 'ORG_ROLE_GRANTED',
    targetUserId: userId,
    before: null,
    after: { role: role.code, holderId: holder.id },
  });
  return { holderId: holder.id };
}

export async function revokeOrgRole(db: ManagerDb, code: string, userId: string, actor: Person) {
  if (!canManageOrgRoles(actor)) {
    throw new OrgServiceError(403, 'Você não pode revogar papéis de direção.', 'FORBIDDEN');
  }
  const role = await loadRole(db, code);
  const holder = await db.orgRoleHolder.findFirst({
    where: { roleId: role.id, userId, revokedAt: null },
    select: { id: true },
  });
  if (!holder) throw new OrgServiceError(404, 'Esta pessoa não ocupa este papel.', 'NOT_HOLDER');

  await db.orgRoleHolder.update({
    where: { id: holder.id },
    data: { revokedAt: new Date(), revokedById: actor.id },
  });
  await audit(db, {
    actorId: actor.id,
    action: 'ORG_ROLE_REVOKED',
    targetUserId: userId,
    before: { role: role.code, holderId: holder.id },
    after: null,
  });
  return { holderId: holder.id };
}
