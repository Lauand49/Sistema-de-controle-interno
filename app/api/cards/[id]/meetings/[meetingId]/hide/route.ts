import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound, badRequest } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
import { decideHideMeeting } from '@/lib/commercial/meetings';
import { hideMeetingSchema } from '@/lib/commercial/validations';
import { loadCommercialCard } from '@/lib/commercial/repository';

export const POST = withAuth<{ id: string; meetingId: string }>(async (request, { params, actor }) => {
  const input = hideMeetingSchema.parse(await request.json());
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canEditUnit(await withUnitOrg(actor, [code]), code), 'Você não pode ocultar esta reunião.');
  const meeting = await prisma.cardMeeting.findFirst({ where: { id: params.meetingId, cardId: card.id } });
  if (!meeting) throw notFound('Reunião não encontrada.');
  const decision = decideHideMeeting({ id: meeting.id, type: meeting.type as 'RD' | 'RP', scheduledAt: meeting.scheduledAt, heldAt: meeting.heldAt, hasDocument: !!(await prisma.cardDocumentAttachment.findUnique({ where: { meetingId: meeting.id }, select: { id: true } })), hiddenAt: meeting.hiddenAt }, card.commercialEvents.some((event) => event.type === 'CLOSED_WON'), input.justification);
  if (!decision.ok) throw badRequest(decision.error);
  if (decision.alreadyHidden) return NextResponse.json({ success: true });
  await prisma.$transaction(async (tx) => {
    await tx.cardMeeting.update({ where: { id: meeting.id }, data: { hiddenAt: new Date(), hiddenById: actor.id, hiddenByName: actor.name, hiddenReason: decision.hiddenReason } });
    await tx.commercialEvent.create({ data: { cardId: card.id, type: 'MEETING_HIDDEN', actorId: actor.id, actorNameSnapshot: actor.name, fromPhaseId: card.phaseId, toPhaseId: card.phaseId, justification: decision.hiddenReason, metadata: { ...decision.snapshot } } });
  });
  return NextResponse.json({ success: true });
});
