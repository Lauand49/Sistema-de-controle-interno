import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { cancelProjectSchema, parseInput, projectParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../stages/_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/**
 * Cancela a execução do projeto com justificativa obrigatória. Quem pode: somente a Diretoria de Projetos.
 * 422 `PROJECT_ALREADY_COMPLETED` quando o projeto já foi concluído; repetir em projeto cancelado é idempotente.
 */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id } = parseInput(projectParamsSchema, params);
  const { reason } = parseInput(cancelProjectSchema, await readJson(req));
  await stageService().cancelProject(actor, id, reason);
  return NextResponse.json({ ok: true });
});
