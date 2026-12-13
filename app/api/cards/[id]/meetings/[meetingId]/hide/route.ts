import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound, ApiError } from '@/lib/api';
import { canManageCardMeetings } from '@/lib/permissions';
import { decideHideMeeting } from '@/lib/commercial/meetings';
import { hideMeetingSchema } from '@/lib/commercial/validations';
import { loadCommercialCard } from '@/lib/commercial/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAuth<{ id: string; meetingId: string }>(async (request, { params, actor }) => {
  const input = hideMeetingSchema.parse(await request.json());
  const card = await loadCommercialCard(prisma, params.id);
  const code = card.phase.pipe.unit.code;
  assert(canManageCardMeetings(await withUnitOrg(actor, [code]), code), 'Você não pode ocultar esta reunião.');
  const meeting = await prisma.cardMeeting.findFirst({ where: { id: params.meetingId, cardId: card.id } });
  if (!meeting) throw notFound('Reunião não encontrada.');
  const decision = decideHideMeeting({ id: meeting.id, type: meeting.type as 'RD' | 'RP', scheduledAt: meeting.scheduledAt, heldAt: meeting.heldAt, hasDocument: !!(await prisma.cardDocumentAttachment.findUnique({ where: { meetingId: meeting.id }, select: { id: true } })), hiddenAt: meeting.hiddenAt }, card.commercialEvents.some((event) => event.type === 'CLOSED_WON'), input.justification);
  if (!decision.ok) throw new ApiError(decision.status, decision.error, decision.code ? { code: decision.code } : undefined);
  if (decision.alreadyHidden) return NextResponse.json({ success: true });
  await prisma.$transaction(async (tx) => {
    // Req. 4.17: a marca só entra se a reunião ainda não está oculta; dois pedidos simultâneos geram um único evento.
    const marked = await tx.cardMeeting.updateMany({ where: { id: meeting.id, cardId: card.id, hiddenAt: null }, data: { hiddenAt: new Date(), hiddenById: actor.id, hiddenByName: actor.name, hiddenReason: decision.hiddenReason } });
    if (marked.count !== 1) return;
    await tx.commercialEvent.create({ data: { cardId: card.id, type: 'MEETING_HIDDEN', actorId: actor.id, actorNameSnapshot: actor.name, fromPhaseId: card.phaseId, toPhaseId: card.phaseId, justification: decision.hiddenReason, metadata: { ...decision.snapshot } } });
    // Req. 4.15: o registro em atividade nasce na mesma transação e só de quem fez a marca (idempotente e atômico). Sem conteúdo do documento.
    await tx.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Reunião ${meeting.type} ocultada após o Fechamento.`, metadata: JSON.stringify({ meetingId: meeting.id, type: meeting.type, hidden: true, hadDocument: decision.snapshot.hadDocument }) } });
  });
  return NextResponse.json({ success: true });
});
