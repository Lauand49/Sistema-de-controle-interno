/** Etapas do funil de vendas: campos padrão, janela de movimentação (simulação), conclusão e PDF obrigatório. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SALES_TEMPLATE, missingTemplateFields } from '@/lib/funnel-template';
import { computeTransition, phaseKind, type FlowPhase } from '@/lib/funnel-gate';

const PHASES: FlowPhase[] = SALES_TEMPLATE.map((t, i) => ({
  id: `p${i}`,
  name: t.name,
  order: i,
  isFinal: t.isFinal,
  fields: t.fields.map((f, j) => ({ id: `${t.kind}.${f.name}`, name: f.name, label: f.label, type: f.type, options: null, required: f.required })),
}));
const [REU, DIAG, PROP, GANHO, PERD] = PHASES;
const fill = (...phases: FlowPhase[]) =>
  Object.fromEntries(phases.flatMap((p) => p.fields.filter((f) => f.required).map((f) => [f.id, 'ok'])));

describe('modelo do funil de vendas', () => {
  it('cada etapa tem os campos pedidos, obrigatórios ou não', () => {
    const req = (p: FlowPhase) => p.fields.filter((f) => f.required).map((f) => f.name);
    expect(req(REU)).toEqual(['meeting_date', 'meeting_time', 'meeting_participants', 'meeting_objective', 'meeting_result']);
    expect(req(DIAG)).toEqual(['client_need', 'identified_problem', 'preliminary_scope', 'recommended_solution', 'diagnostic_conclusions']);
    expect(req(PROP)).toEqual(['proposal_value', 'proposal_scope', 'proposal_validity', 'proposal_sent_date']);
    expect(PROP.fields.find((f) => f.name === 'proposal_notes')!.required).toBe(false);
    expect(req(GANHO)).toEqual(['final_value', 'closing_date', 'decision_maker']);
    expect(GANHO.fields.find((f) => f.name === 'closing_notes')!.required).toBe(false);
    expect(req(PERD)).toEqual(['loss_reason']);
    expect(PERD.fields.map((f) => f.name)).toEqual(['loss_reason', 'chosen_competitor', 'loss_notes']);
  });

  it('só usa tipos suportados', () => {
    const ok = new Set(['TEXT', 'NUMBER', 'CURRENCY', 'DATE', 'SELECT', 'TEXTAREA']);
    for (const t of SALES_TEMPLATE) for (const f of t.fields) expect(ok.has(f.type)).toBe(true);
  });

  it('não duplica campos equivalentes de funis existentes (aliases) e é idempotente', () => {
    const seedLike = [
      { id: 'a', name: 'Reunião marcada', fields: [{ name: 'company_name' }, { name: 'meeting_date' }, { name: 'contact_person' }] },
      { id: 'b', name: 'Diagnóstico', fields: [{ name: 'preliminary_scope' }, { name: 'main_pain' }, { name: 'budget' }] },
      { id: 'c', name: 'Proposta', fields: [{ name: 'proposal_value' }, { name: 'presentation_date' }] },
      { id: 'd', name: 'Fechado/Ganho', fields: [{ name: 'contract_signed_date' }, { name: 'final_value' }, { name: 'project_manager' }] },
      { id: 'e', name: 'Perdido', fields: [] },
    ];
    const missing = missingTemplateFields(seedLike).map((m) => m.field.name);
    expect(missing).not.toContain('meeting_date');
    expect(missing).not.toContain('identified_problem'); // main_pain equivale
    expect(missing).not.toContain('proposal_sent_date'); // presentation_date equivale
    expect(missing).not.toContain('closing_date'); // contract_signed_date equivale
    expect(missing).toContain('meeting_participants');
    expect(missing).toContain('decision_maker');
    expect(missing).toContain('loss_reason');
    const applied = seedLike.map((p) => ({ ...p, fields: [...p.fields, ...missingTemplateFields([p]).map((m) => ({ name: m.field.name }))] }));
    expect(missingTemplateFields(applied)).toEqual([]);
  });
});

describe('computeTransition', () => {
  const run = (s: FlowPhase, t: FlowPhase, values: Record<string, string> = {}, hasAttachment = false) =>
    computeTransition({ phases: PHASES, source: s, target: t, values, hasAttachment });

  it('Reunião → Diagnóstico exige TODOS os obrigatórios da reunião (inclui a data) e lista os opcionais', () => {
    const r = run(REU, DIAG);
    expect(r.missingFields.map((f) => f.name)).toEqual(['meeting_date', 'meeting_time', 'meeting_participants', 'meeting_objective', 'meeting_result']);
    expect(r.optionalFields.map((f) => f.name)).toEqual(['company_name']);
    expect(r.ready).toBe(false);
    expect(run(REU, DIAG, fill(REU)).ready).toBe(true);
  });

  it('Proposta → Ganho: campos da proposta + conclusão + PDF obrigatório', () => {
    const base = { ...fill(PROP), ...fill(GANHO) };
    const semPdf = run(PROP, GANHO, base, false);
    expect(semPdf.attachment).toEqual({ required: true, present: false });
    expect(semPdf.ready).toBe(false);
    expect(semPdf.isConclusion).toBe(true);
    expect(run(PROP, GANHO, base, true).ready).toBe(true);
    expect(run(PROP, GANHO, fill(PROP), true).missingFields.map((f) => f.name)).toEqual(['final_value', 'closing_date', 'decision_maker']);
  });

  it('pular etapas soma as exigências de todas elas (e o PDF) — sem atalho', () => {
    const r = run(REU, GANHO);
    expect(r.attachment.required).toBe(true);
    expect(r.requiredFields.length).toBe(
      REU.fields.filter((f) => f.required).length + DIAG.fields.length + PROP.fields.filter((f) => f.required).length + 3,
    );
  });

  it('Perdido: só motivo é obrigatório; concorrente e observações são opcionais; não exige PDF nem Diagnóstico', () => {
    const r = run(DIAG, PERD);
    expect(r.requiredFields.map((f) => f.name)).toEqual(['loss_reason']);
    expect(r.optionalFields.map((f) => f.name)).toEqual(['chosen_competitor', 'loss_notes']);
    expect(r.attachment.required).toBe(false);
    expect(r.diagnostic.applies).toBe(false);
    expect(r.isConclusion).toBe(true);
    expect(run(DIAG, PERD, { 'perdido.loss_reason': 'Preço' }).ready).toBe(true);
  });

  it('mover para trás e reordenar não exigem nada', () => {
    expect(run(PROP, DIAG)).toMatchObject({ direction: 'backward', ready: true, fields: [] });
    expect(run(DIAG, DIAG)).toMatchObject({ direction: 'same', ready: true });
  });

  it('classifica os nomes das etapas', () => {
    expect(PHASES.map((p) => phaseKind(p.name))).toEqual(['reuniao', 'diagnostico', 'proposta', 'ganho', 'perdido']);
  });
});

// ───────────── rota: simulação (dryRun) e bloqueio real ─────────────
const world = vi.hoisted(() => ({ phaseId: 'p2', values: [] as any[], attachment: false, writes: [] as string[], phases: [] as any[] }));
vi.mock('server-only', () => ({}));
// A hierarquia (withUnitOrg) tem cobertura própria em tests/access/coverage-existing-areas-cards.test.ts;
// aqui o helper é repassado sem consultar tabelas organizacionais, que este Prisma simulado não tem.
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/users', () => ({
  findUserDTO: async () => ({ id: 'u1', name: 'Ana', email: 'a@x', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [] }),
}));
vi.mock('@/lib/prisma', () => {
  const byId = (id: string) => world.phases.find((p) => p.id === id) ?? null;
  const prisma: any = {
    card: {
      findUnique: async () => ({ id: 'c1', title: 't', order: 0, phaseId: world.phaseId, phase: { ...byId(world.phaseId), pipeId: 'pipe1', pipe: { unit: { code: 'NEGOCIOS' } } }, values: world.values, meetings: [], documentAttachments: world.attachment ? [{ id: 'doc1' }] : [], projectPlan: null, commercialEvents: [], projects: [], activities: [] }),
      update: async ({ data }: any) => { world.writes.push(`update:${data.phaseId}`); return {}; },
    },
    phase: { findUnique: async ({ where }: any) => ({ ...byId(where.id), pipeId: 'pipe1' }), findMany: async () => world.phases.map((phase) => ({ ...phase, pipeId: 'pipe1' })) },
    field: { findMany: async ({ where }: any) => world.phases.flatMap((p) => p.fields).filter((f: any) => where.id.in.includes(f.id)) },
    cardFieldValue: { upsert: async () => { world.writes.push('value'); return {}; } },
    cardAttachment: { findUnique: async () => (world.attachment ? { id: 'a' } : null) },
    commercialEvent: { findMany: async () => [] },
    cardActivity: { create: async () => ({}) },
  };
  return { prisma };
});

async function mover(target: string, body: Record<string, unknown> = {}) {
  const { PATCH } = await import('@/app/api/cards/[id]/move/route');
  const res = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: target, ...body }) }), { params: { id: 'c1' } });
  return { status: res.status, body: (await res.json()) as any };
}
const allValues = () => Object.fromEntries([...PROP.fields, ...GANHO.fields].filter((f) => f.required).map((f) => [f.id, 'x']));

describe('PATCH /api/cards/[id]/move: janela de movimentação', () => {
  beforeEach(() => {
    world.phaseId = 'p2';
    world.values = [];
    world.attachment = false;
    world.writes = [];
    world.phases = JSON.parse(JSON.stringify(PHASES));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('dryRun devolve obrigatórios/opcionais/PDF sem gravar nada', async () => {
    const r = await mover('p3', { dryRun: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ dryRun: true, ready: false, isConclusion: true, attachment: { required: true, present: false } });
    expect(r.body.requiredFields.map((f: any) => f.name)).toContain('final_value');
    expect(r.body.optionalFields.map((f: any) => f.name)).toEqual(expect.arrayContaining(['proposal_notes', 'closing_notes']));
    expect(world.writes).toEqual([]);
  });

  it('Fechado/Ganho sem PDF é recusado (422) mesmo com todos os campos; com PDF avança e salva', async () => {
    const sem = await mover('p3', { fieldValues: allValues() });
    expect(sem.status).toBe(422);
    expect(sem.body.attachment).toEqual({ required: true, present: false });
    expect(sem.body.message).toMatch(/PDF da proposta/);
    expect(world.writes).toEqual([]);
    world.attachment = true;
    const com = await mover('p3', { fieldValues: allValues() });
    expect(com.status).toBe(200);
    expect(world.writes).toContain('update:p3');
    expect(world.writes).toContain('value');
  });

  it('campo de conclusão faltando é recusado com mensagem específica', async () => {
    world.attachment = true;
    const values = allValues();
    delete values['ganho.decision_maker'];
    const r = await mover('p3', { fieldValues: values });
    expect(r.status).toBe(422);
    expect(r.body.message).toMatch(/Responsável pela decisão/);
    expect(world.writes).toEqual([]);
  });

  it('Perdido: motivo obrigatório; com motivo move; concorrente/observações são opcionais', async () => {
    expect((await mover('p4')).status).toBe(422);
    const ok = await mover('p4', { fieldValues: { 'perdido.loss_reason': 'Escolheu concorrente' } });
    expect(ok.status).toBe(200);
  });

  it('não há atalho: Reunião → Fechado sem nada, ou só com PDF, é recusado', async () => {
    world.phaseId = 'p0';
    world.attachment = true;
    expect((await mover('p3')).status).toBe(422);
    expect((await mover('p2')).status).toBe(422);
    expect(world.writes).toEqual([]);
  });
});
