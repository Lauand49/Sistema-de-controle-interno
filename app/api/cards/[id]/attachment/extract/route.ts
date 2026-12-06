import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, badRequest, notFound } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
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
      phase: { select: { name: true, stageType: true, pipeId: true, pipe: { select: { unit: { select: { code: true } } } } } },
    },
  });
  if (!card) throw notFound('Card não encontrado.');
  assert(canEditUnit(await withUnitOrg(actor, [card.phase.pipe.unit.code]), card.phase.pipe.unit.code), 'Você não participa da unidade deste funil.');
  if (card.phase.stageType !== 'RP') {
    throw badRequest('A leitura do PDF só está disponível enquanto o card está na fase Proposta.');
  }

  const file = await prisma.cardDocumentAttachment.findFirst({ where: { cardId: card.id, purpose: 'PROPOSTA' }, orderBy: { version: 'desc' }, select: { data: true } });
  if (!file) throw notFound('Anexe o PDF da proposta antes de pedir a leitura automática.');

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
  // e esta correspondência local descarta candidatos sem unidade única correspondente.
  const normalizeUnitText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g, ' ').trim();
  const units = await prisma.unit.findMany({ select: { code: true, name: true } });
  const seenUnitCodes = new Set<string>();
  const planSuggestions = outcome.extraction.planUnits.flatMap((candidate) => {
    const candidateName = normalizeUnitText(candidate.name);
    if (candidateName.length < 3) return [];
    const matches = units.filter((unit) => {
      const name = normalizeUnitText(unit.name);
      const code = normalizeUnitText(unit.code);
      return name === candidateName || code === candidateName || (name.length > candidateName.length && name.includes(candidateName));
    });
    if (matches.length !== 1 || seenUnitCodes.has(matches[0].code)) return [];
    seenUnitCodes.add(matches[0].code);
    return [{ unitCode: matches[0].code, unitName: matches[0].name, order: candidate.order, evidence: candidate.evidence }];
  }).sort((a, b) => a.order - b.order);
  return NextResponse.json(
    { status: 'ok', suggestions, validityHint: outcome.extraction.validityHint, planSuggestions },
    { headers },
  );
});
