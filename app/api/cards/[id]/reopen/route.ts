import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
import { reverseCommercialCard, CommercialRepositoryError } from '@/lib/commercial/repository';

const inputSchema = z.object({ targetPhaseId: z.string().trim().min(1), justification: z.string().trim().min(1).max(1_000) }).strict();

export const POST = withAuth<{ id: string }>(async (request, { params, actor }) => {
  const input = inputSchema.parse(await request.json());
  const card = await prisma.card.findUnique({
    where: { id: params.id },
    select: { phase: { select: { pipe: { select: { unit: { select: { code: true } } } } } } },
  });
  if (!card) return NextResponse.json({ error: 'Card não encontrado.' }, { status: 404 });
  const unitCode = card.phase.pipe.unit.code;
  assert(canEditUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não pode reabrir este Card.');
  try {
    await reverseCommercialCard({ cardId: params.id, action: 'REOPEN', targetPhaseId: input.targetPhaseId, justification: input.justification, actor });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    throw error;
  }
});
