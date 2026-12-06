import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/api';
import { loadActorOrgForUnits } from '@/lib/org/load';
import { OrgUnavailableError } from '@/lib/org/errors';

export const dynamic = 'force-dynamic';

/**
 * Usuário da sessão (inclusive PENDENTE/INATIVO, para a interface mostrar o estado).
 *
 * O resumo `org` é do PRÓPRIO usuário, calculado na hora (sem cache), e serve APENAS para orientar a
 * navegação da interface. NÃO É AUTORITATIVO: nenhuma rota confia nele nem em permissões enviadas pelo
 * navegador; cada ação protegida recarrega a hierarquia das unidades que toca. Esta é a única carga
 * ampla (todas as unidades), feita só aqui, para usuários ATIVOS. Se falhar, a resposta segue sem `org`
 * e com `orgUnavailable: true` (a interface mostra o aviso; as áreas sem hierarquia continuam).
 */
export const GET = withAuth(
  async (_req, { actor }) => {
    if (actor.status !== 'ATIVO') return NextResponse.json(actor);
    try {
      const units = await prisma.unit.findMany({ select: { code: true } }).catch(() => {
        throw new OrgUnavailableError();
      });
      const withOrg = await loadActorOrgForUnits(
        prisma,
        actor,
        units.map((u) => u.code),
        { projectAuthority: true },
      );
      return NextResponse.json(withOrg);
    } catch (error) {
      if (!(error instanceof OrgUnavailableError)) throw error;
      return NextResponse.json({ ...actor, orgUnavailable: true });
    }
  },
  { allowInactive: true },
);
