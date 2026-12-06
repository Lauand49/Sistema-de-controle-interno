import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, badRequest, notFound } from '@/lib/api';
import { canEditUnit } from '@/lib/permissions';
import { missingTemplateFields } from '@/lib/funnel-template';

/**
 * Completa o funil de vendas de Negócios com os campos padrão de cada etapa (lib/funnel-template.ts).
 * Idempotente: não duplica campos existentes nem os equivalentes (aliases) e não altera os que já existem.
 */
export const POST = withAuth<{ id: string }>(async (_req, { params, actor }) => {
  const pipe = await prisma.pipe.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      unit: { select: { code: true } },
      phases: { select: { id: true, name: true, stageType: true, fields: { select: { name: true, order: true } } } },
    },
  });
  if (!pipe) throw notFound('Funil não encontrado.');
  assert(canEditUnit(await withUnitOrg(actor, [pipe.unit.code]), pipe.unit.code), 'Você não participa da unidade deste funil.');
  if (pipe.unit.code !== 'NEGOCIOS') throw badRequest('Os campos padrão existem apenas para o funil de vendas de Negócios.');

  const missing = missingTemplateFields(pipe.phases);
  const nextOrder = new Map(pipe.phases.map((p) => [p.id, p.fields.reduce((m, f) => Math.max(m, f.order + 1), 0)]));
  for (const { phaseId, field } of missing) {
    const order = nextOrder.get(phaseId) ?? 0;
    nextOrder.set(phaseId, order + 1);
    await prisma.field.create({
      data: { name: field.name, label: field.label, type: field.type, required: field.required, order, phaseId },
    });
  }
  return NextResponse.json({ added: missing.map((m) => m.field.label) });
});
