import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { changePlanSchema, parseInput, projectParamsSchema } from '@/lib/execucao/validations';
import { readJson, stageService } from '../stages/_service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/**
 * Altera as etapas futuras do plano (unidades, ordem, tamanho, prazo vigente e entrega). Quem pode: somente a
 * Diretoria de Projetos. Etapas iniciadas ou concluídas não mudam; remover etapa com histórico é recusado (409).
 */
export const PATCH = withAuth<Params>(async (req, { params, actor }) => {
  const { id } = parseInput(projectParamsSchema, params);
  const { stages } = parseInput(changePlanSchema, await readJson(req));
  await stageService().changeFuturePlan(actor, id, stages);
  return NextResponse.json({ ok: true });
});
