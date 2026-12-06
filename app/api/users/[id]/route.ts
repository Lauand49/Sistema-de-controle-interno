import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound } from '@/lib/api';
import { withAllUnitsOrg } from '@/lib/org/all-units';
import { canEditProfile, canViewPendingUsers, isGlobal, progressScope } from '@/lib/permissions';
import { findUserDTO, forViewer } from '@/lib/users';

type Params = { id: string };

const profileSchema = z.object({
  name: z.string().trim().min(2, 'O nome deve ter pelo menos 2 caracteres').optional(),
  avatar: z.string().url('URL de avatar inválida').optional().nullable().or(z.literal('')),
  /** Título exibido. Apenas a Presidência altera. */
  cargo: z.string().trim().max(80).optional().nullable(),
});

/**
 * Perfil + progresso individual, conforme o escopo da matriz:
 * Presidência/próprio/Gerente do depto → tudo; Gerente de Setor → só itens do(s) setor(es).
 */
export const GET = withAuth<Params>(async (_req, { params, actor: base }) => {
  const found = await findUserDTO(params.id);
  if (!found) throw notFound('Membro não encontrado.');
  // Escopo: o departamento e os setores do alvo (progressScope e último acesso). Para a fila de
  // pendentes (canViewPendingUsers: gerência de qualquer departamento) a carga é de todas as
  // unidades. Presidência/Vice não consultam a hierarquia. Sem cache; fora do ar = 503.
  const actor =
    found.status === 'PENDENTE'
      ? await withAllUnitsOrg(base)
      : isGlobal(base)
        ? base
        : await withUnitOrg(base, [
            ...(found.departmentCode ? [found.departmentCode] : []),
            ...found.sectors.map((s) => s.code),
          ]);
  if (found.status === 'PENDENTE') {
    assert(canViewPendingUsers(actor) || actor.id === found.id);
  }
  // As regras usam o alvo completo; o que sai na resposta omite o último acesso de quem não pode acompanhá-lo.
  const target = forViewer(actor, found);

  const scope = progressScope(actor, found);
  if (!scope) return NextResponse.json({ ...target, progressScope: null });

  const unitFilter = scope === 'ALL' ? undefined : { code: { in: scope } };

  const cardWhere: Prisma.CardWhereInput = { assigneeId: target.id };
  if (unitFilter) cardWhere.phase = { pipe: { unit: unitFilter } };
  const taskWhere: Prisma.TaskWhereInput = { assigneeId: target.id };
  if (unitFilter) taskWhere.unit = unitFilter;

  const [assignedCards, assignedTasks, assignedLeads] = await Promise.all([
    prisma.card.findMany({ where: cardWhere, include: { phase: true }, orderBy: { updatedAt: 'desc' } }),
    prisma.task.findMany({ where: taskWhere, orderBy: { updatedAt: 'desc' } }),
    scope === 'ALL'
      ? prisma.prospectLead.findMany({ where: { assignedTo: target.id }, orderBy: { updatedAt: 'desc' } })
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    ...target,
    progressScope: scope,
    assignedCards,
    assignedTasks,
    assignedLeads,
    _count: {
      assignedCards: assignedCards.length,
      assignedTasks: assignedTasks.length,
      assignedLeads: assignedLeads.length,
    },
  });
});

/** Dados básicos do perfil. Cargos e vínculos: /api/users/[id]/hierarchy e /api/units. */
export const PATCH = withAuth<Params>(async (request, { params, actor }) => {
  const data = profileSchema.parse(await request.json());
  const target = await findUserDTO(params.id);
  if (!target) throw notFound('Membro não encontrado.');
  assert(canEditProfile(actor, target), 'Você só pode editar o seu próprio perfil.');
  if (data.cargo !== undefined) {
    assert(isGlobal(actor), 'Apenas a Presidência altera o título exibido.');
  }

  await prisma.user.update({
    where: { id: params.id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.avatar !== undefined ? { avatar: data.avatar || null } : {}),
      ...(data.cargo !== undefined ? { cargo: data.cargo || null } : {}),
    },
  });
  return NextResponse.json(await findUserDTO(params.id));
});
