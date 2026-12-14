/** POST /api/cards/[id]/attachment/extract: permissão, fase, falhas da IA sem erro técnico e nenhuma gravação de campos. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  actor: 'neg',
  phaseName: 'Proposta',
  /** Quando definido, substitui o tipo derivado do nome (D-70). */
  stageType: null as string | null,
  unitCode: 'NEGOCIOS',
  hasPdf: true,
  ai: { mode: 'ok' as 'ok' | 'nokey' | 'error' | 'quota' },
  units: [{ code: 'DESIGN', name: 'Design e Concepção' }],
  writes: [] as string[],
  activities: [] as any[],
  updates: [] as any[],
  failUpdate: false,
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
  midias: { id: 'midias', name: 'Mia', email: 'm@x', status: 'ATIVO', globalRole: null, departmentCode: 'MIDIAS', departmentRole: 'ASSESSOR', sectors: [] },
  gente: { id: 'gente', name: 'Gil', email: 'g@x', status: 'ATIVO', globalRole: null, departmentCode: 'GENTE', departmentRole: 'ASSESSOR', sectors: [] },
};
vi.mock('@/lib/users', () => ({ findUserDTO: async (id: string) => PEOPLE[id] ?? null }));
vi.mock('@/lib/prisma', () => {
  const prisma: any = {
    card: {
      findUnique: async ({ where }: any) =>
        where.id === 'c1'
          ? { id: 'c1', phase: { name: world.phaseName, stageType: world.stageType ?? (world.phaseName === 'Diagnóstico' ? 'RD' : 'RP'), pipeId: 'p1', pipe: { unit: { code: world.unitCode } } } }
          : null,
    },
    cardDocumentAttachment: { findFirst: async () => (world.hasPdf ? { data: Buffer.from('%PDF-1.7 x'), version: 3 } : null) },
    unit: { findMany: async () => world.units },
    cardActivity: {
      create: async ({ data }: any) => { world.activities.push(data); return { id: `act${world.activities.length}` }; },
      update: async ({ where, data }: any) => { if (world.failUpdate) throw new Error('db down'); world.updates.push({ where, data }); return {}; },
    },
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
  world.activities = [];
  world.updates = [];
  world.failUpdate = false;
  world.stageType = null;
  world.unitCode = 'NEGOCIOS';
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

  it('registra a solicitação em CardActivity com o autor da sessão, a versão lida e sem o conteúdo do PDF (R8.11)', async () => {
    await call();
    expect(world.activities).toHaveLength(1);
    expect(world.activities[0]).toMatchObject({ cardId: 'c1', userId: 'neg', type: 'COMMENT' });
    expect(JSON.parse(world.activities[0].metadata)).toEqual({ action: 'PROPOSAL_EXTRACTION_REQUESTED', purpose: 'PROPOSTA', version: 3 });
    expect(JSON.stringify(world.activities[0])).not.toMatch(/%PDF|App mobile|4200/);
  });

  it('com a IA indisponível a solicitação também fica registrada (a cota foi tentada)', async () => {
    world.ai.mode = 'quota';
    await call();
    expect(world.activities).toHaveLength(1);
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
    expect(world.activities).toEqual([]); // e nenhuma atividade de solicitação
  });
  // D-70: a leitura por IA só vale em Etapa classificada como RP; a recusa vem antes da cota e da atividade.
  it('Etapa NAO_CLASSIFICADA chamada "Proposta" não é elegível: 422 STAGE_NOT_CLASSIFIED_RP, sem cota e sem atividade', async () => {
    world.stageType = 'NAO_CLASSIFICADA';
    world.phaseName = 'Proposta';
    const r = await call();
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('STAGE_NOT_CLASSIFIED_RP');
    expect(r.body.canClassify).toBe(true);
    expect(r.body.error).toMatch(/classificada como Reunião de Proposta \(RP\).*Classifique a etapa no funil/);
    expect(world.reserved).toBe(0);
    expect(world.activities).toEqual([]);
    expect(world.updates).toEqual([]);
    expect(world.writes).toEqual([]);
  });

  it('em funil que não é de vendas ninguém classifica: a mesma recusa devolve canClassify false e orienta a pedir a quem gerencia', async () => {
    world.stageType = 'NAO_CLASSIFICADA';
    world.unitCode = 'MIDIAS';
    world.actor = 'midias';
    const r = await call();
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: 'STAGE_NOT_CLASSIFIED_RP', canClassify: false });
    expect(r.body.error).toMatch(/Peça a quem gerencia o funil de vendas/);
  });

  it.each(['OUTRA', 'GANHO', 'PERDIDO', 'RD', 'REUNIAO_MARCADA'])('Etapa classificada como %s é recusada sem cota e sem atividade', async (type) => {
    world.stageType = type;
    const r = await call();
    expect(r.status).toBe(400);
    expect(world.reserved).toBe(0);
    expect(world.activities).toEqual([]);
  });

  it('Etapa classificada como RP é aceita, qualquer que seja o nome', async () => {
    world.stageType = 'RP';
    world.phaseName = 'Qualquer nome';
    const r = await call();
    expect(r.status).toBe(200);
    expect(world.reserved).toBe(1);
    expect(world.activities).toHaveLength(1);
  });

  // D-72: a origem das unidades sugeridas fica registrada na atividade da solicitação e volta como suggestionRef.
  it('grava na atividade da solicitação as unidades sugeridas (sem conteúdo do PDF) e devolve suggestionRef', async () => {
    const r = await call();
    expect(r.body.suggestionRef).toBe('act1');
    expect(world.updates).toHaveLength(1);
    expect(world.updates[0].where).toEqual({ id: 'act1' });
    const metadata = JSON.parse(world.updates[0].data.metadata);
    expect(metadata).toEqual({ action: 'PROPOSAL_EXTRACTION_REQUESTED', purpose: 'PROPOSTA', version: 3, planSuggestions: [{ unitCode: 'DESIGN', order: 1 }] });
    expect(world.updates[0].data.metadata).not.toMatch(/A etapa de design|%PDF|App mobile|4200/); // nem evidência nem conteúdo
  });

  it('se não for possível gravar as unidades sugeridas, a extração segue sem suggestionRef (falha segura)', async () => {
    world.failUpdate = true;
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ok');
    expect(r.body.suggestionRef).toBeNull();
  });

  it('IA indisponível não devolve suggestionRef nem altera a atividade', async () => {
    world.ai.mode = 'nokey';
    const r = await call();
    expect(r.body.suggestionRef).toBeUndefined();
    expect(world.updates).toEqual([]);
  });
});
