import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { confirmTeamSchema, parseInput, stageParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../../_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; stageId: string };

/** Confirma a equipe ativa da etapa. Quem pode: gerência da unidade da etapa (verificado no serviço). */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id, stageId } = parseInput(stageParamsSchema, params);
  const { userIds } = parseInput(confirmTeamSchema, await readJson(req));
  await stageService().confirmStageTeam(actor, id, stageId, userIds);
  return NextResponse.json({ ok: true });
});
