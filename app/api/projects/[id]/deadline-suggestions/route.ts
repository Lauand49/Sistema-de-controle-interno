import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { generalDeadlineSuggestionSchema, parseInput, projectParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../stages/_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/** Sugere um novo prazo geral. Quem pode: gerência (oficial, cobertura ou delegação) de unidade participante. */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id } = parseInput(projectParamsSchema, params);
  const { proposedDueDate, reason } = parseInput(generalDeadlineSuggestionSchema, await readJson(req));
  const created = await stageService().recordDeadlineSuggestion(actor, id, { stageId: null, proposedDueDate, reason });
  return NextResponse.json({ ok: true, id: (created as { id?: string }).id });
});
