import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { completeStageSchema, parseInput, stageParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../../_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; stageId: string };

/** Conclui a etapa com nota obrigatória e link opcional. Quem pode: gerência da unidade da etapa. */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id, stageId } = parseInput(stageParamsSchema, params);
  const { note, link } = parseInput(completeStageSchema, await readJson(req));
  await stageService().completeStage(actor, id, stageId, { note, link });
  return NextResponse.json({ ok: true });
});
