/**
 * Regra do Diagnóstico: sem progresso registrado o card não avança para Proposta (nem pula a fase).
 * Valida a função pura e a rota real de movimentação (sessão, usuários e Prisma simulados).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateDiagnosticGate, normalizePhaseName } from '@/lib/validations';

const F = (id: string, label: string, required = false) => ({ id, name: id, label, type: 'TEXTAREA', options: null, required });
const PHASES = [
  { id: 'p0', name: 'Reunião marcada', order: 0, isFinal: false, pipeId: 'pipe1', fields: [] as ReturnType<typeof F>[] },
  { id: 'p1', name: 'Diagnóstico', order: 1, isFinal: false, pipeId: 'pipe1', fields: [F('d1', 'Conclusões'), F('d2', 'Dor principal'), F('d3', 'Escopo', true)] },
  { id: 'p2', name: 'Proposta', order: 2, isFinal: false, pipeId: 'pipe1', fields: [] as ReturnType<typeof F>[] },
  { id: 'p3', name: 'Fechado/Ganho', order: 3, isFinal: true, pipeId: 'pipe1', fields: [] as ReturnType<typeof F>[] },
  { id: 'p4', name: 'Perdido', order: 4, isFinal: true, pipeId: 'pipe1', fields: [] as ReturnType<typeof F>[] },
];
const gate = (src: number, tgt: number, values: Record<string, string> = {}, phases = PHASES) =>
  evaluateDiagnosticGate({ phases, source: phases[src], target: phases[tgt], values });

describe('evaluateDiagnosticGate (função pura)', () => {
  it('normaliza nomes sem acento', () => {
    expect(normalizePhaseName('Diagnóstico')).toBe('diagnostico');
  });

  it('Diagnóstico → Proposta: exige ao menos um campo preenchido', () => {
    expect(gate(1, 2).applies).toBe(true);
    expect(gate(1, 2).satisfied).toBe(false);
    expect(gate(1, 2).reason).toBe('NONE_FILLED');
    expect(gate(1, 2, { d2: 'Cliente perde leads' }).satisfied).toBe(true);
    expect(gate(1, 2, { d2: '   ' }).satisfied).toBe(false); // só espaços não conta
  });

  it('vale para quem pula a fase e para fases finais; não vale para Perdido nem para trás', () => {
    expect(gate(0, 2).applies).toBe(true);
    expect(gate(1, 3).applies).toBe(true);
    expect(gate(1, 4).applies).toBe(false);
    expect(gate(2, 1).applies).toBe(false);
    expect(gate(0, 1).applies).toBe(false); // entrar no Diagnóstico não exige progresso nele
    expect(gate(2, 3).applies).toBe(false); // já passou do Diagnóstico
  });

  it('Diagnóstico sem campos: recusa com razão NO_FIELDS; funil sem Diagnóstico: regra não se aplica', () => {
    const semCampos = PHASES.map((p) => (p.id === 'p1' ? { ...p, fields: [] } : p));
    expect(gate(1, 2, {}, semCampos).reason).toBe('NO_FIELDS');
    const semDiag = PHASES.filter((p) => p.id !== 'p1');
    expect(evaluateDiagnosticGate({ phases: semDiag, source: semDiag[0], target: semDiag[1], values: {} }).applies).toBe(false);
  });

  it('devolve os campos obrigatórios do Diagnóstico para somar à fase de origem', () => {
    expect(gate(0, 2).requiredFields.map((f) => f.id)).toEqual(['d3']);
  });
});

// ───────────── rota real: PATCH /api/cards/[id]/move ─────────────
const world = vi.hoisted(() => ({
  values: [] as { fieldId: string; value: string | null }[],
  phaseId: 'p1',
  writes: [] as string[],
  phases: [] as any[],
  attachment: false,
  createdDirectlyInRp: false,
  meetings: [] as any[],
  hasProposalPdf: false,
}));
vi.mock('server-only', () => ({}));
// A hierarquia (withUnitOrg) tem cobertura própria em tests/access/coverage-existing-areas-cards.test.ts;
// aqui o helper é repassado sem consultar tabelas organizacionais, que este Prisma simulado não tem.
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/users', () => ({
  findUserDTO: async () => ({
    id: 'u1', name: 'Ana', email: 'a@scitecjr.com', status: 'ATIVO', globalRole: null,
    departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [],
  }),
}));
vi.mock('@/lib/prisma', () => {
  const byId = (id: string) => world.phases.find((p) => p.id === id) ?? null;
  const prisma: any = {
    card: {
      findUnique: async () => {
        const phase = byId(world.phaseId);
        return { id: 'c1', title: 't', order: 0, phaseId: world.phaseId, phase: { ...phase, pipe: { unit: { code: 'NEGOCIOS' } } }, values: world.values, activities: [], meetings: world.meetings, createdDirectlyInRp: world.createdDirectlyInRp, documentAttachments: world.hasProposalPdf ? [{ id: 'd1', version: 1 }] : [], projectPlan: null, commercialEvents: [] };
      },
      update: async ({ data }: any) => { world.writes.push(`card.update:${data.phaseId}`); return {}; },
    },
    phase: {
      findUnique: async ({ where }: any) => byId(where.id),
      findMany: async () => world.phases,
    },
    field: { findMany: async ({ where }: any) => world.phases.flatMap((p) => p.fields).filter((f: any) => where.id.in.includes(f.id)) },
    cardFieldValue: { upsert: async () => { world.writes.push('value.upsert'); return {}; } },
    cardAttachment: { findUnique: async () => (world.attachment ? { id: 'a1' } : null) },
    commercialEvent: { findMany: async () => [] },
    cardActivity: { create: async () => { world.writes.push('activity'); return {}; } },
  };
  return { prisma };
});

async function mover(target: string, fieldValues?: Record<string, string>) {
  const { PATCH } = await import('@/app/api/cards/[id]/move/route');
  const res = await PATCH(
    new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: target, ...(fieldValues ? { fieldValues } : {}) }) }),
    { params: { id: 'c1' } },
  );
  return { status: res.status, body: (await res.json()) as any };
}

describe('PATCH /api/cards/[id]/move com a regra do Diagnóstico', () => {
  beforeEach(() => {
    world.values = [];
    world.writes = [];
    world.phaseId = 'p1';
    world.phases = JSON.parse(JSON.stringify(PHASES));
    world.createdDirectlyInRp = false;
    world.meetings = [];
    world.hasProposalPdf = false;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('Diagnóstico → Proposta sem nada preenchido: 422, mensagem clara e nenhuma escrita', async () => {
    const r = await mover('p2');
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(r.body.diagnosticProgress).toMatchObject({ phaseName: 'Diagnóstico', satisfied: false, reason: 'NONE_FILLED' });
    expect(r.body.missingFields.map((f: any) => f.id)).toEqual(['d3']); // o obrigatório continua exigido
    expect(world.writes).toEqual([]);
  });

  it('campo obrigatório continua exigido mesmo com progresso em outro campo', async () => {
    const r = await mover('p2', { d1: 'Conclusão registrada' });
    expect(r.status).toBe(422);
    expect(r.body.missingFields.map((f: any) => f.id)).toEqual(['d3']);
    expect(r.body.diagnosticProgress.satisfied).toBe(true);
    expect(world.writes).toEqual([]);
  });

  it('com o obrigatório preenchido e progresso registrado: avança e grava os valores', async () => {
    const r = await mover('p2', { d3: 'Escopo X', d1: 'Conclusão' });
    expect(r.status).toBe(200);
    expect(world.writes).toContain('card.update:p2');
    expect(world.writes).toContain('value.upsert');
  });

  it('valor já salvo no card conta como progresso', async () => {
    world.values = [{ fieldId: 'd3', value: 'Escopo salvo' }, { fieldId: 'd2', value: 'Dor' }];
    expect((await mover('p2')).status).toBe(200);
  });

  it('não dá para contornar pulando a fase (Reunião → Proposta / Fechado) nem com valores só de espaços', async () => {
    world.phaseId = 'p0';
    expect((await mover('p2')).status).toBe(422);
    expect((await mover('p3')).status).toBe(422);
    world.phaseId = 'p1';
    expect((await mover('p3', { d3: '   ', d1: '  ' })).status).toBe(422);
    expect(world.writes).toEqual([]);
  });

  it('Diagnóstico sem campos configurados: recusa e diz o que fazer', async () => {
    world.phases = world.phases.map((p) => (p.id === 'p1' ? { ...p, fields: [] } : p));
    const r = await mover('p2');
    expect(r.status).toBe(422);
    expect(r.body.diagnosticProgress.reason).toBe('NO_FIELDS');
    expect(r.body.message).toMatch(/não tem campos configurados/);
  });

  it('Perdido e movimento para trás seguem livres', async () => {
    expect((await mover('p4')).status).toBe(200);
    world.phaseId = 'p2';
    expect((await mover('p1')).status).toBe(200);
  });
});

// ───────────── Card criado diretamente na RP (Spec fluxo comercial, R5.9 a R5.11) ─────────────
describe('Card criado diretamente na RP: a regra por nome não se aplica; a do tipo de Etapa exige o diagnóstico na saída da RP', () => {
  it('evaluateDiagnosticGate (por nome, legado) não se aplica a quem já está na Proposta: é por isso que a regra nova existe', () => {
    expect(gate(2, 3).applies).toBe(false);
    expect(gate(2, 3).satisfied).toBe(true);
    expect(gate(2, 4).applies).toBe(false);
  });

  const meeting = (type: 'RD' | 'RP', held = true, hasDocument = false) => ({
    type, scheduledAt: new Date('2026-12-01T13:00:00Z'), heldAt: held ? new Date('2026-12-01T13:00:00Z') : null, document: hasDocument ? { id: 'doc' } : null,
  });
  const classify = () => {
    const types: Record<string, string> = { p0: 'REUNIAO_MARCADA', p1: 'RD', p2: 'RP', p3: 'GANHO', p4: 'PERDIDO' };
    // Em Etapa classificada o Registro_do_Diagnostico é o campo padrão `diagnostic_conclusions` (R5.8), não "qualquer campo".
    world.phases = world.phases.map((p) => ({
      ...p,
      stageType: types[p.id],
      ...(p.id === 'p1' ? { fields: [...p.fields, F('diagnostic_conclusions', 'Conclusão do diagnóstico')] } : {}),
    }));
  };
  async function simular(target = 'p3') {
    const { PATCH } = await import('@/app/api/cards/[id]/move/route');
    const res = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: target, dryRun: true }) }), { params: { id: 'c1' } });
    return (await res.json()) as any;
  }
  const names = (body: any) => body.missingFields.map((f: any) => f.name);

  beforeEach(() => {
    world.values = [];
    world.writes = [];
    world.phaseId = 'p2'; // o Card nasceu na Proposta
    world.phases = JSON.parse(JSON.stringify(PHASES));
    world.createdDirectlyInRp = true;
    world.meetings = [];
    world.hasProposalPdf = true;
    classify();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('sem diagnóstico e sem reunião RD realizada, a saída da RP é recusada e a interface recebe o progresso do diagnóstico', async () => {
    world.meetings = [meeting('RP')];
    const body = await simular();
    expect(body.ready).toBe(false);
    expect(names(body)).toContain('rd-held');
    expect(body.diagnosticProgress).toMatchObject({ phaseId: 'p1', phaseName: 'Diagnóstico', satisfied: false, reason: 'NONE_FILLED' });
    expect(world.writes).toEqual([]);
  });

  it('com a reunião RD realizada e uma conclusão do diagnóstico, o diagnóstico fica atendido e não pede mais a RD', async () => {
    world.meetings = [meeting('RP'), meeting('RD')];
    world.values = [{ fieldId: 'diagnostic_conclusions', value: 'Cliente perde leads' }];
    const body = await simular();
    expect(body.diagnosticProgress).toMatchObject({ satisfied: true });
    expect(names(body)).not.toContain('rd-held');
  });

  it('o documento anexado a uma reunião RD substitui o texto do diagnóstico', async () => {
    world.meetings = [meeting('RP'), meeting('RD', true, true)];
    const body = await simular();
    expect(body.diagnosticProgress).toMatchObject({ satisfied: true });
    expect(names(body)).not.toContain('rd-held');
  });

  it('outro campo do Diagnóstico preenchido não basta em Etapa classificada (só o registro padrão ou o documento)', async () => {
    world.meetings = [meeting('RP'), meeting('RD')];
    world.values = [{ fieldId: 'd2', value: 'Dor principal preenchida' }];
    expect((await simular()).diagnosticProgress).toMatchObject({ satisfied: false });
  });

  it('texto só com espaços não é diagnóstico', async () => {
    world.meetings = [meeting('RP'), meeting('RD')];
    world.values = [{ fieldId: 'diagnostic_conclusions', value: '   ' }];
    expect((await simular()).diagnosticProgress).toMatchObject({ satisfied: false });
  });

  it('para PERDIDO e para trás a exigência não vale', async () => {
    world.meetings = [meeting('RP')];
    expect((await simular('p4')).diagnosticProgress).toBeNull();
    expect((await simular('p1')).diagnosticProgress).toBeNull();
  });

  it('o mesmo Card, se não nasceu na RP, não recebe a exigência de diagnóstico na saída da RP', async () => {
    world.createdDirectlyInRp = false;
    world.meetings = [meeting('RP')];
    const body = await simular();
    expect(body.diagnosticProgress).toBeNull();
    expect(names(body)).not.toContain('rd-held');
  });
});
