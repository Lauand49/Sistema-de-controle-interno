import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, badRequest, notFound } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
import { classifyStageSchema } from '@/lib/commercial/validations';
import { validatePipeStageTypes } from '@/lib/stage-type';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = withAuth<{ id: string; phaseId: string }>(async (request, { params, actor }) => {
  const { stageType } = classifyStageSchema.parse(await request.json());
  const pipe = await prisma.pipe.findUnique({ where: { id: params.id }, select: { id: true, unit: { select: { code: true } } } });
  if (!pipe) throw notFound('Funil não encontrado.');
  assert(canEditUnit(await withUnitOrg(actor, [pipe.unit.code]), pipe.unit.code), 'Você não pode configurar as etapas deste funil.');
  if (pipe.unit.code !== 'NEGOCIOS' && !['OUTRA', 'NAO_CLASSIFICADA'].includes(stageType)) {
    throw badRequest('Etapas comerciais só podem ser configuradas no funil da unidade de vendas.');
  }
  const result = await prisma.$transaction(async (tx) => {
    const phase = await tx.phase.findFirst({ where: { id: params.phaseId, pipeId: pipe.id }, select: { id: true } });
    if (!phase) throw notFound('Etapa não encontrada neste funil.');
    const phases = await tx.phase.findMany({ where: { pipeId: pipe.id }, select: { id: true, stageType: true, isFinal: true } });
    const valid = validatePipeStageTypes(phases.map((item) => item.id === phase.id ? { ...item, stageType } : item));
    if (!valid.ok) throw badRequest(valid.error);
    return tx.phase.update({ where: { id: phase.id }, data: { stageType }, select: { id: true, name: true, stageType: true } });
  });
  return NextResponse.json(result);
});
