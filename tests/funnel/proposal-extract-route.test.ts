/** POST /api/cards/[id]/attachment/extract: permissão, fase, falhas da IA sem erro técnico e nenhuma gravação de campos. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  actor: 'neg',
  phaseName: 'Proposta',
  hasPdf: true,
  ai: { mode: 'ok' as 'ok' | 'nokey' | 'error' | 'quota' },
  units: [{ code: 'DESIGN', name: 'Design e Concepção' }],
  writes: [] as string[],
  reserved: 0,
}));

vi.mock('server-only', () => ({}));
// A hierarquia (withUnitOrg) tem cobertura própria em tests/access/coverage-existing-areas-cards.test.ts;
// aqui o helper é repassado sem consultar tabelas organizacionais, que este Prisma simulado não tem.
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  withUnitOrg: async (actor: unknown) => actor,
}));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: world.actor } }) }));
const PEOPLE: Record<string, any> = {
  neg: { id: 'neg', name: 'Ana', email: 'a@x', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [] },
  gente: { id: 'gente', name: 'Gil', email: 'g@x', status: 'ATIVO', globalRole: null, departmentCode: 'GENTE', departmentRole: 'ASSESSOR', sectors: [] },
};
vi.mock('@/lib/users', () => ({ findUserDTO: async (id: string) => PEOPLE[id] ?? null }));
vi.mock('@/lib/prisma', () => {
  const prisma: any = {
    card: {
      findUnique: async ({ where }: any) =>
        where.id === 'c1'
          ? { id: 'c1', phase: { name: world.phaseName, stageType: world.phaseName === 'Diagnóstico' ? 'RD' : 'RP', pipeId: 'p1', pipe: { unit: { code: 'NEGOCIOS' } } } }
          : null,
    },
    cardDocumentAttachment: { findFirst: async () => (world.hasPdf ? { data: Buffer.from('%PDF-1.7 x') } : null) },
    unit: { findMany: async () => world.units },
    cardFieldValue: { upsert: async () => { world.writes.push('value'); } },
    phase: {
      findMany: async () => [
        { name: 'Diagnóstico', fields: [{ id: 'd1', name: 'client_need' }] },
        // funil antigo: "presentation_date" é o equivalente da data de envio; sem campo de observações
        { name: 'Proposta', stageType: 'RP', fields: [{ id: 'f-valor', name: 'proposal_value' }, { id: 'f-escopo', name: 'proposal_scope' }, { id: 'f-envio', name: 'presentation_date' }] },
      ],
    },
  };
  return { prisma };
});
vi.mock('@/lib/leads/deps', () => ({
  getProposalAiDeps: () => ({
    client:
      world.ai.mode === 'nokey'
        ? null
        : {
            generate: async () => '',
            generateFromPdf: async () => {
              if (world.ai.mode === 'error') throw new Error('HTTP 500 chave=SEGREDO');
              return JSON.stringify({ valorProposto: 4200, escopo: 'App mobile', validadeData: null, validadeTexto: '15 dias', dataEnvio: null, observacoes: null, unidadesPlano: [{ nome: 'Design', ordem: 1, evidencia: 'A etapa de design da página começa primeiro.' }, { nome: 'Unidade inexistente', ordem: 2, evidencia: 'A etapa da unidade inexistente.' }] });
            },
          },
    usage: { reserve: async () => { world.reserved++; return world.ai.mode !== 'quota'; }, count: async () => 0 },
    limit: 10,
    now: () => new Date('2026-09-29T00:00:00Z'),
  }),
}));

const call = async (id = 'c1') => {
  const { POST } = await import('@/app/api/cards/[id]/attachment/extract/route');
  const res = await POST(new Request('http://x', { method: 'POST' }), { params: { id } });
  return { status: res.status, body: (await res.json()) as any };
};

beforeEach(() => {
  world.actor = 'neg';
  world.phaseName = 'Proposta';
  world.hasPdf = true;
  world.ai.mode = 'ok';
  world.units = [{ code: 'DESIGN', name: 'Design e Concepção' }];
  world.writes = [];
  world.reserved = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('POST /api/cards/[id]/attachment/extract', () => {
  it('sugere valores mapeados aos campos do funil (inclusive equivalentes) e não grava nada', async () => {
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ok');
    const byKey = Object.fromEntries(r.body.suggestions.map((s: any) => [s.key, s]));
    expect(byKey.valor).toMatchObject({ fieldId: 'f-valor', value: '4200', status: 'FOUND' });
    expect(byKey.escopo.value).toBe('App mobile');
    expect(byKey.envio).toMatchObject({ fieldId: 'f-envio', value: null, status: 'NOT_FOUND' }); // não explícita: em branco
    expect(byKey.validade).toBeUndefined(); // o funil não tem esse campo
    expect(r.body.validityHint).toBe('15 dias');
    expect(r.body.planSuggestions).toEqual([{ unitCode: 'DESIGN', unitName: 'Design e Concepção', order: 1, evidence: 'A etapa de design da página começa primeiro.' }]);
    expect(world.writes).toEqual([]);
    expect(world.reserved).toBe(1);
  });

  it('sem chave, com erro ou sem cota: 200 com mensagem em português, sem detalhe técnico', async () => {
    for (const mode of ['nokey', 'error', 'quota'] as const) {
      world.ai.mode = mode;
      const r = await call();
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('unavailable');
      expect(r.body.message).toMatch(/preencha os campos manualmente/i);
      expect(JSON.stringify(r.body)).not.toMatch(/SEGREDO|HTTP 500/);
    }
  });

  it('exige permissão de edição da unidade (403), card existente (404), fase Proposta (400) e PDF anexado (404)', async () => {
    world.actor = 'gente';
    expect((await call()).status).toBe(403);
    world.actor = 'neg';
    expect((await call('nao-existe')).status).toBe(404);
    world.phaseName = 'Diagnóstico';
    expect((await call()).status).toBe(400);
    world.phaseName = 'Proposta';
    world.hasPdf = false;
    expect((await call()).status).toBe(404);
    expect(world.reserved).toBe(0); // nenhuma chamada à IA nesses casos
  });
});
