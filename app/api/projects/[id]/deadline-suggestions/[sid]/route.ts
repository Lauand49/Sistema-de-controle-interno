import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { decideSuggestionSchema, parseInput, suggestionParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../../stages/_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; sid: string };

/** Aprova ou recusa uma sugestão de prazo (geral ou de etapa). Quem pode: somente a Diretoria de Projetos. */
export const PATCH = withAuth<Params>(async (req, { params, actor }) => {
  const { id, sid } = parseInput(suggestionParamsSchema, params);
  const { decision, reason } = parseInput(decideSuggestionSchema, await readJson(req));
  await stageService().decideDeadlineSuggestion(actor, id, sid, { approve: decision === 'APPROVE', reason });
  return NextResponse.json({ ok: true });
});
