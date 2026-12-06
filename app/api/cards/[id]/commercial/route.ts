import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound } from '@/lib/api';
import { canViewUnit } from '@/lib/permissions';
import { loadCommercialCard } from '@/lib/commercial/repository';

export const GET = withAuth<{ id: string }>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const unitCode = card.phase.pipe.unit.code;
  assert(canViewUnit(await withUnitOrg(actor, [unitCode]), unitCode), 'Você não tem acesso a este Card.');
  const phaseIds = [...new Set(card.commercialEvents.flatMap((event) => [event.fromPhaseId, event.toPhaseId]).filter((id): id is string => !!id))];
  const phases = await prisma.phase.findMany({ where: { id: { in: phaseIds } }, select: { id: true, name: true } });
  const phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]));
  const rp = card.commercialEvents.find((event) => event.type === 'RP_CONCLUDED');
  return NextResponse.json({
    events: card.commercialEvents.map((event) => ({ id: event.id, type: event.type, occurredAt: event.occurredAt.toISOString(), actorName: event.actorNameSnapshot, fromPhase: event.fromPhaseId ? phaseNames.get(event.fromPhaseId) ?? null : null, toPhase: event.toPhaseId ? phaseNames.get(event.toPhaseId) ?? null : null, valueBefore: event.valueBefore?.toFixed(2) ?? null, valueAfter: event.valueAfter?.toFixed(2) ?? null, justification: event.justification })),
    valueHistory: { original: rp?.valueAfter ? { value: rp.valueAfter.toFixed(2), confirmedAt: rp.occurredAt.toISOString(), confirmedBy: rp.actorNameSnapshot, fromAttachmentVersion: null } : null, current: card.finalNegotiatedValue?.toFixed(2) ?? null, entries: card.commercialEvents.filter((event) => ['RP_CONCLUDED', 'VALUE_ADJUSTED', 'CLOSED_WON'].includes(event.type)).map((event) => ({ id: event.id, type: event.type, occurredAt: event.occurredAt.toISOString(), actorName: event.actorNameSnapshot, fromPhase: event.fromPhaseId ? phaseNames.get(event.fromPhaseId) ?? null : null, toPhase: event.toPhaseId ? phaseNames.get(event.toPhaseId) ?? null : null, valueBefore: event.valueBefore?.toFixed(2) ?? null, valueAfter: event.valueAfter?.toFixed(2) ?? null, justification: event.justification })) },
    plan: card.projectPlan ? { confirmed: card.projectPlan.confirmed, confirmedAt: card.projectPlan.confirmedAt?.toISOString() ?? null, generalDueDate: card.projectPlan.generalDueDate?.toISOString().slice(0, 10) ?? null, units: card.projectPlan.units.map((unit) => ({ unitCode: unit.unit.code, unitName: unit.unit.name, order: unit.order, plannedSize: unit.plannedSize, dueDate: unit.dueDate?.toISOString().slice(0, 10) ?? null, source: unit.source })) } : null,
    cancelled: !!card.cancelledAt,
    legacyWon: card.phase.stageType === 'GANHO' && !card.commercialEvents.some((event) => event.type === 'CLOSED_WON'),
    proposalVersions: card.documentAttachments.sort((a, b) => a.version - b.version).map((attachment) => ({ version: attachment.version, fileName: attachment.fileName, uploadedAt: attachment.createdAt.toISOString() })),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
});
