import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert } from '@/lib/api';
import { canAdjustCardValue } from '@/lib/permissions';
import { valueAdjustmentSchema } from '@/lib/commercial/validations';
import { adjustCommercialValue, CommercialRepositoryError } from '@/lib/commercial/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAuth<{ id: string }>(async (request, { params, actor }) => {
  const input = valueAdjustmentSchema.parse(await request.json());
  const card = await prisma.card.findUnique({
    where: { id: params.id },
    select: { phase: { select: { pipe: { select: { unit: { select: { code: true } } } } } } },
  });
  if (!card) return NextResponse.json({ error: 'Card não encontrado.' }, { status: 404 });
  const unitCode = card.phase.pipe.unit.code;
  assert(canAdjustCardValue(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não pode alterar este Card.');
  try {
    await adjustCommercialValue({ cardId: params.id, value: input.value, justification: input.justification, actor });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    throw error;
  }
});
