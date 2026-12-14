/**
 * Spec fluxo-comercial R3.11 / R4.1 (tarefa 7.12): POST /api/cards recusa criação direta em Etapa GANHO,
 * mantém a criação em etapas anteriores e na RP; a conversão de lead cria o Card na primeira fase do funil.
 * Offline: sessão, usuário e Prisma simulados; a hierarquia (withUnitOrg) tem cobertura própria em tests/access.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  session: 'u1' as string | null,
  user: { departmentCode: 'NEGOCIOS' as string | null, departmentRole: 'ASSESSOR' as string | null },
  orgDown: false,
  phases: [] as any[],
  writes: [] as string[],
  created: [] as any[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...real,
    withUnitOrg: async (actor: unknown) => {
      if (world.orgDown) throw new (await import('@/lib/org/errors')).OrgUnavailableError();
      return actor;
    },
  };
});
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', () => ({
  findUserDTO: async () => ({
    id: 'u1', name: 'Ana', email: 'a@scitecjr.com', status: 'ATIVO', globalRole: null,
    departmentCode: world.user.departmentCode, departmentRole: world.user.departmentRole, sectors: [],
  }),
}));
vi.mock('@/lib/prisma', () => {
  const phase = (id: string) => world.phases.find((p) => p.id === id) ?? null;
  const prisma: any = {
    phase: {
      findUnique: async ({ where }: any) => {
        const p = phase(where.id);
        return p ? { ...p, pipe: { unit: { code: 'NEGOCIOS' } } } : null;
      },
    },
    user: { findUnique: async () => ({ status: 'ATIVO' }) },
    prospectLead: {
      findUnique: async () => ({ id: 'l1', companyName: 'Acme', status: 'RAW', assignedTo: 'u1', actionPlan: 'x', notes: null, segment: null, contactName: null, contactInfo: null }),
      update: async () => { world.writes.push('lead.update'); return {}; },
    },
    pipe: {
      findFirst: async () => ({ id: 'pipe1', phases: world.phases.map((p) => ({ ...p, fields: p.fields ?? [] })) }),
    },
    card: {
      findFirst: async () => null,
      create: async ({ data }: any) => {
        world.writes.push('card.create');
        world.created.push(data);
        return { id: 'c1', ...data, phaseId: data.phaseId, pipeId: 'pipe1' };
      },
      findUnique: async () => ({ id: 'c1' }),
    },
  };
  return { prisma };
});
vi.mock('@/lib/cards', () => ({
  cardFullInclude: {},
  upsertCardFieldValues: async () => { world.writes.push('values'); return []; },
}));

const PHASES = [
  { id: 'reu', name: 'Reunião marcada', order: 0, stageType: 'REUNIAO_MARCADA', isFinal: false, pipeId: 'pipe1' },
  { id: 'rd', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false, pipeId: 'pipe1' },
  { id: 'rp', name: 'Proposta', order: 2, stageType: 'RP', isFinal: false, pipeId: 'pipe1' },
  { id: 'won', name: 'Fechado/Ganho', order: 3, stageType: 'GANHO', isFinal: true, pipeId: 'pipe1' },
  { id: 'lost', name: 'Perdido', order: 4, stageType: 'PERDIDO', isFinal: true, pipeId: 'pipe1' },
];

async function criar(phaseId: string) {
  const { POST } = await import('@/app/api/cards/route');
  const res = await POST(
    new Request('http://x/api/cards', { method: 'POST', body: JSON.stringify({ title: 'Novo', phaseId, fieldValues: { f1: 'a' } }) }),
    { params: {} },
  );
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(() => {
  world.session = 'u1';
  world.user = { departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR' };
  world.orgDown = false;
  world.phases = JSON.parse(JSON.stringify(PHASES));
  world.writes = [];
  world.created = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('POST /api/cards: criação direta em GANHO', () => {
  it('recusa com 422, mensagem em português e nenhuma escrita', async () => {
    const r = await criar('won');
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/diretamente na etapa de ganho/);
    expect(world.writes).toEqual([]);
  });

  it.each(['reu', 'rd', 'lost'])('continua criando em fase válida (%s) com 201', async (id) => {
    const r = await criar(id);
    expect(r.status).toBe(201);
    expect(world.created[0]).toMatchObject({ phaseId: id, createdDirectlyInRp: false });
  });

  it('continua criando direto na RP e marca createdDirectlyInRp', async () => {
    const r = await criar('rp');
    expect(r.status).toBe(201);
    expect(world.created[0]).toMatchObject({ phaseId: 'rp', createdDirectlyInRp: true });
  });

  it('não depende do nome: etapa legada NAO_CLASSIFICADA chamada "Ganho" não é tratada como GANHO (a Spec só define o tipo GANHO)', async () => {
    world.phases.push({ id: 'old', name: 'Ganho', order: 5, stageType: 'NAO_CLASSIFICADA', isFinal: true, pipeId: 'pipe1' });
    expect((await criar('old')).status).toBe(201);
  });

  it('401 sem sessão, 403 fora da unidade e 503 com a hierarquia indisponível, sem escrita', async () => {
    world.session = null;
    expect((await criar('won')).status).toBe(401);
    world.session = 'u1';
    world.user = { departmentCode: 'GENTE', departmentRole: 'ASSESSOR' };
    expect((await criar('won')).status).toBe(403);
    world.user = { departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR' };
    world.orgDown = true;
    expect((await criar('won')).status).toBe(503);
    expect(world.writes).toEqual([]);
  });

  it('fase inexistente continua 404', async () => {
    expect((await criar('nada')).status).toBe(404);
  });
});

describe('POST /api/tools/leads/[id]/convert: destino', () => {
  it('cria o Card na primeira fase do funil de vendas (nunca em GANHO) e não escolhe fase pelo cliente', async () => {
    const { POST } = await import('@/app/api/tools/leads/[id]/convert/route');
    const res = await POST(
      new Request('http://x', { method: 'POST', body: JSON.stringify({ phaseId: 'won', meetingDate: '2030-01-02' }) }),
      { params: { id: 'l1' } },
    );
    expect(res.status).toBe(200);
    expect(world.created[0]).toMatchObject({ phaseId: 'reu', createdDirectlyInRp: false });
    expect(world.writes).toEqual(['card.create', 'lead.update']);
  });

  // PT-2 (tarefa 7.12; L-6 aprovada): a conversão grava meeting_date, não grava meeting_time e não cria CardMeeting.
  it('grava company_name, meeting_date e contact_person; não grava meeting_time nem cria CardMeeting', async () => {
    world.phases[0].fields = [
      { id: 'fc', name: 'company_name' },
      { id: 'fd', name: 'meeting_date' },
      { id: 'ft', name: 'meeting_time' },
      { id: 'fp', name: 'contact_person' },
    ];
    const { POST } = await import('@/app/api/tools/leads/[id]/convert/route');
    const res = await POST(
      new Request('http://x', { method: 'POST', body: JSON.stringify({ meetingDate: '2030-01-02', meetingTime: '14:30' }) }),
      { params: { id: 'l1' } },
    );
    expect(res.status).toBe(200);
    const data = world.created[0];
    expect(data.values.create).toEqual([
      { fieldId: 'fc', value: 'Acme' },
      { fieldId: 'fd', value: '2030-01-02' },
      { fieldId: 'fp', value: 'Decisor a qualificar' },
    ]);
    expect(data.values.create.some((v: any) => v.fieldId === 'ft')).toBe(false);
    expect(data).not.toHaveProperty('meetings');
    expect(data).not.toHaveProperty('cardMeetings');
  });
});
