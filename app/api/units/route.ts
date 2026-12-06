import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/api';
import { loadOrgSnapshot } from '@/lib/org/load';
import { unitAuthority } from '@/lib/org/graph';
import type { UnitAuthority } from '@/lib/org/types';
export const dynamic = 'force-dynamic';

type Brief = { id: string; name: string; avatar: string | null };

/**
 * Departamentos e setores com gerente atual e total de membros ativos.
 *
 * Campos de vacância/delegação (somente leitura, para ORIENTAR a tela /team; as rotas de escrita
 * revalidam tudo no servidor):
 *  - `vacant`: `true` sem gerente oficial ativo; `null` se a hierarquia não pôde ser lida agora.
 *  - `acting`: quem exerce a gerência na vacância (`COVERAGE` = Responsavel_Imediato, `DELEGATION`).
 *  - `delegation`: delegação ativa (id, delegado, quem concedeu) ou `null`.
 *  - `eligibleDelegates`: assessores ativos da própria unidade; só vai para quem cobre a vacância
 *    (quem não pode delegar recebe lista vazia).
 */
export const GET = withAuth(async (_req, { actor }) => {
  const units = await prisma.unit.findMany({
    orderBy: [{ type: 'asc' }, { name: 'asc' }],
    include: {
      departmentMembers: {
        where: { status: 'ATIVO' },
        select: { id: true, name: true, avatar: true, departmentRole: true, globalRole: true },
      },
      sectorMembers: {
        where: { user: { status: 'ATIVO' } },
        select: { role: true, user: { select: { id: true, name: true, avatar: true, globalRole: true } } },
      },
    },
  });

  // Leitura da hierarquia: se falhar, os campos de vacância ficam nulos (a lista segue funcionando).
  let authorities: Record<string, UnitAuthority> | null = null;
  try {
    const { snapshot, unitCodes } = await loadOrgSnapshot(prisma);
    authorities = Object.fromEntries(unitCodes.map((c) => [c, unitAuthority(snapshot, c)]));
  } catch {
    authorities = null;
  }

  const [delegations, assignments, sectorManagers] = authorities
    ? await Promise.all([
      prisma.managerDelegation.findMany({
        where: { revokedAt: null },
        select: {
          id: true,
          grantedById: true,
          grantedAt: true,
          unit: { select: { code: true } },
          delegate: { select: { id: true, name: true, avatar: true } },
        },
      }),
      prisma.unitManagerAssignment.findMany({ select: { userId: true } }),
      prisma.sectorMember.findMany({ where: { role: 'GERENTE' }, select: { userId: true } }),
    ])
    : [[], [], []];
  const managerIds = new Set([...assignments.map((a) => a.userId), ...sectorManagers.map((s) => s.userId)]);

  // Nomes de quem cobre a vacância.
  const coverIds = new Set<string>();
  for (const a of Object.values(authorities ?? {})) {
    if (a.status === 'VACANT') a.responsibleIds.forEach((id) => coverIds.add(id));
  }
  const coverUsers = coverIds.size
    ? await prisma.user.findMany({ where: { id: { in: [...coverIds] } }, select: { id: true, name: true, avatar: true } })
    : [];
  const coverById = new Map<string, Brief>(coverUsers.map((u) => [u.id, u]));

  return NextResponse.json(
    units.map((u) => {
      const manager =
        u.type === 'DEPARTAMENTO'
          ? u.departmentMembers.find((m) => m.departmentRole === 'GERENTE') ?? null
          : u.sectorMembers.find((m) => m.role === 'GERENTE')?.user ?? null;

      const authority = authorities?.[u.code] ?? null;
      const vacant = authority ? authority.status !== 'MANAGED' : null;
      const delegationRow = delegations.find((d) => d.unit.code === u.code) ?? null;

      const acting: { id: string; name: string; capacity: 'COVERAGE' | 'DELEGATION' }[] = [];
      if (authority?.status === 'VACANT') {
        for (const id of authority.responsibleIds) {
          const p = coverById.get(id);
          if (p) acting.push({ id: p.id, name: p.name, capacity: 'COVERAGE' });
        }
        if (delegationRow && authority.delegateIds.includes(delegationRow.delegate.id)) {
          acting.push({ id: delegationRow.delegate.id, name: delegationRow.delegate.name, capacity: 'DELEGATION' });
        }
      }

      const actorCovers = authority?.status === 'VACANT' && authority.responsibleIds.includes(actor.id);
      const members: (Brief & { globalRole: unknown; isManager: boolean })[] =
        u.type === 'DEPARTAMENTO'
          ? u.departmentMembers.map((m) => ({ ...m, isManager: m.departmentRole === 'GERENTE' }))
          : u.sectorMembers.map((m) => ({ ...m.user, isManager: m.role === 'GERENTE' }));
      const eligibleDelegates = actorCovers
        ? members
          .filter((m) => !m.globalRole && !m.isManager && !managerIds.has(m.id))
          .map((m) => ({ id: m.id, name: m.name, avatar: m.avatar }))
        : [];

      return {
        id: u.id,
        code: u.code,
        name: u.name,
        type: u.type,
        manager: manager ? { id: manager.id, name: manager.name, avatar: manager.avatar } : null,
        memberCount: u.type === 'DEPARTAMENTO' ? u.departmentMembers.length : u.sectorMembers.length,
        vacant,
        acting,
        delegation: delegationRow
          ? {
            id: delegationRow.id,
            grantedById: delegationRow.grantedById,
            grantedAt: delegationRow.grantedAt.toISOString(),
            delegate: { id: delegationRow.delegate.id, name: delegationRow.delegate.name },
          }
          : null,
        eligibleDelegates,
      };
    })
  );
});
