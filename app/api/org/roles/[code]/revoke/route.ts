import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withAuth, assert } from '@/lib/api';
import { canManageOrgRoles } from '@/lib/permissions';
import { revokeOrgRole } from '@/lib/org/role-service';
import { withOrgErrors } from '@/lib/org/manager-service';
import { loadActorOrgForUnits } from '@/lib/org/load';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { code: string };

export const POST = withAuth<Params>(async (request, { params, actor }) => {
  const { userId } = z.object({ userId: z.string().min(1) }).parse(await request.json());
  await withOrgErrors(() =>
    prisma.$transaction(async (tx) => {
      // Sem unidade específica: a leitura confirma que a hierarquia está disponível (503 se não).
      const scoped = await loadActorOrgForUnits(tx, actor, []);
      assert(canManageOrgRoles(scoped), 'Você não pode gerenciar papéis de direção.');
      return revokeOrgRole(tx, params.code, userId, scoped);
    }),
  );
  return NextResponse.json({ success: true }, { status: 200 });
});
