/** Etapas do funil de vendas: campos padrão, janela de movimentação (simulação), conclusão e PDF obrigatório. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SALES_TEMPLATE, missingTemplateFields } from '@/lib/funnel-template';
import { computeTransition, phaseKind, type FlowPhase } from '@/lib/funnel-gate';

// Tarefa 3.11: o funil continua SEM classificação (NAO_CLASSIFICADA): os casos abaixo são a prova de compatibilidade
// (R1.3) de que o gate por nome segue igual. O funil classificado e a criação direta na RP vêm mais abaixo.
const PHASES: FlowPhase[] = SALES_TEMPLATE.map((t, i) => ({
  id: `p${i}`,
  name: t.name,
  order: i,
  isFinal: t.isFinal,
  stageType: 'NAO_CLASSIFICADA' as const,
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

  it('sem campo stageType (chamador antigo) o resultado é o mesmo de NAO_CLASSIFICADA', () => {
    const untyped = PHASES.map(({ stageType: _ignored, ...rest }) => rest);
    for (const from of PHASES.keys()) {
      for (const to of PHASES.keys()) {
        const values = { ...fill(PROP), ...fill(GANHO) };
        const typed = computeTransition({ phases: PHASES, source: PHASES[from], target: PHASES[to], values, hasAttachment: false });
        const old = computeTransition({ phases: untyped, source: untyped[from], target: untyped[to], values, hasAttachment: false });
        expect(old).toEqual(typed);
      }
    }
  });

  it('NAO_CLASSIFICADA não usa os fatos comerciais (reunião, plano, valor original): só o modelo antigo', () => {
    const withFacts = computeTransition({
      phases: PHASES, source: PROP, target: GANHO, values: { ...fill(PROP), ...fill(GANHO) }, hasAttachment: true,
      facts: { fieldValues: {}, hasProposalPdf: false, confirmedPlan: false, originalProposalValue: null, finalNegotiatedValue: null, createdDirectlyInRp: true, meetings: [], gainCurrent: false, legacyWon: false },
    });
    expect(withFacts.ready).toBe(true);
    expect(withFacts.missingFields).toEqual([]);
    expect(withFacts.attachment).toEqual({ required: true, present: true });
  });
});

// ───────────── funil classificado: o mesmo modelo, agora por Tipo_de_Etapa ─────────────
describe('computeTransition em funil classificado, incluindo Card criado direto na RP', () => {
  const CLASSIFIED: FlowPhase[] = PHASES.map((p, i) => ({ ...p, stageType: SALES_TEMPLATE[i].stageType }));
  const [cReu, cDiag, cProp, cGanho] = CLASSIFIED;
  const when = '2026-12-01T13:00:00.000Z';
  const meeting = (type: 'RD' | 'RP', heldAt: string | null = when, hasDocument = false) => ({ type, scheduledAt: when, heldAt, hasDocument });
  const facts = (over: Record<string, unknown> = {}) => ({
    fieldValues: {}, hasProposalPdf: true, confirmedPlan: true, originalProposalValue: '1000.00', finalNegotiatedValue: '900.00',
    createdDirectlyInRp: false, meetings: [meeting('RP')], gainCurrent: false, legacyWon: false, ...over,
  });
  const run = (s: FlowPhase, t: FlowPhase, values: Record<string, string>, f: ReturnType<typeof facts>) =>
    computeTransition({ phases: CLASSIFIED, source: s, target: t, values, hasAttachment: false, facts: f });
  const closingValues = { ...fill(CLASSIFIED[2]), ...fill(CLASSIFIED[3]) };
  const diagnosisField = 'diagnostico.diagnostic_conclusions';

  it('o modelo classificado usa os mesmos campos obrigatórios, mas as exigências comerciais vêm dos fatos', () => {
    expect(CLASSIFIED.map((p) => p.stageType)).toEqual(['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO']);
    const regular = run(cProp, cGanho, closingValues, facts()); // Card que passou pela RD: nada a mais
    expect(regular.missingFields).toEqual([]);
    expect(regular.ready).toBe(true);
    // sem PDF nos fatos o gate recusa, mesmo com todos os campos preenchidos
    expect(run(cProp, cGanho, closingValues, facts({ hasProposalPdf: false })).missingFields.map((f) => f.name)).toEqual(['proposal-pdf']);
  });

  it('Card criado direto na RP: diagnóstico e reunião RD realizada passam a ser exigidos na saída da RP', () => {
    const direct = facts({ createdDirectlyInRp: true });
    const blocked = run(cProp, cGanho, closingValues, direct);
    expect(blocked.missingFields.map((f) => f.name)).toEqual(['rd-held']);
    expect(blocked.diagnostic).toMatchObject({ applies: true, satisfied: false, phase: { id: cDiag.id } });
    expect(blocked.ready).toBe(false);
    expect(blocked.diagnostic.progressFields.map((f) => f.name)).toContain('diagnostic_conclusions');

    const withMeetingOnly = run(cProp, cGanho, closingValues, facts({ createdDirectlyInRp: true, meetings: [meeting('RP'), meeting('RD')] }));
    expect(withMeetingOnly.missingFields).toEqual([]);
    expect(withMeetingOnly.diagnostic.satisfied).toBe(false);
    expect(withMeetingOnly.ready).toBe(false);

    const done = run(cProp, cGanho, { ...closingValues, [diagnosisField]: 'Conclusão do diagnóstico' }, facts({ createdDirectlyInRp: true, meetings: [meeting('RP'), meeting('RD')] }));
    expect(done.ready).toBe(true);
  });

  it('o documento do diagnóstico de reunião RD substitui o texto na saída da RP do Card criado direto', () => {
    const done = run(cProp, cGanho, closingValues, facts({ createdDirectlyInRp: true, meetings: [meeting('RP'), meeting('RD', when, true)] }));
    expect(done.diagnostic).toMatchObject({ applies: true, satisfied: true });
    expect(done.ready).toBe(true);
  });

  it('Card que passou pela RD: a exigência de diagnóstico está na saída da RD, não na da RP', () => {
    const withoutConclusion = { ...fill(cDiag), [diagnosisField]: '' };
    const rdExit = run(cDiag, cProp, withoutConclusion, facts({ meetings: [meeting('RD')] }));
    expect(rdExit.diagnostic).toMatchObject({ applies: true, satisfied: false });
    expect(rdExit.ready).toBe(false); // faltam as conclusões (o campo é obrigatório e o diagnóstico está vazio)
    expect(run(cDiag, cProp, { ...fill(cDiag), [diagnosisField]: 'ok' }, facts({ meetings: [meeting('RD')] })).ready).toBe(true);
    expect(run(cProp, cGanho, closingValues, facts({ meetings: [meeting('RP')], fieldValues: {} })).diagnostic.applies).toBe(false);
  });

  it('Reunião marcada → Diagnóstico usa a reunião registrada, não mais meeting_date/meeting_time', () => {
    const r = run(cReu, cDiag, { ...fill(cReu), 'reuniao.meeting_date': '', 'reuniao.meeting_time': '' }, facts({ meetings: [meeting('RD', null)] }));
    expect(r.fields.map((f) => f.name)).not.toContain('meeting_date');
    expect(r.fields.map((f) => f.name)).not.toContain('meeting_time');
    expect(r.missingFields.map((f) => f.name)).toEqual([]);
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
      findUnique: async () => ({ id: 'c1', title: 't', order: 0, phaseId: world.phaseId, phase: { ...byId(world.phaseId), pipeId: 'pipe1', pipe: { unit: { code: 'NEGOCIOS' } } }, values: world.values, meetings: [], documentAttachments: world.attachment ? [{ id: 'doc1', version: 1 }] : [], projectPlan: null, commercialEvents: [], projects: [], activities: [] }),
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
