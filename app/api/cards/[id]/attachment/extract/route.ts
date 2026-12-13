import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, badRequest, notFound } from '@/lib/api';
import { canAttachCardDocument } from '@/lib/permissions';
import { STAGE_NOT_CLASSIFIED_RP, canClassifyStages, stageNotClassifiedRpMessage } from '@/lib/stage-type';
import { canExtractProposal } from '@/lib/card-attachment';
import { buildExtractionMetadata } from '@/lib/commercial/plan-suggestion-proof';
import { getProposalAiDeps } from '@/lib/leads/deps';
import {
  PROPOSAL_SUGGESTION_FIELDS,
  PROPOSAL_SUGGESTION_KEYS,
  extractProposalFromPdf,
  matchPlanUnits,
} from '@/lib/proposal-extraction';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

/**
 * POST: lê o PDF já anexado ao card e SUGERE valores para os campos da fase Proposta.
 * Não grava nada em campos do card: a pessoa revisa e confirma pela interface (salvar card / mover).
 * Exige quem edita a unidade do card e o card na fase Proposta. Falhas da IA respondem 200 com
 * `status: 'unavailable'` e uma mensagem em português; o PDF continua anexado e o preenchimento manual segue valendo.
 */
export const POST = withAuth<{ id: string }>(async (_request, { params, actor }) => {
  const card = await prisma.card.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      phase: { select: { name: true, stageType: true, pipeId: true, pipe: { select: { unit: { select: { code: true } } } } } },
    },
  });
  if (!card) throw notFound('Card não encontrado.');
  assert(canAttachCardDocument(await withUnitOrg(actor, [card.phase.pipe.unit.code]), card.phase.pipe.unit.code), 'Você não participa da unidade deste funil.');
  // D-70: só vale Etapa classificada como RP (decisão pura em `canExtractProposal`, sem ler o nome da Etapa).
  // A recusa vem antes de reservar cota da IA e de gravar a atividade da solicitação.
  const eligibility = canExtractProposal(card.phase.stageType);
  if (!eligibility.ok) {
    if (eligibility.code === STAGE_NOT_CLASSIFIED_RP) {
      const canClassify = canClassifyStages(card.phase.pipe.unit.code);
      return NextResponse.json({ error: stageNotClassifiedRpMessage(canClassify), code: STAGE_NOT_CLASSIFIED_RP, canClassify }, { status: 422 });
    }
    throw badRequest('A leitura do PDF só está disponível enquanto o card está na fase Proposta.');
  }

  const file = await prisma.cardDocumentAttachment.findFirst({ where: { cardId: card.id, purpose: 'PROPOSTA' }, orderBy: { version: 'desc' }, select: { data: true, version: true } });
  if (!file) throw notFound('Anexe o PDF da proposta antes de pedir a leitura automática.');
  // Req. 8.11: registra que a leitura foi pedida (autor e data pela sessão e pelo banco), sem o conteúdo do PDF.
  const requested = await prisma.cardActivity.create({ data: { cardId: card.id, userId: actor.id, type: 'COMMENT', description: `Leitura automática do PDF da proposta (versão ${file.version}) solicitada.`, metadata: buildExtractionMetadata(file.version) } });

  // Campos da fase Proposta do funil (por nome, com equivalentes) que recebem as sugestões.
  const typedPhases = await prisma.phase.findMany({ where: { pipeId: card.phase.pipeId, stageType: 'RP' }, select: { fields: { select: { id: true, name: true } } } });
  const proposalFields = typedPhases.flatMap((p) => p.fields);
  const fieldIdFor = (key: (typeof PROPOSAL_SUGGESTION_KEYS)[number]) =>
    proposalFields.find((f) => (PROPOSAL_SUGGESTION_FIELDS[key] as readonly string[]).includes(f.name))?.id ?? null;

  const outcome = await extractProposalFromPdf(new Uint8Array(file.data), getProposalAiDeps());
  const headers = { 'Cache-Control': 'private, no-store' };
  if (outcome.status === 'unavailable') {
    return NextResponse.json({ status: 'unavailable', reason: outcome.reason, message: outcome.message }, { headers });
  }

  const suggestions = PROPOSAL_SUGGESTION_KEYS.flatMap((key) => {
    const fieldId = fieldIdFor(key);
    if (!fieldId) return []; // o funil não tem esse campo: nada a sugerir
    const s = outcome.extraction.suggestions[key];
    return [{ key, fieldId, value: s.value, status: s.status }];
  });
  // O catálogo interno permanece no servidor: a IA retorna somente nomes e trechos do PDF,
  // e a correspondência local (função pura) descarta candidatos sem unidade única correspondente.
  const units = await prisma.unit.findMany({ select: { code: true, name: true } });
  const planSuggestions = matchPlanUnits(outcome.extraction.planUnits, units);
  // D-72: a lista de unidades sugeridas fica na atividade desta solicitação (só unidade e ordem, sem o conteúdo do PDF). O
  // `suggestionRef` devolvido é o que o plano usa para comprovar a origem `IA_SUGERIDO`; se a gravação falhar, não há
  // referência e o plano grava as unidades como `MANUAL` (falha segura).
  let suggestionRef: string | null = null;
  try {
    if (requested?.id) {
      await prisma.cardActivity.update({ where: { id: requested.id }, data: { metadata: buildExtractionMetadata(file.version, planSuggestions) } });
      suggestionRef = requested.id;
    }
  } catch (error) {
    console.error('Não foi possível registrar as unidades sugeridas da extração:', error instanceof Error ? error.message : 'erro desconhecido');
  }
  return NextResponse.json(
    { status: 'ok', suggestions, validityHint: outcome.extraction.validityHint, planSuggestions, suggestionRef },
    { headers },
  );
});
