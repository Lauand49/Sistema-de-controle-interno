import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, badRequest, notFound } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
import { isProposalPhaseName } from '@/lib/card-attachment';
import { phaseKind } from '@/lib/funnel-gate';
import { getProposalAiDeps } from '@/lib/leads/deps';
import {
  PROPOSAL_SUGGESTION_FIELDS,
  PROPOSAL_SUGGESTION_KEYS,
  extractProposalFromPdf,
} from '@/lib/proposal-extraction';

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
      phase: { select: { name: true, pipeId: true, pipe: { select: { unit: { select: { code: true } } } } } },
    },
  });
  if (!card) throw notFound('Card não encontrado.');
  assert(canEditUnit(await withUnitOrg(actor, [card.phase.pipe.unit.code]), card.phase.pipe.unit.code), 'Você não participa da unidade deste funil.');
  if (!isProposalPhaseName(card.phase.name)) {
    throw badRequest('A leitura do PDF só está disponível enquanto o card está na fase Proposta.');
  }

  const file = await prisma.cardAttachment.findUnique({ where: { cardId: card.id }, select: { data: true } });
  if (!file) throw notFound('Anexe o PDF da proposta antes de pedir a leitura automática.');

  // Campos da fase Proposta do funil (por nome, com equivalentes) que recebem as sugestões.
  const phases = await prisma.phase.findMany({
    where: { pipeId: card.phase.pipeId },
    select: { name: true, fields: { select: { id: true, name: true } } },
  });
  const proposalFields = phases.filter((p) => phaseKind(p.name) === 'proposta').flatMap((p) => p.fields);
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
  return NextResponse.json(
    { status: 'ok', suggestions, validityHint: outcome.extraction.validityHint },
    { headers },
  );
});
