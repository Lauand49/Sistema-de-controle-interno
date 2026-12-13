import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound, badRequest, ApiError } from '@/lib/api';
import { canManageCardMeetings } from '@/lib/permissions';
import { meetingWindow, localMeetingDateTimeToInstant, meetingCardState, meetingCardLock, canEditMeeting } from '@/lib/commercial/meetings';
import { loadCommercialCard } from '@/lib/commercial/repository';
import { meetingInputSchema } from '@/lib/commercial/validations';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; meetingId: string };
const notePatchSchema = z.object({ notes: z.string().trim().max(10_000) }).strict();

export const PATCH = withAuth<Params>(async (request, { params, actor }) => {
  const raw = await request.json();
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canManageCardMeetings(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  // D-71: Card fechado bloqueia tudo; reaberto, só a negociação atual pode ser alterada (reuniões de fechamentos anteriores ficam preservadas).
  const state = meetingCardState(card);
  const cardLock = meetingCardLock('UPDATE', state);
  if (!cardLock.ok) throw new ApiError(cardLock.status, cardLock.error, cardLock.code ? { code: cardLock.code } : undefined);
  const meeting = await prisma.cardMeeting.findFirst({ where: { id: params.meetingId, cardId: card.id, hiddenAt: null } });
  if (!meeting) throw notFound('Reunião não encontrada.');
  const editable = canEditMeeting('UPDATE', state, meeting.createdAt);
  if (!editable.ok) throw new ApiError(editable.status, editable.error, editable.code ? { code: editable.code } : undefined);
  const noteOnly = notePatchSchema.safeParse(raw);
  if (noteOnly.success) {
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.cardMeeting.update({ where: { id: meeting.id }, data: { notes: noteOnly.data.notes } });
      if (saved.notes !== meeting.notes) await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Anotações da reunião ${meeting.type} atualizadas.`, metadata: JSON.stringify({ meetingId: meeting.id, type: meeting.type, changed: ['notes'] }) } });
      return saved;
    });
    return NextResponse.json({ id: updated.id, notes: updated.notes });
  }
  const input = meetingInputSchema.parse(raw);
  if (input.type !== meeting.type) throw badRequest('O tipo da reunião não pode ser alterado.');
  const nextScheduled = input.scheduled ? localMeetingDateTimeToInstant(input.scheduled.date, input.scheduled.time) : null;
  const nextHeld = input.held ? localMeetingDateTimeToInstant(input.held.date, input.held.time) : null;
  if (input.scheduled && !nextScheduled || input.held && !nextHeld) throw new ApiError(400, 'Data ou horário inválido.', { code: 'INVALID_MEETING_DATETIME' });
  const window = meetingWindow(card.phase.stageType, card.createdDirectlyInRp, meeting.type as 'RD' | 'RP', { scheduled: !!(input.scheduled ? nextScheduled : meeting.scheduledAt), held: !!(input.held ? nextHeld : meeting.heldAt) });
  if (!window.ok) throw new ApiError(422, window.error, { code: window.code });
  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.cardMeeting.update({ where: { id: meeting.id }, data: { ...(input.scheduled !== undefined ? { scheduledAt: nextScheduled } : {}), ...(input.held !== undefined ? { heldAt: nextHeld } : {}), ...(input.notes !== undefined ? { notes: input.notes } : {}) } });
    const changed = [
      ...(input.scheduled !== undefined && nextScheduled?.getTime() !== meeting.scheduledAt?.getTime() ? ['scheduledAt'] : []),
      ...(input.held !== undefined && nextHeld?.getTime() !== meeting.heldAt?.getTime() ? ['heldAt'] : []),
      ...(input.notes !== undefined && input.notes !== meeting.notes ? ['notes'] : []),
    ];
    if (changed.length) await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Reunião ${meeting.type} atualizada.`, metadata: JSON.stringify({ meetingId: meeting.id, type: meeting.type, changed, scheduledAt: saved.scheduledAt?.toISOString() ?? null, heldAt: saved.heldAt?.toISOString() ?? null }) } });
    return saved;
  });
  return NextResponse.json({ id: updated.id, scheduledAt: updated.scheduledAt?.toISOString() ?? null, heldAt: updated.heldAt?.toISOString() ?? null, notes: updated.notes });
});

export const DELETE = withAuth<Params>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canManageCardMeetings(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  const state = meetingCardState(card);
  const cardLock = meetingCardLock('DELETE', state);
  if (!cardLock.ok) throw new ApiError(cardLock.status, cardLock.error, cardLock.code ? { code: cardLock.code } : undefined);
  const meeting = await prisma.cardMeeting.findFirst({ where: { id: params.meetingId, cardId: card.id } });
  if (!meeting) throw notFound('Reunião não encontrada.');
  const editable = canEditMeeting('DELETE', state, meeting.createdAt);
  if (!editable.ok) throw new ApiError(editable.status, editable.error, editable.code ? { code: editable.code } : undefined);
  await prisma.$transaction(async (tx) => {
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Reunião ${meeting.type} excluída antes do Fechamento.`, metadata: JSON.stringify({ meetingId: meeting.id, type: meeting.type, scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null }) } });
    await tx.cardMeeting.delete({ where: { id: meeting.id } });
  });
  return NextResponse.json({ success: true });
});
