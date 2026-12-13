import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { completeProjectSchema, parseInput, projectParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../stages/_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/**
 * Conclui o projeto com nota ou link da entrega final. Quem pode: somente a Diretoria de Projetos (Presidência e
 * Vice só leem). O valor final vem do Card (nunca do corpo) e é congelado na conclusão; 0 é válido, ausente não.
 * 422: `STAGES_PENDING` (há etapa não concluída) e `FINAL_VALUE_REQUIRED`. Repetir em projeto concluído é idempotente.
 */
export const POST = withAuth<Params>(async (req, { params, actor }) => {
  const { id } = parseInput(projectParamsSchema, params);
  const { note, link } = parseInput(completeProjectSchema, await readJson(req));
  await stageService().completeProject(actor, id, { note, link });
  return NextResponse.json({ ok: true });
});
