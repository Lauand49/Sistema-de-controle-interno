import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound, badRequest } from '@/lib/api';
import { canEditUnit, canViewUnit } from '@/lib/permissions';
import { meetingInputSchema } from '@/lib/commercial/validations';
import { meetingWindow, localMeetingDateTimeToInstant } from '@/lib/commercial/meetings';
import { loadCommercialCard } from '@/lib/commercial/repository';

export const GET = withAuth<{ id: string }>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canViewUnit(await withUnitOrg(actor, [code]), code), 'Você não tem acesso a este Card.');
  const meetings = await prisma.cardMeeting.findMany({ where: { cardId: card.id, hiddenAt: null }, include: { document: { select: { fileName: true, mimeType: true, sizeBytes: true, createdAt: true } } }, orderBy: { createdAt: 'asc' } });
  return NextResponse.json({ closed: card.commercialEvents.some((event) => event.type === 'CLOSED_WON'), meetings: meetings.map((meeting) => ({ id: meeting.id, type: meeting.type, scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null, notes: meeting.notes, createdByName: meeting.createdByName, document: meeting.document ? { fileName: meeting.document.fileName, mimeType: meeting.document.mimeType, sizeBytes: meeting.document.sizeBytes, uploadedAt: meeting.document.createdAt.toISOString() } : null })) }, { headers: { 'Cache-Control': 'private, no-store' } });
});

export const POST = withAuth<{ id: string }>(async (request, { params, actor }) => {
  const input = meetingInputSchema.parse(await request.json());
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canEditUnit(await withUnitOrg(actor, [code]), code), 'Você não pode alterar este Card.');
  const window = meetingWindow(card.phase.stageType, card.createdDirectlyInRp, input.type, { scheduled: !!input.scheduled, held: !!input.held });
  if (!window.ok) throw badRequest(window.error);
  const scheduledAt = input.scheduled ? localMeetingDateTimeToInstant(input.scheduled.date, input.scheduled.time) : null;
  const heldAt = input.held ? localMeetingDateTimeToInstant(input.held.date, input.held.time) : null;
  if (input.scheduled && !scheduledAt || input.held && !heldAt) throw badRequest('Data ou horário inválido.');
  const meeting = await prisma.$transaction(async (tx) => {
    const created = await tx.cardMeeting.create({ data: { cardId: card.id, type: input.type, scheduledAt, heldAt, notes: input.notes ?? null, createdById: actor.id, createdByName: actor.name } });
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Reunião ${input.type} registrada.`, metadata: JSON.stringify({ meetingId: created.id, type: input.type, scheduledAt: created.scheduledAt?.toISOString() ?? null, heldAt: created.heldAt?.toISOString() ?? null }) } });
    return created;
  });
  return NextResponse.json({ meeting: { id: meeting.id, type: meeting.type, scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null, notes: meeting.notes, createdByName: meeting.createdByName } }, { status: 201 });
});
