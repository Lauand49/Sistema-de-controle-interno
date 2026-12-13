import { NextResponse } from 'next/server';
import { z } from 'zod';
import { justification } from '@/lib/commercial/validations';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert } from '@/lib/api';
import { canReopenOrCancelCard } from '@/lib/permissions';
import { UNCLASSIFIED_TARGET_STAGE, canClassifyStages } from '@/lib/stage-type';
import { reverseCommercialCard, CommercialRepositoryError } from '@/lib/commercial/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const inputSchema = z.object({ targetPhaseId: z.string().trim().min(1), justification }).strict();

export const POST = withAuth<{ id: string }>(async (request, { params, actor }) => {
  const input = inputSchema.parse(await request.json());
  const card = await prisma.card.findUnique({
    where: { id: params.id },
    select: { phase: { select: { pipe: { select: { unit: { select: { code: true } } } } } } },
  });
  if (!card) return NextResponse.json({ error: 'Card não encontrado.' }, { status: 404 });
  const unitCode = card.phase.pipe.unit.code;
  assert(canReopenOrCancelCard(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não pode reabrir este Card.');
  try {
    await reverseCommercialCard({ cardId: params.id, action: 'REOPEN', targetPhaseId: input.targetPhaseId, justification: input.justification, actor, canClassify: canClassifyStages(unitCode) });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code, ...error.details, ...(error.code === UNCLASSIFIED_TARGET_STAGE ? { canClassify: canClassifyStages(unitCode), targetPhaseId: input.targetPhaseId } : {}) }, { status: error.status });
    throw error;
  }
});
