import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { endPendencySchema, parseInput, pendencyParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../../../../_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; stageId: string; pid: string };

/** Encerra a pendência do cliente. Quem pode: gerência da unidade da etapa ou Diretoria de Projetos. */
export const PATCH = withAuth<Params>(async (req, { params, actor }) => {
  const { id, pid, stageId } = parseInput(pendencyParamsSchema, params);
  parseInput(endPendencySchema, await readJson(req));
  await stageService().endClientPendency(actor, id, pid, stageId);
  return NextResponse.json({ ok: true });
});
