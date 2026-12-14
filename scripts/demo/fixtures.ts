/**
 * Demonstração com dados fictícios em `scitec_test` (spec `home-paineis-demo`, tarefa 3.1; Requirement 6).
 *
 *   npm run demo:fixtures          (= npx tsx scripts/demo/fixtures.ts)
 *   npm run demo:fixtures:clean    (= npx tsx scripts/demo/clean.ts)
 *
 * - Só `TEST_DATABASE_URL` de banco `*_test` (`scripts/demo/env.ts`); `DATABASE_URL` herdado é ignorado.
 * - Tudo com o prefixo `[DEMO]`; pessoas com e-mail `demo.<nome>@scitecjr.com` (nenhum membro real).
 * - Idempotente: ids derivados de chave fixa. Pessoas, vínculos e funil são `upsert`; a atividade (Cards, eventos,
 *   projetos, leads, tarefas, solicitações) é apagada e recriada com os MESMOS ids, com datas relativas a hoje
 *   (America/Sao_Paulo). Repetir dá as mesmas contagens e mantém prazos e semanas coerentes com o dia da execução.
 * - Coerência com as regras: as movimentações comerciais, reaberturas, cancelamentos e planos passam pelas funções
 *   reais (`lib/commercial/repository.ts`) e a execução pelas de `lib/execucao/repository.ts`, com `now` controlado.
 *   Só reuniões, PDF da proposta, leads, tarefas e solicitações são gravados direto (como em
 *   `tests/commercial/integration/support.ts`).
 */
import { assertGlobalPrismaIsTest, demoDatabaseName, openDemoDb } from './env';
import type { PrismaClient } from '@prisma/client';
import { assertTestDatabase } from '../../tests/support/assert-test-db';
import { addDays, saoPauloDayKey, startOfSaoPauloDay } from '@/lib/dashboards/period';
import { DEMO_FUNNEL_FIELDS, DEMO_PIPE_NAME, deleteDemoActivity, demoCounts, demoId, demoUserWhere, printCounts } from './lib';

type StageKey = 'REUNIAO_MARCADA' | 'RD' | 'RP' | 'GANHO' | 'PERDIDO';
type Repo = typeof import('@/lib/commercial/repository');
type ExecRepo = typeof import('@/lib/execucao/repository');

const NOW = new Date();
const TODAY = saoPauloDayKey(NOW);
/** Instante `days` dias a partir de hoje (negativo = passado), às `hour` horas de São Paulo. */
const at = (days: number, hour = 10): Date => new Date(startOfSaoPauloDay(addDays(TODAY, days)).getTime() + hour * 3_600_000);
/** Dia 'AAAA-MM-DD' a `days` dias de hoje. */
const day = (days: number): string => addDays(TODAY, days);
/** Prazo gravado como data (meio-dia UTC do dia), como a API de tarefas. */
const due = (days: number): Date => new Date(`${day(days)}T12:00:00.000Z`);

// ───────────────────────────── Pessoas ─────────────────────────────

interface PersonSpec {
  key: string;
  name: string;
  email: string;
  globalRole?: 'PRESIDENTE' | 'VICE_PRESIDENTE';
  dept?: string;
  deptRole?: 'GERENTE' | 'ASSESSOR';
  sectors?: [string, 'GERENTE' | 'MEMBRO'][];
  cargo: string;
}

const PEOPLE: PersonSpec[] = [
  { key: 'presidente', name: '[DEMO] Presidente', email: 'demo.presidente@scitecjr.com', globalRole: 'PRESIDENTE', cargo: 'Presidente' },
  { key: 'vice', name: '[DEMO] Vice-presidente', email: 'demo.vice@scitecjr.com', globalRole: 'VICE_PRESIDENTE', cargo: 'Vice-presidente' },
  { key: 'diretoria', name: '[DEMO] Diretoria de Projetos', email: 'demo.diretoria.projetos@scitecjr.com', dept: 'GENTE', deptRole: 'ASSESSOR', cargo: 'Diretoria de Projetos' },
  { key: 'gerente-negocios', name: '[DEMO] Gerente de Negócios', email: 'demo.gerente.negocios@scitecjr.com', dept: 'NEGOCIOS', deptRole: 'GERENTE', cargo: 'Gerente de Negócios' },
  { key: 'assessor-negocios-1', name: '[DEMO] Assessor de Negócios 1', email: 'demo.assessor.negocios1@scitecjr.com', dept: 'NEGOCIOS', deptRole: 'ASSESSOR', cargo: 'Assessor de Negócios' },
  { key: 'assessor-negocios-2', name: '[DEMO] Assessor de Negócios 2', email: 'demo.assessor.negocios2@scitecjr.com', dept: 'NEGOCIOS', deptRole: 'ASSESSOR', cargo: 'Assessor de Negócios' },
  { key: 'assessor-negocios-3', name: '[DEMO] Assessor de Negócios 3', email: 'demo.assessor.negocios3@scitecjr.com', dept: 'NEGOCIOS', deptRole: 'ASSESSOR', cargo: 'Assessor de Negócios' },
  { key: 'gerente-tec', name: '[DEMO] Gerente de Tecnologia', email: 'demo.gerente.tecnologia@scitecjr.com', dept: 'ADMJURFIN', deptRole: 'ASSESSOR', sectors: [['TEC_SOFTWARE', 'GERENTE']], cargo: 'Gerente de Tecnologia e Software' },
  { key: 'membro-tec', name: '[DEMO] Membro de Tecnologia', email: 'demo.membro.tecnologia@scitecjr.com', dept: 'GENTE', deptRole: 'ASSESSOR', sectors: [['TEC_SOFTWARE', 'MEMBRO']], cargo: 'Desenvolvedor' },
  { key: 'membro-tec-2', name: '[DEMO] Membro de Tecnologia 2', email: 'demo.membro.tecnologia2@scitecjr.com', dept: 'GENTE', deptRole: 'ASSESSOR', sectors: [['TEC_SOFTWARE', 'MEMBRO']], cargo: 'Desenvolvedora' },
  { key: 'gerente-dados', name: '[DEMO] Gerente de Dados', email: 'demo.gerente.dados@scitecjr.com', dept: 'GENTE', deptRole: 'ASSESSOR', sectors: [['DADOS_INTELIGENCIA', 'GERENTE']], cargo: 'Gerente de Dados e Inteligência' },
  { key: 'membro-dados', name: '[DEMO] Membro de Dados', email: 'demo.membro.dados@scitecjr.com', dept: 'ADMJURFIN', deptRole: 'ASSESSOR', sectors: [['DADOS_INTELIGENCIA', 'MEMBRO']], cargo: 'Analista de dados' },
  { key: 'membro-dados-2', name: '[DEMO] Membro de Dados 2', email: 'demo.membro.dados2@scitecjr.com', dept: 'GENTE', deptRole: 'ASSESSOR', sectors: [['DADOS_INTELIGENCIA', 'MEMBRO']], cargo: 'Cientista de dados' },
  { key: 'gerente-design', name: '[DEMO] Gerente de Design', email: 'demo.gerente.design@scitecjr.com', dept: 'GENTE', deptRole: 'ASSESSOR', sectors: [['DESIGN_CONCEPCAO', 'GERENTE']], cargo: 'Gerente de Design e Concepção' },
  { key: 'membro-design', name: '[DEMO] Membro de Design', email: 'demo.membro.design@scitecjr.com', dept: 'ADMJURFIN', deptRole: 'ASSESSOR', sectors: [['DESIGN_CONCEPCAO', 'MEMBRO'], ['TEC_SOFTWARE', 'MEMBRO']], cargo: 'Designer' },
  { key: 'membro-design-2', name: '[DEMO] Membro de Design 2', email: 'demo.membro.design2@scitecjr.com', dept: 'ADMJURFIN', deptRole: 'ASSESSOR', sectors: [['DESIGN_CONCEPCAO', 'MEMBRO']], cargo: 'Designer de interface' },
  { key: 'assessor-midias', name: '[DEMO] Assessor de Mídias', email: 'demo.assessor.midias@scitecjr.com', dept: 'MIDIAS', deptRole: 'ASSESSOR', cargo: 'Assessor de Mídias' },
];

type People = Record<string, { id: string; name: string }>;

async function upsertPeople(db: PrismaClient, unitIds: Map<string, string>): Promise<People> {
  const people: People = {};
  for (const p of PEOPLE) {
    const id = demoId(`user:${p.key}`);
    const clash = await db.user.findFirst({ where: { email: p.email, NOT: { id } }, select: { id: true } });
    if (clash) throw new Error(`Recusado: o e-mail ${p.email} já existe com outro id. Nada foi alterado nessa pessoa.`);
    const data = {
      name: p.name,
      email: p.email,
      cargo: p.cargo,
      status: 'ATIVO' as const,
      globalRole: p.globalRole ?? null,
      departmentId: p.dept ? unitIds.get(p.dept)! : null,
      departmentRole: p.dept ? (p.deptRole ?? 'ASSESSOR') : null,
    };
    await db.user.upsert({ where: { id }, create: { id, ...data }, update: data });
    const wanted = new Map((p.sectors ?? []).map(([code, role]) => [unitIds.get(code)!, role]));
    await db.sectorMember.deleteMany({ where: { userId: id, unitId: { notIn: [...wanted.keys()] } } });
    for (const [unitId, role] of wanted) {
      await db.sectorMember.upsert({
        where: { userId_unitId: { userId: id, unitId } },
        create: { id: demoId(`sector:${p.key}:${unitId}`), userId: id, unitId, role },
        update: { role },
      });
    }
    people[p.key] = { id, name: p.name };
  }
  // Gerência oficial (UnitManagerAssignment): nunca sobrescreve a de uma pessoa que não é da demonstração.
  const demoIds = new Set(Object.values(people).map((p) => p.id));
  for (const p of PEOPLE) {
    const managed = [...(p.dept && p.deptRole === 'GERENTE' ? [p.dept] : []), ...(p.sectors ?? []).filter(([, r]) => r === 'GERENTE').map(([c]) => c)];
    for (const code of managed) {
      const unitId = unitIds.get(code)!;
      const current = await db.unitManagerAssignment.findUnique({ where: { unitId }, select: { userId: true } });
      if (current && !demoIds.has(current.userId)) throw new Error(`Recusado: a unidade ${code} já tem gerente oficial fora da demonstração.`);
      await db.unitManagerAssignment.upsert({
        where: { unitId },
        create: { id: demoId(`manager:${code}`), unitId, userId: people[p.key].id, appointedById: people.presidente.id },
        update: { userId: people[p.key].id, appointedById: people.presidente.id },
      });
    }
  }
  // Papel da Diretoria de Projetos (concedido pela Presidência demo, como no support.ts).
  const role = await db.orgRole.findUniqueOrThrow({ where: { code: 'DIRETORIA_PROJETOS' }, select: { id: true } });
  await db.orgRoleHolder.upsert({
    where: { id: demoId('holder:diretoria') },
    create: { id: demoId('holder:diretoria'), roleId: role.id, userId: people.diretoria.id, grantedById: people.presidente.id },
    update: { roleId: role.id, userId: people.diretoria.id, grantedById: people.presidente.id, revokedAt: null, revokedById: null },
  });
  return people;
}

// ───────────────────────────── Funil ─────────────────────────────

interface Funnel {
  pipeId: string;
  phases: Record<StageKey, string>;
  diagnosticFieldId: string;
}

async function upsertFunnel(db: PrismaClient, unitIds: Map<string, string>): Promise<Funnel> {
  const pipeId = demoId('pipe:vendas');
  const pipe = { name: DEMO_PIPE_NAME, description: '[DEMO] Funil fictício para demonstração.', unitId: unitIds.get('NEGOCIOS')! };
  await db.pipe.upsert({ where: { id: pipeId }, create: { id: pipeId, ...pipe }, update: pipe });
  const spec: { key: StageKey; name: string; isFinal: boolean }[] = [
    { key: 'REUNIAO_MARCADA', name: 'Reunião marcada', isFinal: false },
    { key: 'RD', name: 'Reunião de diagnóstico', isFinal: false },
    { key: 'RP', name: 'Reunião de proposta', isFinal: false },
    { key: 'GANHO', name: 'Ganho', isFinal: true },
    { key: 'PERDIDO', name: 'Perdido', isFinal: true },
  ];
  const phases = {} as Record<StageKey, string>;
  for (const [order, s] of spec.entries()) {
    const id = demoId(`phase:${s.key}`);
    const data = { name: s.name, order, pipeId, isFinal: s.isFinal, stageType: s.key };
    await db.phase.upsert({ where: { id }, create: { id, ...data }, update: data });
    phases[s.key] = id;
  }
  for (const f of DEMO_FUNNEL_FIELDS) {
    const id = demoId(`field:${f.key}`);
    const field = { name: f.name, label: f.label, type: f.type, required: f.required, phaseId: phases[f.stage] };
    await db.field.upsert({ where: { id }, create: { id, ...field }, update: field });
  }
  return { pipeId, phases, diagnosticFieldId: demoId('field:diagnostic_conclusions') };
}

// ───────────────────────────── Cards ─────────────────────────────

/** PDF mínimo (assinatura `%PDF-`) com o texto da demonstração. */
function demoPdf(title: string): Buffer {
  const text = `[DEMO] Proposta demonstrativa - ${title.replace('[DEMO] ', '')}`.replace(/[()\\]/g, '');
  const stream = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n` +
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n` +
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n` +
    `trailer << /Root 1 0 R >>\n%%EOF\n`,
    'latin1',
  );
}

interface Ctx {
  db: PrismaClient;
  repo: Repo;
  exec: ExecRepo;
  people: People;
  f: Funnel;
}

const actorOf = (ctx: Ctx, key: string) => ctx.people[key];

async function createCard(ctx: Ctx, key: string, title: string, opts: { createdDaysAgo: number; assignee: string }) {
  const id = demoId(`card:${key}`);
  await ctx.db.card.create({ data: { id, title, phaseId: ctx.f.phases.REUNIAO_MARCADA, assigneeId: actorOf(ctx, opts.assignee).id, createdAt: at(-opts.createdDaysAgo, 9) } });
  return id;
}

async function meeting(ctx: Ctx, cardKey: string, type: 'RD' | 'RP', by: string, when: { scheduled: Date; held?: Date | null; notes?: string }) {
  const actor = actorOf(ctx, by);
  await ctx.db.cardMeeting.create({
    data: { id: demoId(`meeting:${cardKey}:${type}`), cardId: demoId(`card:${cardKey}`), type, scheduledAt: when.scheduled, heldAt: when.held ?? null, notes: when.notes ?? null, createdById: actor.id, createdByName: actor.name, createdAt: when.scheduled < NOW ? new Date(when.scheduled.getTime() - 2 * 86_400_000) : NOW },
  });
}

async function proposalPdf(ctx: Ctx, cardKey: string, title: string, by: string, when: Date) {
  const bytes = demoPdf(title);
  await ctx.db.cardDocumentAttachment.create({
    data: { id: demoId(`proposal:${cardKey}:1`), cardId: demoId(`card:${cardKey}`), purpose: 'PROPOSTA', version: 1, fileName: 'proposta-demo.pdf', mimeType: 'application/pdf', sizeBytes: bytes.byteLength, data: bytes, uploadedById: actorOf(ctx, by).id, createdAt: when },
  });
}

async function move(ctx: Ctx, cardKey: string, target: StageKey, by: string, now: Date, extra: { lossReason?: string; original?: string; final?: string; justification?: string } = {}) {
  await ctx.repo.moveCommercialCard({
    cardId: demoId(`card:${cardKey}`),
    targetPhaseId: ctx.f.phases[target],
    ...(target === 'RP' ? { fieldValues: { [ctx.f.diagnosticFieldId]: '[DEMO] Diagnóstico: necessidades levantadas na reunião.' } } : {}),
    originalProposalValue: extra.original,
    finalNegotiatedValue: extra.final,
    justification: extra.justification,
    lossReason: extra.lossReason,
    actor: actorOf(ctx, by),
    now,
  });
}

async function plan(ctx: Ctx, cardKey: string, by: string, now: Date, units: { code: string; size: number; dueDays: number }[], opts: { confirm?: boolean; generalDueDays?: number } = {}) {
  const generalDueDays = opts.generalDueDays ?? Math.max(...units.map((u) => u.dueDays)) + 7;
  await ctx.repo.saveProjectPlan({
    cardId: demoId(`card:${cardKey}`),
    generalDueDate: day(generalDueDays),
    confirm: opts.confirm ?? true,
    units: units.map((u, i) => ({ unitCode: u.code, order: i + 1, plannedSize: u.size, dueDate: day(u.dueDays), source: 'MANUAL' as const })),
    actorId: actorOf(ctx, by).id,
    actorName: actorOf(ctx, by).name,
    now,
  });
}

/** Caminho comercial até a RP: RD agendada e realizada, diagnóstico, RP realizada, PDF da proposta. */
async function toRp(ctx: Ctx, key: string, title: string, by: string, rdHeldDay: number, rpHeldDay: number | null, rpScheduledDay?: number) {
  await meeting(ctx, key, 'RD', by, { scheduled: at(rdHeldDay - 3, 14), held: at(rdHeldDay, 14), notes: '[DEMO] Reunião de diagnóstico.' });
  await move(ctx, key, 'RD', by, at(rdHeldDay, 15));
  await move(ctx, key, 'RP', by, at(rdHeldDay + 1, 11));
  const scheduled = rpHeldDay !== null ? at(rpHeldDay - 2, 15) : at(rpScheduledDay ?? 3, 15);
  await meeting(ctx, key, 'RP', by, { scheduled, held: rpHeldDay !== null ? at(rpHeldDay, 15) : null, notes: '[DEMO] Apresentação da proposta.' });
  await proposalPdf(ctx, key, title, by, at(rdHeldDay + 1, 16));
}

const engineActor = (ctx: Ctx, key: string) => ({ id: actorOf(ctx, key).id, name: actorOf(ctx, key).name, capacity: 'OFFICIAL' as const, delegatedById: null });

async function projectOf(ctx: Ctx, cardKey: string) {
  return ctx.db.project.findFirstOrThrow({
    where: { cardId: demoId(`card:${cardKey}`), status: { not: 'CANCELADO' } },
    include: { stages: { orderBy: { order: 'asc' } } },
  });
}

async function startStage(ctx: Ctx, stageId: string, team: string[], manager: string, now: Date) {
  await ctx.exec.runInTransaction(async (tx) => {
    await ctx.exec.confirmStageTeam(tx, stageId, team.map((k) => actorOf(ctx, k).id), engineActor(ctx, manager), now);
    await ctx.exec.startStage(tx, stageId, engineActor(ctx, manager), now);
  });
}

async function completeStage(ctx: Ctx, stageId: string, manager: string, now: Date, note: string) {
  await ctx.exec.runInTransaction((tx) => ctx.exec.completeStage(tx, stageId, note, null, engineActor(ctx, manager), now));
}

// ───────────────────────────── Cenário ─────────────────────────────

type Fonte = 'GOOGLE' | 'OSM' | 'MISTA' | null;

/** Empresa minerada fictícia (origem do lead = `Company.fonte`). */
async function company(ctx: Ctx, key: string, name: string, fonte: Exclude<Fonte, null>, createdDay: number): Promise<string> {
  const id = demoId(`company:${key}`);
  await ctx.db.company.create({
    data: { id, nome: name, nomeNormalizado: name.toLowerCase(), nomeExibicao: name, nicho: 'comercio', cidade: 'Cidade Fictícia', uf: 'SP', fonte, createdAt: at(createdDay, 8) },
  });
  return id;
}

async function addLead(ctx: Ctx, key: string, name: string, status: string, assignee: string | null, createdDay: number, cardKey: string | null, fonte: Fonte) {
  const companyId = fonte ? await company(ctx, key, name, fonte, createdDay) : null;
  await ctx.db.prospectLead.create({
    data: {
      id: demoId(`lead:${key}`), companyName: name, contactName: '[DEMO] Contato fictício', contactInfo: 'contato@exemplo.invalid',
      actionPlan: '[DEMO] Apresentar os serviços da SciTec jr.', segment: 'Comércio local', status,
      assignedTo: assignee ? actorOf(ctx, assignee).id : null, pipeCardId: cardKey ? demoId(`card:${cardKey}`) : null,
      companyId, createdAt: at(createdDay, 9),
    },
  });
}

interface StageStep {
  /** Índice da etapa (0 = primeira). */
  idx: number;
  team: string[];
  mgr: string;
  start: number;
  /** Pendência do cliente aberta (e encerrada se `close` vier). Aberta e sem `close`: fica aberta. */
  pendency?: { open: number; close?: number; reason: string };
  complete?: number;
}

/** Executa etapas pelas funções reais, com `now` controlado; `finish` conclui o Projeto. */
async function runStages(ctx: Ctx, cardKey: string, steps: StageStep[], finish?: number) {
  const p = await projectOf(ctx, cardKey);
  for (const s of steps) {
    const stage = (await projectOf(ctx, cardKey)).stages[s.idx];
    await startStage(ctx, stage.id, s.team, s.mgr, at(s.start));
    if (s.pendency) {
      const { open, close, reason } = s.pendency;
      const pend = await ctx.exec.runInTransaction((tx) => ctx.exec.openClientPendency(tx, stage.id, reason, engineActor(ctx, s.mgr), at(open, 11)));
      if (close !== undefined) await ctx.exec.runInTransaction((tx) => ctx.exec.endClientPendency(tx, pend.id, engineActor(ctx, s.mgr), at(close, 11)));
    }
    if (s.complete !== undefined) await completeStage(ctx, stage.id, s.mgr, at(s.complete), '[DEMO] Etapa entregue e validada.');
  }
  if (finish !== undefined) {
    await ctx.exec.runInTransaction((tx) =>
      ctx.exec.completeProject(tx, { values: { readFinalNegotiatedValue: async (cardId) => (await tx.card.findUnique({ where: { id: cardId }, select: { finalNegotiatedValue: true } }))?.finalNegotiatedValue?.toFixed(2) ?? null } }, p.id, '[DEMO] Entrega final aceita.', null, engineActor(ctx, 'diretoria'), at(finish)),
    );
  }
}

type Unit3 = { code: string; size: number; dueDays: number };
const DS = 'DESIGN_CONCEPCAO';
const TEC = 'TEC_SOFTWARE';
const DAD = 'DADOS_INTELIGENCIA';

/**
 * Janelas SEM nenhum evento comercial (propostas, ganhos, perdas, planos, reaberturas, cancelamentos): dias -22 a -10 e
 * -6 a 0. Todas as datas abaixo respeitam isso; 90 dias em semanas a partir de -89 dão 13 buckets, com os de -19..-13
 * (meio) e -5..0 (recente) vazios; no período de 30 dias, [-22..-16] e [-1..0] ficam vazios.
 */
async function buildScenario(ctx: Ctx): Promise<void> {
  const { db } = ctx;
  const A1 = 'assessor-negocios-1';
  const A2 = 'assessor-negocios-2';
  const A3 = 'assessor-negocios-3';
  const GN = 'gerente-negocios';

  // ── Funil aberto: reunião marcada (4), RD (3), RP (4 + 1 reaberto = 5) ──
  const marcadas: [string, string, number, string, Fonte][] = [
    ['marcada-1', '[DEMO] Consultório Odontológico Sorriso Fictício', 1, A1, 'GOOGLE'],
    ['marcada-2', '[DEMO] Mercado Bairro Modelo', 4, A2, null],
    ['marcada-3', '[DEMO] Escola de Idiomas Exemplo', 9, GN, 'OSM'],
    ['marcada-4', '[DEMO] Padaria Estrela Fictícia', 12, A3, 'MISTA'],
  ];
  for (const [key, title, rdDay, by, fonte] of marcadas) {
    await createCard(ctx, key, title, { createdDaysAgo: 5, assignee: by });
    await meeting(ctx, key, 'RD', by, { scheduled: at(rdDay, 14) });
    await addLead(ctx, `conv-${key}`, title, 'CONVERTED_TO_PIPE', by, -8, key, fonte);
  }
  const rds: [string, string, number, string, Fonte][] = [
    ['rd-1', '[DEMO] Oficina Mecânica Rota Fictícia', -2, A1, 'GOOGLE'],
    ['rd-2', '[DEMO] Associação de Moradores Modelo', -5, A2, null],
    ['rd-3', '[DEMO] Laboratório Análises Exemplo', -8, GN, 'OSM'],
  ];
  for (const [key, title, heldDay, by, fonte] of rds) {
    await createCard(ctx, key, title, { createdDaysAgo: -heldDay + 6, assignee: by });
    await meeting(ctx, key, 'RD', by, { scheduled: at(heldDay - 3, 10), held: at(heldDay, 10), notes: '[DEMO] Reunião de diagnóstico.' });
    await move(ctx, key, 'RD', by, at(heldDay, 11));
    await addLead(ctx, `conv-${key}`, title, 'CONVERTED_TO_PIPE', by, heldDay - 8, key, fonte);
  }
  // [chave, título, dia da RD, dia da RP realizada, dia da RP agendada, plano (dia, confirmado), setores, responsável, origem]
  const rps: [string, string, number, number | null, number | undefined, { day: number; confirm: boolean }, Unit3[], string, Fonte][] = [
    ['rp-1', '[DEMO] Site institucional — Imobiliária Fictícia', -10, null, 3, { day: -8, confirm: true }, [{ code: DS, size: 1, dueDays: 25 }, { code: TEC, size: 2, dueDays: 45 }], GN, 'GOOGLE'],
    ['rp-2', '[DEMO] Sistema de agendamento — Salão Modelo', -12, null, 7, { day: -9, confirm: true }, [{ code: DS, size: 1, dueDays: 25 }, { code: TEC, size: 2, dueDays: 45 }], A1, 'OSM'],
    ['rp-3', '[DEMO] Painel de indicadores — Distribuidora Exemplo', -9, -1, undefined, { day: -9, confirm: false }, [{ code: DAD, size: 2, dueDays: 40 }], GN, null],
    ['rp-4', '[DEMO] Identidade visual — Boutique Fictícia', -14, null, 10, { day: -9, confirm: false }, [{ code: DS, size: 1, dueDays: 30 }], A3, 'MISTA'],
  ];
  for (const [key, title, rdDay, rpHeld, rpScheduled, pl, units, by, fonte] of rps) {
    await createCard(ctx, key, title, { createdDaysAgo: -rdDay + 6, assignee: by });
    await toRp(ctx, key, title, by, rdDay, rpHeld, rpScheduled);
    await plan(ctx, key, GN, at(pl.day, 12), units, { confirm: pl.confirm });
    await addLead(ctx, `conv-${key}`, title, 'CONVERTED_TO_PIPE', by, rdDay - 9, key, fonte);
  }

  // ── Ganhos: fechamento comercial (CLOSED_WON + RP_CONCLUDED) e Projeto criado pelas funções reais ──
  interface Won { key: string; title: string; wonDay: number; units: Unit3[]; original: string; final: string; justification?: string; by: string; origin: Fonte }
  const won: Won[] = [
    { key: 'ganho-site-padaria', title: '[DEMO] Site institucional — Padaria Exemplo', wonDay: -85, units: [{ code: DS, size: 1, dueDays: -72 }, { code: TEC, size: 2, dueDays: -64 }], original: '4800.00', final: '4800.00', by: GN, origin: 'GOOGLE' },
    { key: 'ganho-agenda-clinica', title: '[DEMO] Sistema de agendamento — Clínica Fictícia', wonDay: -80, units: [{ code: TEC, size: 2, dueDays: -58 }], original: '12500.00', final: '11800.00', justification: '[DEMO] Desconto de 5,6% negociado para pagamento à vista.', by: A1, origin: 'OSM' },
    { key: 'ganho-painel-escolas', title: '[DEMO] Painel de indicadores — Rede Escolar Modelo', wonDay: -78, units: [{ code: DAD, size: 2, dueDays: -56 }], original: '9000.00', final: '9000.00', by: GN, origin: null },
    { key: 'ganho-site-escritorio', title: '[DEMO] Identidade visual — Escritório Alfa Fictício', wonDay: -74, units: [{ code: DS, size: 1, dueDays: -36 }], original: '5200.00', final: '5000.00', justification: '[DEMO] Ajuste de escopo: sem manual de aplicação.', by: A2, origin: 'MISTA' },
    { key: 'ganho-site-loja', title: '[DEMO] Site institucional — Loja Delta Fictícia', wonDay: -70, units: [{ code: DS, size: 1, dueDays: -45 }, { code: TEC, size: 1, dueDays: -30 }], original: '3900.00', final: '3900.00', by: A1, origin: 'OSM' },
    { key: 'ganho-painel-cooperativa', title: '[DEMO] Painel de indicadores — Cooperativa Gama Fictícia', wonDay: -58, units: [{ code: DAD, size: 1, dueDays: -4 }], original: '7000.00', final: '7000.00', by: GN, origin: 'GOOGLE' },
    { key: 'ganho-site-hotel', title: '[DEMO] Site institucional — Hotel Beta Fictício', wonDay: -51, units: [{ code: DS, size: 1, dueDays: -3 }, { code: TEC, size: 2, dueDays: 20 }], original: '8200.00', final: '8200.00', by: A3, origin: 'OSM' },
    { key: 'ganho-agenda-academia', title: '[DEMO] Sistema de agendamento — Academia Beta Fictícia', wonDay: -45, units: [{ code: TEC, size: 2, dueDays: 30 }], original: '15000.00', final: '15000.00', by: GN, origin: 'GOOGLE' },
    { key: 'ganho-identidade-visual', title: '[DEMO] Identidade visual — Cafeteria Fictícia', wonDay: -43, units: [{ code: DS, size: 1, dueDays: 2 }], original: '4100.00', final: '4100.00', by: A2, origin: null },
    { key: 'ganho-sistema-pedidos', title: '[DEMO] Sistema de pedidos — Restaurante Gama Fictício', wonDay: -37, units: [{ code: TEC, size: 2, dueDays: 25 }, { code: DAD, size: 1, dueDays: 28 }], original: '13000.00', final: '13000.00', by: A1, origin: 'MISTA' },
    { key: 'ganho-site-restaurante', title: '[DEMO] Site com cardápio — Bistrô Fictício', wonDay: -32, units: [{ code: TEC, size: 1, dueDays: -12 }, { code: DAD, size: 1, dueDays: -6 }], original: '6100.00', final: '6100.00', by: A3, origin: 'GOOGLE' },
    { key: 'ganho-painel-vendas', title: '[DEMO] Painel de vendas — Atacadista Fictício', wonDay: -25, units: [{ code: DAD, size: 2, dueDays: 0 }], original: '8800.00', final: '8800.00', by: A2, origin: 'OSM' },
    { key: 'ganho-app-entregas', title: '[DEMO] Aplicativo de entregas — Mercearia Fictícia', wonDay: -9, units: [{ code: TEC, size: 3, dueDays: -2 }, { code: DS, size: 1, dueDays: 10 }], original: '21000.00', final: '19500.00', justification: '[DEMO] Escopo reduzido: sem módulo de fidelidade.', by: GN, origin: null },
    { key: 'ganho-portal-clientes', title: '[DEMO] Portal de clientes — Transportadora Fictícia', wonDay: -8, units: [{ code: TEC, size: 2, dueDays: 45 }, { code: DS, size: 1, dueDays: 52 }], original: '17000.00', final: '17000.00', by: A1, origin: 'GOOGLE' },
    { key: 'ganho-dashboard-rh', title: '[DEMO] Dashboard de RH — Indústria Modelo', wonDay: -7, units: [{ code: DAD, size: 2, dueDays: -1 }], original: '9500.00', final: '9500.00', by: A3, origin: 'MISTA' },
  ];
  for (const w of won) {
    await createCard(ctx, w.key, w.title, { createdDaysAgo: -w.wonDay + 20, assignee: w.by });
    await toRp(ctx, w.key, w.title, w.by, w.wonDay - 14, w.wonDay - 2);
    await plan(ctx, w.key, GN, at(w.wonDay, 8), w.units);
    await move(ctx, w.key, 'GANHO', w.by, at(w.wonDay, 16), { original: w.original, final: w.final, justification: w.justification });
    await addLead(ctx, `conv-${w.key}`, w.title, 'CONVERTED_TO_PIPE', w.by, w.wonDay - 16, w.key, w.origin);
  }

  // Reabertura (REOPENED) seguida de novo fechamento: o 1º Projeto é cancelado pela reversão; o novo nasce do 2º fechamento.
  await ctx.repo.reverseCommercialCard({ cardId: demoId('card:ganho-sistema-pedidos'), action: 'REOPEN', targetPhaseId: ctx.f.phases.RP, justification: '[DEMO] Cliente pediu revisão do escopo antes de começar.', actor: actorOf(ctx, GN), now: at(-30, 10) });
  await plan(ctx, 'ganho-sistema-pedidos', GN, at(-9, 8), [{ code: TEC, size: 2, dueDays: 25 }, { code: DAD, size: 1, dueDays: 28 }]);
  await move(ctx, 'ganho-sistema-pedidos', 'GANHO', GN, at(-9, 16), { final: '13400.00', justification: '[DEMO] Escopo ampliado com um relatório extra.' });
  // Reabertura sem novo fechamento: o Card volta para a RP (a proposta concluída continua contando) e o Projeto é cancelado.
  await ctx.repo.reverseCommercialCard({ cardId: demoId('card:ganho-agenda-academia'), action: 'REOPEN', targetPhaseId: ctx.f.phases.RP, justification: '[DEMO] Cliente pediu nova proposta com outro escopo.', actor: actorOf(ctx, GN), now: at(-40, 10) });
  // Cancelamento comercial (CANCELLED): o Card fica em Ganho com cancelledAt e o Projeto é cancelado.
  await ctx.repo.reverseCommercialCard({ cardId: demoId('card:ganho-site-loja'), action: 'CANCEL', justification: '[DEMO] Cliente desistiu antes do início do projeto.', actor: actorOf(ctx, GN), now: at(-66, 10) });

  // ── Perdidos (LOST): 12, em semanas diferentes ──
  const lost: [string, string, number, 'RD' | 'RP', string, string, Fonte][] = [
    ['perdido-1', '[DEMO] Restaurante Sabor Fictício', -86, 'RP', 'Preço acima do orçamento do cliente.', A2, 'GOOGLE'],
    ['perdido-2', '[DEMO] Clube Esportivo Modelo', -81, 'RD', 'Cliente adiou o projeto para o próximo ano.', A1, null],
    ['perdido-3', '[DEMO] Farmácia Exemplo', -77, 'RD', 'Escolheu outra empresa.', A3, 'OSM'],
    ['perdido-4', '[DEMO] Livraria Central Fictícia', -72, 'RP', 'Sem orçamento disponível.', GN, 'GOOGLE'],
    ['perdido-5', '[DEMO] Academia Forma Fictícia', -65, 'RD', 'Sem retorno do cliente.', A2, null],
    ['perdido-6', '[DEMO] Ótica Visão Fictícia', -52, 'RP', 'Preço acima do orçamento do cliente.', A1, 'OSM'],
    ['perdido-7', '[DEMO] Consultoria Contábil Modelo', -50, 'RD', 'Cliente internalizou o serviço.', GN, null],
    ['perdido-8', '[DEMO] Clínica Veterinária Exemplo', -42, 'RP', 'Escolheu outra empresa.', A2, 'GOOGLE'],
    ['perdido-9', '[DEMO] Gráfica Rápida Fictícia', -31, 'RD', 'Cliente adiou o projeto.', A3, 'OSM'],
    ['perdido-10', '[DEMO] Escola de Dança Modelo', -29, 'RP', 'Sem orçamento disponível.', A1, null],
    ['perdido-11', '[DEMO] Mecânica Turbo Fictícia', -23, 'RD', 'Sem retorno do cliente.', A2, 'GOOGLE'],
    ['perdido-12', '[DEMO] Floricultura Jardim Fictícia', -8, 'RP', 'Escolheu outra empresa.', A3, 'MISTA'],
  ];
  for (const [key, title, lostDay, from, reason, by, fonte] of lost) {
    await createCard(ctx, key, title, { createdDaysAgo: -lostDay + 18, assignee: by });
    if (from === 'RD') {
      await meeting(ctx, key, 'RD', by, { scheduled: at(lostDay - 5, 10), held: at(lostDay - 3, 10) });
      await move(ctx, key, 'RD', by, at(lostDay - 3, 11));
    } else {
      await toRp(ctx, key, title, by, lostDay - 10, lostDay - 1);
    }
    await move(ctx, key, 'PERDIDO', by, at(lostDay, 17), { lossReason: `[DEMO] ${reason}` });
    await addLead(ctx, `conv-${key}`, title, 'CONVERTED_TO_PIPE', by, lostDay - 18, key, fonte);
  }

  // ── Execução ──
  // Concluídos (entregas em semanas diferentes: -66, -57, -56, -33 e -5; pendências já encerradas).
  await runStages(ctx, 'ganho-site-padaria', [
    { idx: 0, team: ['membro-design'], mgr: 'gerente-design', start: -84, complete: -75 },
    { idx: 1, team: ['membro-tec', 'gerente-tec'], mgr: 'gerente-tec', start: -74, pendency: { open: -72, close: -69, reason: '[DEMO] Aguardando o cliente enviar as fotos.' }, complete: -67 },
  ], -66);
  await runStages(ctx, 'ganho-agenda-clinica', [{ idx: 0, team: ['membro-tec-2'], mgr: 'gerente-tec', start: -79, complete: -58 }], -57);
  await runStages(ctx, 'ganho-painel-escolas', [{ idx: 0, team: ['membro-dados', 'gerente-dados'], mgr: 'gerente-dados', start: -77, complete: -57 }], -56);
  await runStages(ctx, 'ganho-site-escritorio', [
    { idx: 0, team: ['membro-design-2'], mgr: 'gerente-design', start: -73, pendency: { open: -60, close: -52, reason: '[DEMO] Aguardando a aprovação da paleta de cores.' }, complete: -34 },
  ], -33);
  await runStages(ctx, 'ganho-site-restaurante', [
    { idx: 0, team: ['membro-tec'], mgr: 'gerente-tec', start: -31, complete: -12 },
    { idx: 1, team: ['membro-dados-2'], mgr: 'gerente-dados', start: -11, complete: -6 },
  ], -5);
  // Em andamento: atrasados (DADOS cooperativa, DESIGN hotel), no prazo (identidade visual: 7 dias; pedidos: 30 dias com
  // pendência aberta; vendas: vence hoje).
  await runStages(ctx, 'ganho-painel-cooperativa', [{ idx: 0, team: ['membro-dados', 'membro-dados-2'], mgr: 'gerente-dados', start: -57 }]);
  await runStages(ctx, 'ganho-site-hotel', [{ idx: 0, team: ['membro-design', 'membro-design-2'], mgr: 'gerente-design', start: -50 }]);
  await runStages(ctx, 'ganho-identidade-visual', [{ idx: 0, team: ['membro-design-2'], mgr: 'gerente-design', start: -42 }]);
  await runStages(ctx, 'ganho-sistema-pedidos', [
    { idx: 0, team: ['membro-tec', 'membro-tec-2'], mgr: 'gerente-tec', start: -8, pendency: { open: -3, reason: '[DEMO] Aguardando o cliente validar o cardápio.' } },
  ]);
  await runStages(ctx, 'ganho-painel-vendas', [{ idx: 0, team: ['membro-dados-2', 'gerente-dados'], mgr: 'gerente-dados', start: -24 }]);
  // Aguardando alocação: atrasados (app de entregas, dashboard de RH) e no prazo com pendência aberta (portal).
  {
    const p = await projectOf(ctx, 'ganho-portal-clientes');
    await ctx.exec.runInTransaction((tx) => ctx.exec.openClientPendency(tx, p.stages[0].id, '[DEMO] Aguardando o contrato assinado.', engineActor(ctx, 'gerente-tec'), at(-1, 15)));
  }

  // ── Leads soltos (sem Card): origens e responsáveis variados, espalhados em ~12 semanas ──
  const free: [string, string, string, string | null, number, Fonte][] = [
    ['raw-1', 'Pet Shop Patas Fictício', 'RAW', null, -1, null],
    ['raw-2', 'Auto Escola Modelo', 'RAW', null, -2, null],
    ['raw-3', 'Gráfica Exemplo', 'RAW', null, -3, null],
    ['pend-1', 'Pousada Serra Fictícia', 'PENDING', A1, -4, 'GOOGLE'],
    ['pend-2', 'Construtora Modelo', 'PENDING', A2, -6, null],
    ['pend-3', 'Livraria Exemplo', 'PENDING', null, -7, 'OSM'],
    ['pend-4', 'Estúdio de Pilates Fictício', 'PENDING', GN, -9, 'GOOGLE'],
    ['pend-5', 'Barbearia Navalha Fictícia', 'PENDING', A3, -14, 'MISTA'],
    ['pend-6', 'Lavanderia Bolha Fictícia', 'PENDING', null, -21, null],
    ['pend-7', 'Studio de Tatuagem Fictício', 'PENDING', A1, -27, 'OSM'],
    ['prog-1', 'Hortifruti Modelo', 'IN_PROGRESS', A1, -11, null],
    ['prog-2', 'Ótica Exemplo', 'IN_PROGRESS', A2, -12, 'GOOGLE'],
    ['prog-3', 'Papelaria Tinta Fictícia', 'IN_PROGRESS', A3, -19, 'OSM'],
    ['prog-4', 'Clínica de Estética Fictícia', 'IN_PROGRESS', GN, -33, 'MISTA'],
    ['prog-5', 'Doceria Açúcar Fictícia', 'IN_PROGRESS', A2, -45, 'GOOGLE'],
    ['prog-6', 'Loja de Esportes Fictícia', 'IN_PROGRESS', A1, -58, null],
    ['desc-1', 'Lan House Fictícia', 'DISCARDED', A1, -15, null],
    ['desc-2', 'Borracharia Fictícia', 'DISCARDED', A3, -36, 'OSM'],
    ['desc-3', 'Marcenaria Fictícia', 'DISCARDED', A2, -52, 'GOOGLE'],
    ['desc-4', 'Serralheria Fictícia', 'DISCARDED', null, -67, null],
    ['desc-5', 'Hamburgueria Fictícia', 'DISCARDED', A1, -74, 'MISTA'],
    ['desc-6', 'Sorveteria Fictícia', 'DISCARDED', A2, -82, 'OSM'],
    ['pend-8', 'Escritório de Arquitetura Fictício', 'PENDING', A2, -38, 'GOOGLE'],
    ['pend-9', 'Imobiliária Telhado Fictícia', 'PENDING', A3, -61, 'MISTA'],
    ['pend-10', 'Pizzaria Forno Fictícia', 'PENDING', A1, -88, 'GOOGLE'],
  ];
  for (const [key, name, status, assignee, createdDay, fonte] of free) {
    await addLead(ctx, key, `[DEMO] ${name}`, status, assignee, createdDay, null, fonte);
  }

  // ── Tarefas: atrasadas, hoje, próximas e concluídas ──
  const tasks: [string, string, string, string, number, 'TODO' | 'IN_PROGRESS' | 'DONE', string][] = [
    ['t-gn-1', '[DEMO] Enviar proposta revisada à Imobiliária', 'gerente-negocios', 'NEGOCIOS', -3, 'TODO', 'HIGH'],
    ['t-gn-2', '[DEMO] Atualizar a planilha de leads da semana', 'gerente-negocios', 'NEGOCIOS', -10, 'IN_PROGRESS', 'MEDIUM'],
    ['t-gn-3', '[DEMO] Ligar para o Salão Modelo', 'gerente-negocios', 'NEGOCIOS', 0, 'TODO', 'MEDIUM'],
    ['t-gn-4', '[DEMO] Preparar a RP da Distribuidora', 'gerente-negocios', 'NEGOCIOS', 2, 'TODO', 'HIGH'],
    ['t-gn-5', '[DEMO] Revisar o contrato da Academia', 'gerente-negocios', 'NEGOCIOS', 7, 'TODO', 'LOW'],
    ['t-gn-6', '[DEMO] Registrar a reunião com a Oficina', 'gerente-negocios', 'NEGOCIOS', -4, 'DONE', 'MEDIUM'],
    ['t-an-1', '[DEMO] Qualificar leads da triagem', 'assessor-negocios-1', 'NEGOCIOS', -1, 'TODO', 'MEDIUM'],
    ['t-an-2', '[DEMO] Confirmar a RD do Consultório', 'assessor-negocios-1', 'NEGOCIOS', 1, 'TODO', 'HIGH'],
    ['t-an-3', '[DEMO] Enviar material do Mercado Bairro', 'assessor-negocios-2', 'NEGOCIOS', -2, 'TODO', 'MEDIUM'],
    ['t-an-4', '[DEMO] Atualizar o CRM', 'assessor-negocios-2', 'NEGOCIOS', -6, 'DONE', 'LOW'],
    ['t-pr-1', '[DEMO] Aprovar o orçamento do trimestre', 'presidente', 'ADMJURFIN', -2, 'TODO', 'URGENT'],
    ['t-pr-2', '[DEMO] Reunião com a diretoria', 'presidente', 'GENTE', 0, 'TODO', 'MEDIUM'],
    ['t-pr-3', '[DEMO] Revisar o planejamento estratégico', 'presidente', 'GENTE', 5, 'TODO', 'MEDIUM'],
    ['t-pr-4', '[DEMO] Assinar o termo de parceria', 'presidente', 'ADMJURFIN', -9, 'DONE', 'HIGH'],
    ['t-md-1', '[DEMO] Publicar o post do case da Padaria', 'assessor-midias', 'MIDIAS', -4, 'TODO', 'MEDIUM'],
    ['t-md-2', '[DEMO] Planejar o calendário de conteúdo', 'assessor-midias', 'MIDIAS', 0, 'IN_PROGRESS', 'MEDIUM'],
    ['t-md-3', '[DEMO] Gravar o vídeo institucional', 'assessor-midias', 'MIDIAS', 6, 'TODO', 'LOW'],
    ['t-md-4', '[DEMO] Atualizar a bio do Instagram', 'assessor-midias', 'MIDIAS', -3, 'DONE', 'LOW'],
    ['t-tc-1', '[DEMO] Corrigir o fluxo de login do agendamento', 'membro-tec', 'TEC_SOFTWARE', -1, 'IN_PROGRESS', 'HIGH'],
    ['t-dd-1', '[DEMO] Modelar a base das escolas', 'membro-dados', 'DADOS_INTELIGENCIA', 3, 'TODO', 'MEDIUM'],
  ];
  const unitIds = new Map((await db.unit.findMany({ select: { id: true, code: true } })).map((u) => [u.code, u.id]));
  for (const [key, title, who, unit, dueDay, status, priority] of tasks) {
    await db.task.create({
      data: {
        id: demoId(`task:${key}`), title, status, priority, dueDate: due(dueDay), unitId: unitIds.get(unit)!, assigneeId: actorOf(ctx, who).id,
        completedAt: status === 'DONE' ? at(Math.min(dueDay, 0) - 1, 17) : null, createdAt: at(Math.min(dueDay, 0) - 7, 9),
      },
    });
  }

  // ── Solicitações pendentes ──
  await db.crossDeptRequest.create({ data: { id: demoId('request:1'), title: '[DEMO] Arte para a proposta da Imobiliária', description: '[DEMO] Precisamos de um mockup para a RP.', fromDept: 'NEGOCIOS', toDept: 'MIDIAS', status: 'PENDING', priority: 'HIGH', requesterId: actorOf(ctx, 'gerente-negocios').id, linkedCardId: demoId('card:rp-1'), dueDate: due(4), createdAt: at(-2, 9) } });
  await db.crossDeptRequest.create({ data: { id: demoId('request:2'), title: '[DEMO] Revisão do contrato da Academia', description: '[DEMO] Conferir cláusulas de prazo.', fromDept: 'NEGOCIOS', toDept: 'ADMJURFIN', status: 'PENDING', priority: 'MEDIUM', requesterId: actorOf(ctx, 'assessor-negocios-1').id, dueDate: due(6), createdAt: at(-1, 9) } });
}

async function main() {
  const { url, db } = await openDemoDb('fixtures');
  console.log(`Banco de demonstração: ${demoDatabaseName(url)}`);
  await assertGlobalPrismaIsTest('fixtures');
  const repo = await import('@/lib/commercial/repository');
  const exec = await import('@/lib/execucao/repository');
  try {
    assertTestDatabase(url, 'demonstração: escrita');
    const unitIds = new Map((await db.unit.findMany({ select: { id: true, code: true } })).map((u) => [u.code, u.id]));
    for (const code of ['NEGOCIOS', 'MIDIAS', 'GENTE', 'ADMJURFIN', 'TEC_SOFTWARE', 'DADOS_INTELIGENCIA', 'DESIGN_CONCEPCAO']) {
      if (!unitIds.has(code)) throw new Error(`Unidade ${code} ausente: aplique as migrações em scitec_test (npm run test:int faz isso).`);
    }
    const people = await upsertPeople(db, unitIds);
    const f = await upsertFunnel(db, unitIds);
    await deleteDemoActivity(db, url);
    await buildScenario({ db, repo, exec, people, f });
    const demoUsers = await db.user.count({ where: demoUserWhere });
    if (demoUsers !== PEOPLE.length) throw new Error(`Esperadas ${PEOPLE.length} pessoas de demonstração; há ${demoUsers}.`);
    printCounts(`Demonstração carregada (hoje = ${TODAY}, America/Sao_Paulo):`, await demoCounts(db));
    console.log('\nLogin de desenvolvimento: entre com as pessoas "[DEMO] ..." (e-mails demo.<nome>@scitecjr.com).');
  } finally {
    await db.$disconnect();
    const { prisma } = await import('@/lib/prisma');
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
