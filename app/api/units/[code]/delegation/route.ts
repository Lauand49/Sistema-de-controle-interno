import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withAuth, assert, notFound } from '@/lib/api';
import { canDelegateManager } from '@/lib/permissions';
import { getUnitByCode } from '@/lib/units';
import { grantDelegation, revokeDelegation, withOrgErrors } from '@/lib/org/manager-service';
import { loadActorOrgForUnits } from '@/lib/org/load';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { code: string };

/** Delega a gerência da unidade (em vacância) a um assessor da própria unidade. */
export const POST = withAuth<Params>(async (request, { params, actor }) => {
  const { userId, reason } = z
    .object({ userId: z.string().min(1), reason: z.string().max(500).nullish() })
    .parse(await request.json());
  const unit = await getUnitByCode(params.code);
  const result = await withOrgErrors(() =>
    prisma.$transaction(async (tx) => {
      // Cobertura e delegação lidas agora, na transação (503 se a hierarquia estiver indisponível).
      const scoped = await loadActorOrgForUnits(tx, actor, [unit.code]);
      assert(canDelegateManager(scoped, unit.code), 'Você não pode delegar a gerência desta unidade.');
      return grantDelegation(tx, unit.code, userId, scoped, reason);
    }),
  );
  return NextResponse.json({ success: true, delegationId: result.delegationId }, { status: 201 });
});

/** Revoga a delegação ativa da unidade. */
export const DELETE = withAuth<Params>(async (_req, { params, actor }) => {
  const unit = await getUnitByCode(params.code);
  const active = await prisma.managerDelegation.findFirst({
    where: { unitId: unit.id, revokedAt: null },
    select: { id: true },
  });
  if (!active) throw notFound('Não há delegação ativa nesta unidade.');
  await withOrgErrors(() =>
    prisma.$transaction(async (tx) => {
      const scoped = await loadActorOrgForUnits(tx, actor, [unit.code]);
      return revokeDelegation(tx, active.id, scoped);
    }),
  );
  return NextResponse.json({ success: true });
});
