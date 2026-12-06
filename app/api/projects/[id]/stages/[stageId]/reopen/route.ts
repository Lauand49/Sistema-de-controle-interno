import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { parseInput, reopenStageSchema, stageParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../../_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; stageId: string };

/** Reabre a última etapa concluída, com justificativa. Quem pode: Diretoria de Projetos (no serviço). */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id, stageId } = parseInput(stageParamsSchema, params);
  const { justification } = parseInput(reopenStageSchema, await readJson(req));
  await stageService().reopenLastCompletedStage(actor, id, stageId, justification);
  return NextResponse.json({ ok: true });
});
