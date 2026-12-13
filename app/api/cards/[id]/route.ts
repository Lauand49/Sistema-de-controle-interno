import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { updateCardSchema } from '@/lib/validations';
import { withAuth, withUnitOrg, assert, notFound, badRequest } from '@/lib/api';
import { canEditUnit, canViewUnit } from '@/lib/permissions';
import { assertActiveUser } from '@/lib/units';
import { CLOSING_FIELD_NAMES } from '@/lib/commercial/config';
import { normalizeMoneyInput } from '@/lib/commercial/money';
import { validateCommercialFieldValue } from '@/lib/commercial/validators';
import { ApiError } from '@/lib/api-error';
import { cardFullInclude, upsertCardFieldValues } from '@/lib/cards';

type Params = { id: string };

async function loadCard(id: string) {
  const card = await prisma.card.findUnique({
    where: { id },
    include: { phase: { select: { pipeId: true, pipe: { select: { unit: { select: { code: true } } } } } } },
  });
  if (!card) throw notFound('Card não encontrado.');
  return { card, unitCode: card.phase.pipe.unit.code, pipeId: card.phase.pipeId };
}

const sameValue = (type: string, a: string, b: string) =>
  type === 'CURRENCY' ? (normalizeMoneyInput(a) ?? a.trim()) === (normalizeMoneyInput(b) ?? b.trim()) : a.trim() === b.trim();

/** Valida tipos (400) e recusa mudança de valor final/data de fechamento de Card com fechamento (409). Não grava nada. */
async function assertFieldValuesAllowed(cardId: string, pipeId: string, fieldValues: Record<string, unknown> | undefined) {
  const entries = Object.entries(fieldValues ?? {}).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return;
  const fields = await prisma.field.findMany({
    where: { id: { in: entries.map(([id]) => id) }, phase: { pipeId } },
    select: { id: true, name: true, label: true, type: true },
  });
  const byId = new Map(fields.map((f) => [f.id, f]));
  if (byId.size !== entries.length) throw badRequest('Um ou mais campos não pertencem a este funil.');

  for (const [id, value] of entries) {
    const field = byId.get(id)!;
    const problem = validateCommercialFieldValue(field.type, value);
    if (problem) throw badRequest(`${field.label}: ${problem}`);
  }

  const closing = entries.filter(([id]) => CLOSING_FIELD_NAMES.includes(byId.get(id)!.name));
  if (closing.length === 0) return;
  const event = await prisma.commercialEvent.findFirst({ where: { cardId, type: 'CLOSED_WON' }, select: { id: true } });
  if (!event) return;
  const stored = await prisma.cardFieldValue.findMany({
    where: { cardId, fieldId: { in: closing.map(([id]) => id) } },
    select: { fieldId: true, value: true },
  });
  const current = new Map(stored.map((v) => [v.fieldId, v.value]));
  const changed = closing.filter(([id, value]) => !sameValue(byId.get(id)!.type, String(value), current.get(id) ?? ''));
  if (changed.length > 0) {
    const labels = changed.map(([id]) => byId.get(id)!.label).join(', ');
    throw new ApiError(
      409,
      `Este Card tem fechamento registrado. Para alterar ${labels}, use o ajuste de valor, que registra justificativa e histórico.`,
      { code: 'USE_VALUE_ADJUSTMENT_ROUTE' },
    );
  }
}

export const GET = withAuth<Params>(async (_req, { params, actor }) => {
  const { unitCode } = await loadCard(params.id);
  assert(canViewUnit(await withUnitOrg(actor, [unitCode]), unitCode));
  const card = await prisma.card.findUnique({ where: { id: params.id }, include: cardFullInclude });
  return NextResponse.json(card);
});

export const PATCH = withAuth<Params>(async (request, { params, actor }) => {
  const validated = updateCardSchema.parse(await request.json());
  const { unitCode, pipeId } = await loadCard(params.id);
  assert(canEditUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não participa da unidade deste funil.');
  if (validated.assigneeId) await assertActiveUser(validated.assigneeId);
  await assertFieldValuesAllowed(params.id, pipeId, validated.fieldValues);

  await prisma.card.update({
    where: { id: params.id },
    data: {
      ...(validated.title ? { title: validated.title } : {}),
      ...(validated.description !== undefined ? { description: validated.description } : {}),
      ...(validated.assigneeId !== undefined ? { assigneeId: validated.assigneeId } : {}),
    },
  });

  const updatedLabels = await upsertCardFieldValues(params.id, pipeId, validated.fieldValues);
  if (updatedLabels.length > 0) {
    await prisma.cardActivity.create({
      data: {
        cardId: params.id,
        userId: actor.id,
        type: 'FIELD_UPDATED',
        description: `Campos atualizados: ${updatedLabels.join(', ')}.`,
      },
    });
  }

  const card = await prisma.card.findUnique({ where: { id: params.id }, include: cardFullInclude });
  return NextResponse.json(card);
});

export const DELETE = withAuth<Params>(async (_req, { params, actor }) => {
  const { card, unitCode } = await loadCard(params.id);
  assert(canEditUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não participa da unidade deste funil.');
  const closing = await prisma.commercialEvent.findFirst({ where: { cardId: card.id, type: 'CLOSED_WON' }, select: { id: true } });
  if (closing) return NextResponse.json({ error: 'Este Card tem fechamento registrado e não pode ser excluído. Reabra ou cancele o Card com justificativa para preservar o histórico.', code: 'CARD_HAS_CLOSING' }, { status: 409 });
  await prisma.card.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true, message: 'Card excluído com sucesso.' });
});
