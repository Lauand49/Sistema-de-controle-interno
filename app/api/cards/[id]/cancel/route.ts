import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert } from '@/lib/api';
import { canReopenOrCancelCard } from '@/lib/permissions';
import { cancelCardSchema } from '@/lib/commercial/validations';
import { reverseCommercialCard, CommercialRepositoryError } from '@/lib/commercial/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAuth<{ id: string }>(async (request, { params, actor }) => {
  const input = cancelCardSchema.parse(await request.json());
  const card = await prisma.card.findUnique({
    where: { id: params.id },
    select: { phase: { select: { pipe: { select: { unit: { select: { code: true } } } } } } },
  });
  if (!card) return NextResponse.json({ error: 'Card não encontrado.' }, { status: 404 });
  const unitCode = card.phase.pipe.unit.code;
  assert(canReopenOrCancelCard(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não pode cancelar este Card.');
  try {
    await reverseCommercialCard({ cardId: params.id, action: 'CANCEL', justification: input.justification, actor });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code, ...error.details }, { status: error.status });
    throw error;
  }
});
