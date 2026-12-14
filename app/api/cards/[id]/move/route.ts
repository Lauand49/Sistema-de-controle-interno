import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { moveCardSchema, justification as justificationSchema } from '@/lib/commercial/validations';
import { computeTransition, transitionMessage } from '@/lib/funnel-gate';
import { withAuth, withUnitOrg, assert, notFound, badRequest } from '@/lib/api';
import { canCloseCard, canEditUnit, canReopenOrCancelCard } from '@/lib/permissions';
import { UNCLASSIFIED_TARGET_STAGE, canClassifyStages, isCommercialFlowUnit, isUnclassifiedTargetBlocked, unclassifiedTargetMessage } from '@/lib/stage-type';
import { currentProposalVersion } from '@/lib/commercial/engine';
import { moveCommercialCard, reverseCommercialCard, CommercialRepositoryError } from '@/lib/commercial/repository';
import { cardFullInclude, upsertCardFieldValues } from '@/lib/cards';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

export const PATCH = withAuth<Params>(async (request, { params, actor }) => {
  const input = moveCardSchema.parse(await request.json());
  const card = await prisma.card.findUnique({
    where: { id: params.id },
    include: {
      phase: { include: { fields: { orderBy: { order: 'asc' } }, pipe: { select: { unit: { select: { code: true } } } } } },
      values: { include: { field: true } },
      meetings: { where: { hiddenAt: null }, include: { document: { select: { id: true } } } },
      documentAttachments: { where: { purpose: 'PROPOSTA' }, select: { id: true, version: true }, orderBy: { version: 'desc' }, take: 1 },
      projectPlan: { select: { confirmed: true } },
      pricingProposal: { select: { finalPrice: true } },
      commercialEvents: { where: { type: 'CLOSED_WON' }, select: { id: true }, take: 1 },
      projects: { where: { status: { not: 'CANCELADO' } }, orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
    },
  });
  if (!card) throw notFound('Card não encontrado.');
  // D-59: CardAttachment legado é dado de teste e nunca satisfaz o gate. A versão atual nova de PROPOSTA
  // satisfaz também o gate por nome das etapas NAO_CLASSIFICADA (inclusive dryRun).
  const hasProposalPdf = currentProposalVersion(card.documentAttachments ?? []) !== null;
  const unitCode = card.phase.pipe.unit.code;
  const actorOrg = await withUnitOrg(actor, [unitCode]);
  assert(canEditUnit(actorOrg, unitCode), 'Você não participa da unidade deste funil.');

  const target = await prisma.phase.findUnique({ where: { id: input.targetPhaseId }, select: { id: true, name: true, order: true, isFinal: true, stageType: true, pipeId: true } });
  if (!target) throw notFound('Etapa destino não encontrada.');
  if (target.pipeId !== card.phase.pipeId) throw badRequest('A etapa destino pertence a outro funil.');
  // Fechar (etapa de ganho) usa a função comercial própria; a regra é a mesma de canEditUnit (D-20).
  if (target.stageType === 'GANHO') assert(canCloseCard(actorOrg, unitCode), 'Você não pode fechar este Card.');
  // Card em etapa classificada não vai para etapa sem classificação (vale também na simulação, que alimenta a interface).
  // Só no fluxo comercial (D-66). `canClassify` espelha a rota de classificação e o StageTypeClassifier: quem edita a
  // unidade (já verificado acima) classifica, e só o funil da unidade de vendas oferece a tela.
  const canClassify = canClassifyStages(unitCode);
  if (isUnclassifiedTargetBlocked(card.phase, target, unitCode)) {
    return NextResponse.json({
      error: unclassifiedTargetMessage(target.name, { canClassify }),
      code: UNCLASSIFIED_TARGET_STAGE,
      targetPhaseId: target.id,
      targetPhaseName: target.name,
      canClassify,
    }, { status: 422 });
  }
  const phases = await prisma.phase.findMany({
    where: { pipeId: card.phase.pipeId },
    select: { id: true, name: true, order: true, isFinal: true, stageType: true, fields: { select: { id: true, name: true, label: true, type: true, options: true, required: true }, orderBy: { order: 'asc' } } },
  });
  const values = new Map<string, string | null | undefined>();
  for (const item of card.values) values.set(item.fieldId, item.value);
  for (const [fieldId, value] of Object.entries(input.fieldValues ?? {})) if (value !== undefined && value !== null) values.set(fieldId, String(value));
  const currentEvents = await prisma.commercialEvent.findMany({ where: { cardId: card.id }, orderBy: { occurredAt: 'asc' }, select: { type: true, occurredAt: true, valueAfter: true } });
  const requirements = computeTransition({
    phases,
    source: phases.find((phase) => phase.id === card.phaseId)!,
    target: phases.find((phase) => phase.id === target.id)!,
    values,
    hasAttachment: hasProposalPdf,
    originalProposalValue: input.originalProposalValue,
    unitCode,
    facts: {
      fieldValues: Object.fromEntries(values),
      // D-59: só `CardDocumentAttachment` (PROPOSTA) conta; o `CardAttachment` legado nunca satisfaz o fluxo comercial.
      hasProposalPdf,
      confirmedPlan: card.projectPlan?.confirmed ?? false,
      originalProposalValue: card.originalProposalValue?.toFixed(2) ?? null,
      // O valor final enviado no corpo conta como informado (Req. 10.2), como no repositório; sem ele vale o já gravado.
      finalNegotiatedValue: input.finalNegotiatedValue ?? card.finalNegotiatedValue?.toFixed(2) ?? null,
      createdDirectlyInRp: card.createdDirectlyInRp,
      meetings: card.meetings.map((meeting) => ({ type: meeting.type as 'RD' | 'RP', scheduledAt: meeting.scheduledAt?.toISOString() ?? null, heldAt: meeting.heldAt?.toISOString() ?? null, hasDocument: !!meeting.document })),
      gainCurrent: currentEvents.some((event) => event.type === 'CLOSED_WON'),
      legacyWon: card.phase.stageType === 'GANHO' && !card.commercialEvents.length,
    },
  });
  const payload = {
    message: requirements.ready ? 'Requisitos atendidos.' : transitionMessage(requirements, target.name),
    ready: requirements.ready,
    isConclusion: requirements.isConclusion,
    missingFields: requirements.missingFields,
    transitionRequiredFields: requirements.requiredFields,
    requiredFields: requirements.requiredFields,
    optionalFields: requirements.optionalFields,
    attachment: requirements.attachment,
    sourcePhaseName: card.phase.name,
    targetPhaseId: target.id,
    targetPhaseName: target.name,
    currentPhaseId: card.phaseId,
    /** R8.10: referência só para o aviso de divergência na interface; null sem precificação vinculada. */
    pricingFinalPrice: card.pricingProposal?.finalPrice.toFixed(2) ?? null,
    /** D-70: só orienta a interface (classificar a Etapa de origem para liberar a leitura do PDF por IA); a permissão real é da rota de classificação. */
    canClassify,
    diagnosticProgress: requirements.diagnostic.applies ? {
      phaseId: requirements.diagnostic.phase?.id,
      phaseName: requirements.diagnostic.phase?.name,
      satisfied: requirements.diagnostic.satisfied,
      reason: requirements.diagnostic.reason,
      fields: requirements.diagnostic.progressFields,
    } : null,
  };
  if (input.dryRun) return NextResponse.json({ dryRun: true, ...payload });
  if (!requirements.ready) return NextResponse.json({ error: 'PHASE_GATE_VALIDATION_FAILED', code: 'PHASE_GATE_VALIDATION_FAILED', ...payload }, { status: 422 });

  // Req. 12.14: Card em Ganho movido para uma Etapa anterior por qualquer rota é uma Reabertura (justificativa, permissão e
  // regra do Projeto da própria Reabertura). Card_Legado_em_Ganho é recusado ali com 409 LEGACY_WON_CARD.
  if (card.phase.stageType === 'GANHO' && target.id !== card.phaseId && target.order < card.phase.order) {
    assert(canReopenOrCancelCard(actorOrg, unitCode), 'Você não pode reabrir este Card.');
    const reopenJustification = justificationSchema.parse(input.justification);
    try {
      await reverseCommercialCard({ cardId: card.id, action: 'REOPEN', targetPhaseId: target.id, justification: reopenJustification, actor, canClassify });
    } catch (error) {
      if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code, ...error.details }, { status: error.status });
      throw error;
    }
    return NextResponse.json(await prisma.card.findUnique({ where: { id: card.id }, include: cardFullInclude }));
  }

  // Funis ainda não classificados preservam exatamente o fluxo legado até alguém classificar as etapas.
  // Exceção (funil comercial misto): entrar em GANHO classificado é sempre um Fechamento, mesmo vindo de uma Etapa sem
  // classificação. Sem isso o Card chegaria a GANHO sem `CLOSED_WON` nem Projeto e viraria Card_Legado_em_Ganho (R11.1, R12.16).
  const sourceUnclassified = !card.phase.stageType || card.phase.stageType === 'NAO_CLASSIFICADA';
  const mixedClosing = sourceUnclassified && target.stageType === 'GANHO' && isCommercialFlowUnit(unitCode) && phases.some((phase) => phase.stageType === 'RD' || phase.stageType === 'RP');
  if ((sourceUnclassified && !mixedClosing) || !target.stageType || target.stageType === 'NAO_CLASSIFICADA') {
    await upsertCardFieldValues(card.id, card.phase.pipeId, input.fieldValues);
    await prisma.card.update({ where: { id: card.id }, data: { phaseId: target.id, order: input.newOrder ?? card.order } });
    if (card.phaseId !== target.id) await prisma.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'PHASE_CHANGE', description: `Card movido de "${card.phase.name}" para "${target.name}".` } });
    const legacyUpdated = await prisma.card.findUnique({ where: { id: card.id }, include: cardFullInclude });
    return NextResponse.json(legacyUpdated);
  }

  try {
    await moveCommercialCard({ cardId: card.id, targetPhaseId: target.id, fieldValues: input.fieldValues, originalProposalValue: input.originalProposalValue, finalNegotiatedValue: input.finalNegotiatedValue, lossReason: input.lossReason, justification: input.justification, actor, now: new Date() });
  } catch (error) {
    if (error instanceof CommercialRepositoryError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    throw error;
  }
  const updated = await prisma.card.findUnique({ where: { id: card.id }, include: cardFullInclude });
  return NextResponse.json(updated);
});
