import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { openPendencySchema, parseInput, stageParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../../_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; stageId: string };

/** Abre uma pendência do cliente na etapa. Quem pode: gerência da unidade da etapa ou Diretoria de Projetos. */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id, stageId } = parseInput(stageParamsSchema, params);
  const { reason } = parseInput(openPendencySchema, await readJson(req));
  const created = await stageService().openClientPendency(actor, id, stageId, reason);
  return NextResponse.json({ ok: true, id: (created as { id?: string }).id });
});
