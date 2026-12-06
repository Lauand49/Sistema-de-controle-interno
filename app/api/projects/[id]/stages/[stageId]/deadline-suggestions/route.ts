import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { parseInput, stageDeadlineSuggestionSchema, stageParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../../_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; stageId: string };

/** Sugere novo prazo e/ou nova entrega para a etapa. Quem pode: gerência da unidade da etapa. */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id, stageId } = parseInput(stageParamsSchema, params);
  const { proposedDueDate, proposedDeliverable, reason } = parseInput(stageDeadlineSuggestionSchema, await readJson(req));
  const created = await stageService().recordDeadlineSuggestion(actor, id, {
    stageId,
    proposedDueDate,
    proposedDeliverable,
    reason,
  });
  return NextResponse.json({ ok: true, id: (created as { id?: string }).id });
});
