import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, assert, badRequest, notFound } from '@/lib/api';
import { audit } from '@/lib/audit';
import { canManageManagers, canManageSectorMembers } from '@/lib/permissions';
import { getUnitByCode } from '@/lib/units';
import { clearManager, OrgServiceError } from '@/lib/org/manager-service';
import { loadActorOrgForUnits } from '@/lib/org/load';

type Params = { code: string; userId: string };

/** Remove um membro de um setor. Remover o Gerente do setor exige a Presidência. */
export const DELETE = withAuth<Params>(async (_req, { params, actor }) => {
  const unit = await getUnitByCode(params.code);
  if (unit.type !== 'SETOR') throw badRequest('Só é possível remover membros de setores.');
  // Hierarquia deste setor lida agora (503 se indisponível; vale também para Presidência/Vice).
  const scoped = await loadActorOrgForUnits(prisma, actor, [unit.code]);
  assert(canManageSectorMembers(scoped, unit.code), 'Apenas a Presidência ou o Gerente deste setor remove membros.');

  const membership = await prisma.sectorMember.findUnique({
    where: { userId_unitId: { userId: params.userId, unitId: unit.id } },
  });
  if (!membership) throw notFound('Este membro não participa do setor.');
  if (membership.role === 'GERENTE') {
    assert(canManageManagers(scoped, unit.code), 'Apenas quem nomeia o gerente remove o Gerente do setor.');
  }

  await prisma.$transaction(async (tx) => {
    if (membership.role === 'GERENTE') {
      // Já autorizado acima; o serviço remove a gerência oficial e rebaixa o espelho legado.
      try {
        await clearManager(tx, unit.code, scoped, { checkPermission: false, reason: 'Saída do setor' });
      } catch (e) {
        // Dado legado sem gerência oficial registrada: segue com a remoção do vínculo.
        if (!(e instanceof OrgServiceError && e.code === 'NO_MANAGER')) throw e;
      }
    }
    await tx.sectorMember.delete({ where: { id: membership.id } });
    await audit(tx, {
      actorId: actor.id,
      action: 'SECTOR_MEMBER_REMOVED',
      targetUserId: params.userId,
      unitId: unit.id,
      before: { sector: unit.code, role: membership.role },
    });
  });

  return NextResponse.json({ success: true });
});
