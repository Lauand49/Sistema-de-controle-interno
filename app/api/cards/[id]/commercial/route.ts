import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, notFound } from '@/lib/api';
import { canViewCardCommercialDetail } from '@/lib/permissions';
import { canClassifyStages } from '@/lib/stage-type';
import { isGainCurrent, isLegacyWon } from '@/lib/commercial/gain';
import { loadCommercialCard } from '@/lib/commercial/repository';
import { buildValueHistory } from '@/lib/commercial/engine';
import { parseEventMetadata, type CommercialEventType, type ValueHistoryDTO } from '@/lib/commercial/types';
import { parseHiddenMeetingSnapshot } from '@/lib/commercial/meetings';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAuth<{ id: string }>(async (_request, { params, actor }) => {
  const card = await loadCommercialCard(prisma, params.id);
  const unitCode = card.phase.pipe.unit.code;
  /** R14.8/D-46: a diretoria de projetos sem vínculo com a unidade também lê histórico e valores. */
  assert(canViewCardCommercialDetail(await withUnitOrg(actor, [unitCode], { projectAuthority: true }), unitCode), 'Você não tem acesso a este Card.');
  const eventTypes = card.commercialEvents.map((event) => event.type);
  const phaseIds = [...new Set(card.commercialEvents.flatMap((event) => [event.fromPhaseId, event.toPhaseId]).filter((id): id is string => !!id))];
  const phases = await prisma.phase.findMany({ where: { id: { in: phaseIds } }, select: { id: true, name: true } });
  const phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]));
  /** R8.10: referência só para o aviso de divergência; null sem precificação vinculada ao Card. */
  const pricing = await prisma.pricingProposal.findUnique({ where: { cardId: card.id }, select: { finalPrice: true } });
  const toDto = (event: (typeof card.commercialEvents)[number]) => ({ id: event.id, type: event.type, occurredAt: event.occurredAt.toISOString(), actorName: event.actorNameSnapshot, fromPhase: event.fromPhaseId ? phaseNames.get(event.fromPhaseId) ?? null : null, toPhase: event.toPhaseId ? phaseNames.get(event.toPhaseId) ?? null : null, valueBefore: event.valueBefore?.toFixed(2) ?? null, valueAfter: event.valueAfter?.toFixed(2) ?? null, justification: event.justification });
  // R10.5 a R10.7, R10.11: o histórico vem da função pura (ordem cronológica com desempate, um registro por mudança).
  const history = buildValueHistory(
    card.commercialEvents.map((event) => ({ ...toDto(event), type: event.type as CommercialEventType, occurredAt: event.occurredAt, sourceMetadata: event.metadata })),
    card.finalNegotiatedValue?.toFixed(2) ?? null,
  );
  const rpEntry = history.original ? history.entries.find((entry) => entry.type === 'RP_CONCLUDED' && entry.valueAfter) : undefined;
  const attachmentVersion = parseEventMetadata(rpEntry?.sourceMetadata)?.attachmentVersion;
  const valueHistory: ValueHistoryDTO = {
    original: history.original ? { value: history.original.value, confirmedAt: history.original.confirmedAt.toISOString(), confirmedBy: history.original.confirmedBy, fromAttachmentVersion: typeof attachmentVersion === 'number' && Number.isInteger(attachmentVersion) && attachmentVersion >= 1 ? attachmentVersion : null } : null,
    current: history.current,
    entries: history.entries.map(({ sourceMetadata: _omit, occurredAt, ...entry }) => ({ ...entry, occurredAt: occurredAt.toISOString() })),
  };
  return NextResponse.json({
    pricingFinalPrice: pricing?.finalPrice.toFixed(2) ?? null,
    events: card.commercialEvents.map((event) => ({ id: event.id, type: event.type, occurredAt: event.occurredAt.toISOString(), actorName: event.actorNameSnapshot, fromPhase: event.fromPhaseId ? phaseNames.get(event.fromPhaseId) ?? null : null, toPhase: event.toPhaseId ? phaseNames.get(event.toPhaseId) ?? null : null, valueBefore: event.valueBefore?.toFixed(2) ?? null, valueAfter: event.valueAfter?.toFixed(2) ?? null, justification: event.justification, ...(event.type === 'MEETING_HIDDEN' ? { meeting: parseHiddenMeetingSnapshot(event.metadata) } : {}) })),
    valueHistory,
    plan: card.projectPlan ? { confirmed: card.projectPlan.confirmed, confirmedAt: card.projectPlan.confirmedAt?.toISOString() ?? null, generalDueDate: card.projectPlan.generalDueDate?.toISOString().slice(0, 10) ?? null, units: card.projectPlan.units.map((unit) => ({ unitCode: unit.unit.code, unitName: unit.unit.name, order: unit.order, plannedSize: unit.plannedSize, dueDate: unit.dueDate?.toISOString().slice(0, 10) ?? null, source: unit.source })) } : null,
    /** Orienta a reabertura na interface (D-65): destino sem classificação não é oferecido no fluxo comercial. */
    unitCode,
    canClassify: canClassifyStages(unitCode),
    cancelled: !!card.cancelledAt,
    legacyWon: isLegacyWon({ stageType: card.phase.stageType, eventTypes }),
    /** Ganho vigente segundo o servidor (mesma regra do POST de anexo); só nele a interface oferece nova versão do PDF. */
    wonActive: isGainCurrent({ stageType: card.phase.stageType, cancelledAt: card.cancelledAt, eventTypes }),
    proposalVersions: card.documentAttachments.sort((a, b) => a.version - b.version).map((attachment) => ({ version: attachment.version, fileName: attachment.fileName, uploadedAt: attachment.createdAt.toISOString() })),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
});
