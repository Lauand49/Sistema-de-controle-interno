import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withAuth, assert } from '@/lib/api';
import { canManageManagers } from '@/lib/permissions';
import { appointManager, clearManager, withOrgErrors } from '@/lib/org/manager-service';
import { loadActorOrgForUnits } from '@/lib/org/load';

type Params = { code: string };

/**
 * Nomeia o Gerente da unidade. Se já houver um, exige `confirmReplace: true`
 * (senão responde 409 com o gerente atual) e rebaixa o anterior a Assessor/Membro.
 * Toda escrita de gerência passa por `lib/org/manager-service`.
 * A autorização usa a hierarquia desta unidade lida NA HORA, dentro da transação (503 se indisponível).
 */
export const PUT = withAuth<Params>(async (request, { params, actor }) => {
  const { userId, confirmReplace } = z
    .object({ userId: z.string().min(1), confirmReplace: z.boolean().optional() })
    .parse(await request.json());

  const result = await withOrgErrors(() =>
    prisma.$transaction(async (tx) => {
      const scoped = await loadActorOrgForUnits(tx, actor, [params.code]);
      assert(canManageManagers(scoped, params.code), 'Você não pode nomear o gerente desta unidade.');
      return appointManager(tx, params.code, userId, scoped, { confirmReplace });
    }),
  );

  return NextResponse.json({ success: true, replaced: result.replaced ?? null });
});

/** Remove o Gerente atual (vira Assessor/Membro). */
export const DELETE = withAuth<Params>(async (_req, { params, actor }) => {
  await withOrgErrors(() =>
    prisma.$transaction(async (tx) => {
      const scoped = await loadActorOrgForUnits(tx, actor, [params.code]);
      assert(canManageManagers(scoped, params.code), 'Você não pode remover o gerente desta unidade.');
      return clearManager(tx, params.code, scoped);
    }),
  );
  return NextResponse.json({ success: true });
});
