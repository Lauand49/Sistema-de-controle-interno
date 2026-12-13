import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, ApiError } from '@/lib/api';
import { canManageCardMeetings, canViewUnit } from '@/lib/permissions';
import { meetingInputSchema } from '@/lib/commercial/validations';
import { meetingWindow, localMeetingDateTimeToInstant, meetingCardState, meetingCardLock, meetingRound, isCardClosedForMeetings, hasMeetingClosing } from '@/lib/commercial/meetings';
import { loadCommercialCard } from '@/lib/commercial/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAuth<{ id: string }>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canViewUnit(await withUnitOrg(actor, [code]), code), 'Você não tem acesso a este Card.');
  const meetings = await prisma.cardMeeting.findMany({ where: { cardId: card.id, hiddenAt: null }, include: { document: { select: { fileName: true, mimeType: true, sizeBytes: true, createdAt: true } } }, orderBy: { createdAt: 'asc' } });
  const state = meetingCardState(card);
  // D-71: `closed` = Card fechado agora (ganho vigente ou cancelado); `hasClosing` = já houve Fechamento (documento e ocultação seguem esta regra);
  // `roundEnded` = reunião de uma negociação já encerrada (preservada, só pode ser ocultada).
  return NextResponse.json({ closed: isCardClosedForMeetings(state), hasClosing: hasMeetingClosing(state.events), meetings: meetings.map((meeting) => ({ id: meeting.id, roundEnded: meetingRound(meeting.createdAt, state.events) === 'ENDED', type: meeting.type, scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null, notes: meeting.notes, createdByName: meeting.createdByName, document: meeting.document ? { fileName: meeting.document.fileName, mimeType: meeting.document.mimeType, sizeBytes: meeting.document.sizeBytes, uploadedAt: meeting.document.createdAt.toISOString() } : null })) }, { headers: { 'Cache-Control': 'private, no-store' } });
});

export const POST = withAuth<{ id: string }>(async (request, { params, actor }) => {
  const input = meetingInputSchema.parse(await request.json());
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canManageCardMeetings(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  const window = meetingWindow(card.phase.stageType, card.createdDirectlyInRp, input.type, { scheduled: !!input.scheduled, held: !!input.held });
  if (!window.ok) throw new ApiError(422, window.error, { code: window.code });
  const cardLock = meetingCardLock('CREATE', meetingCardState(card));
  if (!cardLock.ok) throw new ApiError(cardLock.status, cardLock.error, cardLock.code ? { code: cardLock.code } : undefined);
  const scheduledAt = input.scheduled ? localMeetingDateTimeToInstant(input.scheduled.date, input.scheduled.time) : null;
  const heldAt = input.held ? localMeetingDateTimeToInstant(input.held.date, input.held.time) : null;
  if (input.scheduled && !scheduledAt || input.held && !heldAt) throw new ApiError(400, 'Data ou horário inválido.', { code: 'INVALID_MEETING_DATETIME' });
  const meeting = await prisma.$transaction(async (tx) => {
    const created = await tx.cardMeeting.create({ data: { cardId: card.id, type: input.type, scheduledAt, heldAt, notes: input.notes ?? null, createdById: actor.id, createdByName: actor.name } });
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Reunião ${input.type} registrada.`, metadata: JSON.stringify({ meetingId: created.id, type: input.type, scheduledAt: created.scheduledAt?.toISOString() ?? null, heldAt: created.heldAt?.toISOString() ?? null }) } });
    return created;
  });
  return NextResponse.json({ meeting: { id: meeting.id, type: meeting.type, scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null, notes: meeting.notes, createdByName: meeting.createdByName } }, { status: 201 });
});
