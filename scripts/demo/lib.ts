/**
 * Identificação e limpeza dos Dados_Demonstrativos (spec `home-paineis-demo`, Requirement 6).
 *
 * Um registro é da demonstração quando tem o prefixo `[DEMO]` no nome/título (pessoas também precisam do e-mail
 * `demo.<nome>@scitecjr.com`). Ids são derivados de chave fixa (`demoId`), então repetir o script não duplica nada.
 */
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertTestDatabase } from '../../tests/support/assert-test-db';

export const DEMO_PREFIX = '[DEMO]';
export const DEMO_EMAIL_DOMAIN = '@scitecjr.com';
export const DEMO_PIPE_NAME = '[DEMO] Funil de Vendas';

/**
 * Campos do funil de demonstração, por etapa. `final_value` na etapa GANHO é o que a janela de Fechamento usa para o
 * valor final negociado (mesmo nome de `lib/funnel-template.ts`); sem ele nenhum Card pode ser fechado pela interface.
 * Não é obrigatório como campo porque a regra comercial já exige valor final > 0 no Fechamento.
 */
export const DEMO_FUNNEL_FIELDS = [
  { key: 'diagnostic_conclusions', stage: 'RD', name: 'diagnostic_conclusions', label: 'Conclusão do diagnóstico', type: 'TEXTAREA', required: false },
  { key: 'final_value', stage: 'GANHO', name: 'final_value', label: 'Valor final fechado (R$)', type: 'CURRENCY', required: false },
] as const;

/** UUID (formato v5) derivado de `scitec-demo-fixture:<chave>`: o mesmo id em toda execução. */
export function demoId(key: string): string {
  const h = createHash('sha1').update(`scitec-demo-fixture:${key}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export const demoUserWhere = {
  AND: [{ name: { startsWith: DEMO_PREFIX } }, { email: { startsWith: 'demo.' } }, { email: { endsWith: DEMO_EMAIL_DOMAIN } }],
};

const titled = { startsWith: DEMO_PREFIX };

async function demoUserIds(db: PrismaClient): Promise<string[]> {
  return (await db.user.findMany({ where: demoUserWhere, select: { id: true } })).map((u) => u.id);
}

/**
 * Apaga a atividade da demonstração (Cards, eventos, reuniões, projetos, leads, tarefas, solicitações), na ordem das
 * FKs `Restrict` (Project, CommercialEvent e CardMeeting bloqueiam o Card). Pessoas e funil ficam.
 */
export async function deleteDemoActivity(db: PrismaClient, url: string): Promise<void> {
  assertTestDatabase(url, 'demonstração: limpeza da atividade');
  const pipes = await db.pipe.findMany({ where: { name: titled }, select: { id: true } });
  const pipeIds = pipes.map((p) => p.id);
  const foreign = await db.card.count({ where: { phase: { pipeId: { in: pipeIds } }, NOT: { title: titled } } });
  if (foreign > 0) throw new Error(`Recusado: o funil de demonstração tem ${foreign} Card(s) sem o prefixo ${DEMO_PREFIX}. Nada foi apagado.`);
  const cardIds = (await db.card.findMany({ where: { phase: { pipeId: { in: pipeIds } }, title: titled }, select: { id: true } })).map((c) => c.id);
  if (cardIds.length) {
    await db.project.deleteMany({ where: { cardId: { in: cardIds } } }); // cascata: etapas, equipe, eventos, pendências, sugestões
    await db.commercialEvent.deleteMany({ where: { cardId: { in: cardIds } } });
    await db.cardMeeting.deleteMany({ where: { cardId: { in: cardIds } } }); // cascata: documento da reunião
    await db.card.deleteMany({ where: { id: { in: cardIds } } }); // cascata: valores, atividades, anexos, plano
  }
  await db.prospectLead.deleteMany({ where: { companyName: titled } });
  await db.company.deleteMany({ where: { nome: titled } }); // empresas mineradas fictícias (origem dos leads); cascata: análises
  await db.task.deleteMany({ where: { title: titled } });
  await db.crossDeptRequest.deleteMany({ where: { title: titled } });
}

/** Limpeza completa: atividade + funil + pessoas da demonstração (e o que as referencia). */
export async function cleanDemo(db: PrismaClient, url: string): Promise<void> {
  assertTestDatabase(url, 'demonstração: limpeza completa');
  await deleteDemoActivity(db, url);
  const pipes = await db.pipe.findMany({ where: { name: titled }, select: { id: true } });
  const leftover = await db.card.count({ where: { phase: { pipeId: { in: pipes.map((p) => p.id) } } } });
  if (leftover > 0) throw new Error(`Recusado: o funil de demonstração ainda tem ${leftover} Card(s). O funil não foi apagado.`);
  await db.pipe.deleteMany({ where: { id: { in: pipes.map((p) => p.id) } } }); // cascata: etapas e campos
  const userIds = await demoUserIds(db);
  if (userIds.length) {
    await db.managerDelegation.deleteMany({ where: { OR: [{ delegateId: { in: userIds } }, { grantedById: { in: userIds } }] } });
    await db.unitManagerAssignment.deleteMany({ where: { userId: { in: userIds } } });
    await db.orgRoleHolder.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { grantedById: { in: userIds } }] } });
    await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { targetUserId: { in: userIds } }] } });
    await db.user.deleteMany({ where: { id: { in: userIds } } }); // cascata: setores, notificações
  }
}

/** Contagens da demonstração por tipo (para provar idempotência e a limpeza). */
export async function demoCounts(db: PrismaClient): Promise<Record<string, number>> {
  const userIds = await demoUserIds(db);
  const pipeIds = (await db.pipe.findMany({ where: { name: titled }, select: { id: true } })).map((p) => p.id);
  const card = { phase: { pipeId: { in: pipeIds } }, title: titled };
  const cardIds = (await db.card.findMany({ where: card, select: { id: true } })).map((c) => c.id);
  const project = { cardId: { in: cardIds } };
  const out: Record<string, number> = {
    'Pessoas': userIds.length,
    'Vínculos de setor': await db.sectorMember.count({ where: { userId: { in: userIds } } }),
    'Gerências oficiais': await db.unitManagerAssignment.count({ where: { userId: { in: userIds } } }),
    'Papéis de direção (OrgRoleHolder)': await db.orgRoleHolder.count({ where: { userId: { in: userIds }, revokedAt: null } }),
    'Funis': pipeIds.length,
    'Etapas do funil': await db.phase.count({ where: { pipeId: { in: pipeIds } } }),
    'Cards': cardIds.length,
  };
  for (const st of ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO'] as const) {
    out[`Cards em ${st}`] = await db.card.count({ where: { ...card, phase: { pipeId: { in: pipeIds }, stageType: st } } });
  }
  out['Cards cancelados'] = await db.card.count({ where: { ...card, cancelledAt: { not: null } } });
  out['Reuniões (CardMeeting)'] = await db.cardMeeting.count({ where: { cardId: { in: cardIds } } });
  out['PDFs de proposta'] = await db.cardDocumentAttachment.count({ where: { cardId: { in: cardIds }, purpose: 'PROPOSTA' } });
  out['Planos de projeto'] = await db.cardProjectPlan.count({ where: { cardId: { in: cardIds } } });
  const events = await db.commercialEvent.groupBy({ by: ['type'], where: { cardId: { in: cardIds } }, _count: { _all: true } });
  for (const e of events.sort((a, b) => a.type.localeCompare(b.type))) out[`Eventos ${e.type}`] = e._count._all;
  const projects = await db.project.groupBy({ by: ['status'], where: project, _count: { _all: true } });
  for (const p of projects.sort((a, b) => a.status.localeCompare(b.status))) out[`Projetos ${p.status}`] = p._count._all;
  out['Etapas de projeto'] = await db.projectStage.count({ where: { project } });
  out['Pendências do cliente abertas'] = await db.clientPendency.count({ where: { project, endedAt: null } });
  out['Eventos de projeto'] = await db.projectEvent.count({ where: { project } });
  const leads = await db.prospectLead.groupBy({ by: ['status'], where: { companyName: titled }, _count: { _all: true } });
  for (const l of leads.sort((a, b) => a.status.localeCompare(b.status))) out[`Leads ${l.status}`] = l._count._all;
  const companies = await db.company.groupBy({ by: ['fonte'], where: { nome: titled }, _count: { _all: true } });
  for (const c of companies.sort((a, b) => a.fonte.localeCompare(b.fonte))) out[`Empresas (origem ${c.fonte})`] = c._count._all;
  out['Tarefas'] = await db.task.count({ where: { title: titled } });
  out['Solicitações'] = await db.crossDeptRequest.count({ where: { title: titled } });
  return out;
}

export function printCounts(title: string, counts: Record<string, number>): void {
  console.log(`\n${title}`);
  const width = Math.max(...Object.keys(counts).map((k) => k.length));
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(width)}  ${v}`);
}
