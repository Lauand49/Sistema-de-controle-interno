import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { parseInput, stageParamsSchema } from '@/lib/execucao/validations';
import { stageService } from '../../_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; stageId: string };

/** Inicia a etapa. Sem corpo. Quem pode: gerência da unidade da etapa (verificado no serviço). */
export const POST = withAuth<Params>(async (_req, { params, actor }) => {
  const { id, stageId } = parseInput(stageParamsSchema, params);
  await stageService().startStage(actor, id, stageId);
  return NextResponse.json({ ok: true });
});
