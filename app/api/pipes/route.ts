import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withAuth, withUnitOrg, assert, badRequest } from '@/lib/api';
import { canEditUnit, canViewUnit, isGlobal, managerUnitCodes, visibleUnitCodes } from '@/lib/permissions';
import { getUnitByCode, serializePipe } from '@/lib/units';
import { validatePipeStageTypes } from '@/lib/stage-type';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const pipeListInclude = {
  unit: { select: { code: true } },
  phases: {
    orderBy: { order: 'asc' },
    include: {
      fields: { orderBy: { order: 'asc' } },
      cards: {
        orderBy: { order: 'asc' },
        include: {
          assignee: true,
          values: { include: { field: true } },
          activities: { orderBy: { createdAt: 'desc' }, include: { user: true } },
        },
      },
    },
  },
} satisfies Prisma.PipeInclude;

export const GET = withAuth(async (request, { actor }) => {
  const department = new URL(request.url).searchParams.get('department')?.toUpperCase();

  const where: Prisma.PipeWhereInput = {};
  if (department && department !== 'ALL' && department !== 'GLOBAL') {
    assert(
      canViewUnit(await withUnitOrg(actor, [department]), department),
      'Você não tem acesso aos funis desta unidade.',
    );
    where.unit = { code: department };
  } else {
    // Lista de todas as unidades visíveis: cobertura e delegação podem tornar visível qualquer unidade
    // vaga, então ESTA ação (e só ela) avalia todas. Presidência/Vice já veem tudo e não precisam de org.
    let evaluated = actor;
    if (!isGlobal(actor)) {
      const all = await prisma.unit.findMany({ select: { code: true } });
      evaluated = await withUnitOrg(actor, all.map((u) => u.code));
    }
    const member = visibleUnitCodes(evaluated);
    // Unidades vagas cobertas/delegadas (e a gerência oficial) também são visíveis (canViewUnit).
    const visible = member && Array.from(new Set([...member, ...managerUnitCodes(evaluated)]));
    if (visible) where.unit = { code: { in: visible } };
  }

  const pipes = await prisma.pipe.findMany({
    where,
    include: pipeListInclude,
    orderBy: { createdAt: 'asc' },
  });
  return NextResponse.json(pipes.map(serializePipe));
});

const FIELD_TYPES = ['TEXT', 'NUMBER', 'CURRENCY', 'DATE', 'SELECT', 'TEXTAREA'];

export const POST = withAuth(async (request, { actor }) => {
  const body = await request.json();
  const { name, description, department = 'GENTE', icon = 'Users', phases } = body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    throw badRequest('Nome do funil é obrigatório.');
  }

  const unit = await getUnitByCode(department);
  assert(canEditUnit(await withUnitOrg(actor, [unit.code]), unit.code), 'Você só pode criar funis nas unidades das quais participa.');

  const defaultPhases = [
    { name: 'Entrada / Backlog', order: 0, color: '#4a7bc8', isFinal: false },
    { name: 'Em Andamento', order: 1, color: '#6670c9', isFinal: false },
    { name: 'Revisão / Validação', order: 2, color: '#d4a017', isFinal: false },
    { name: 'Concluído', order: 3, color: '#2f9e6e', isFinal: true },
  ];

  const phasesToCreate =
    Array.isArray(phases) && phases.length > 0
      ? phases.map((p: any, idx: number) => ({
        name: String(p.name || `Fase ${idx + 1}`),
        order: p.order !== undefined ? Number(p.order) : idx,
        color: p.color || '#7546e0',
        isFinal: Boolean(p.isFinal),
        stageType: p.stageType ?? 'NAO_CLASSIFICADA',
        ...(Array.isArray(p.fields) && p.fields.length > 0
          ? {
              fields: {
                create: p.fields
                  .filter((f: any) => f && typeof f.label === 'string' && f.label.trim() && FIELD_TYPES.includes(f.type))
                  .map((f: any, fi: number) => ({
                    name: String(f.name || f.label).trim().slice(0, 60),
                    label: String(f.label).trim().slice(0, 120),
                    type: f.type as string,
                    required: Boolean(f.required),
                    options: f.type === 'SELECT' && Array.isArray(f.options) ? JSON.stringify(f.options.map(String)) : null,
                    order: fi,
                  })),
              },
            }
          : {}),
      }))
      : defaultPhases;

  if (unit.code !== COMMERCIAL_CONFIG.salesUnitCode && phasesToCreate.some((phase: { stageType?: string }) => phase.stageType && !['OUTRA', 'NAO_CLASSIFICADA'].includes(phase.stageType))) {
    throw badRequest('Etapas comerciais só podem ser configuradas no funil da unidade de vendas.');
  }
  const stageTypeValidation = validatePipeStageTypes(phasesToCreate.map((phase: { id?: string; stageType?: any; isFinal: boolean }, index: number) => ({ id: phase.id ?? String(index), stageType: phase.stageType ?? 'NAO_CLASSIFICADA', isFinal: phase.isFinal })));
  if (!stageTypeValidation.ok) throw badRequest(stageTypeValidation.error);

  const createdPipe = await prisma.pipe.create({
    data: {
      name: name.trim(),
      description: description ? String(description).trim() : null,
      unitId: unit.id,
      icon: icon || 'Kanban',
      phases: { create: phasesToCreate },
    },
    include: {
      unit: { select: { code: true } },
      phases: {
        orderBy: { order: 'asc' },
        include: {
          fields: { orderBy: { order: 'asc' } },
          cards: { orderBy: { order: 'asc' } },
        },
      },
    },
  });

  return NextResponse.json(serializePipe(createdPipe), { status: 201 });
});
