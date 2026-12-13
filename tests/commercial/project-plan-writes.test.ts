/**
 * Gravações reais do PATCH do plano (tarefa 7.5), com a rota e o repositório comerciais reais e o Prisma simulado:
 * origem `IA_SUGERIDO` só persiste quando a pessoa com o papel salva (D-43), confirmar grava `PLAN_CONFIRMED` com autor da
 * sessão (R9.7), qualquer salvamento sem `confirm` retira a confirmação (R9.8) e unidade inexistente é recusada.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], data: [] as any[], card: {} as Record<string, unknown>, activities: {} as Record<string, { cardId: string; type: string; metadata: string | null }> }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const UNIDADES = [{ id: 'u-design', code: 'DESIGN' }, { id: 'u-dados', code: 'DADOS' }];
const unidadeCompleta = (over: Record<string, unknown> = {}) => ({ unitCode: 'DESIGN', order: 1, plannedSize: 2, dueDate: '2027-06-30', ...over });
const patch = async (body: unknown) => {
  const { PATCH } = await import('@/app/api/cards/[id]/project-plan/route');
  const r = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), { params: { id: 'c1' } });
  return { status: r.status, body: (await r.json()) as any };
};
/** Atividade que a rota de extração grava (D-72): metadata só do servidor, com as unidades sugeridas. */
const extracao = (units: string[], over: Partial<{ cardId: string; type: string; metadata: string | null }> = {}) => ({
  cardId: 'c1', type: 'COMMENT', metadata: JSON.stringify({ action: 'PROPOSAL_EXTRACTION_REQUESTED', purpose: 'PROPOSTA', version: 1, planSuggestions: units.map((unitCode, index) => ({ unitCode, order: index + 1 })) }), ...over,
});
const fontes = () => dado('create').units.create.map((unit: any) => [unit.unitId, unit.source]);
const dado = (chave: string) => world.data.find((item) => item[chave])?.[chave];

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'dir';
  world.orgDown = false;
  world.writes = [];
  world.data = [];
  world.card = {};
  world.activities = {};
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world.own = {
    'card.findUnique': () => cardFixture({ updatedAt: new Date(), ...world.card }),
    // a mesma tabela é lida pela hierarquia (sem filtro de código) e pelo plano (com `code.in`)
    'unit.findMany': (args: any) => (args?.where?.code?.in ? UNIDADES.filter((unit) => args.where.code.in.includes(unit.code)) : world.fake.db.unit.findMany(args)),
    'cardActivity.findUnique': ({ where }: any) => world.activities[where.id] ?? null,
    'cardProjectPlan.create': ({ data }: any) => { world.writes.push('plan.create'); world.data.push({ create: data }); return {}; },
    'cardProjectPlan.update': ({ data }: any) => { world.writes.push('plan.update'); world.data.push({ update: data }); return {}; },
    'cardProjectPlanUnit.deleteMany': () => { world.writes.push('unit.deleteMany'); return { count: 1 }; },
    'commercialEvent.create': ({ data }: any) => { world.writes.push('event.create'); world.data.push({ event: data }); return {}; },
  };
});

describe('PATCH project-plan: persistência', () => {
  it('rascunho com unidade sugerida pela IA e comprovada pela extração do Card grava source IA_SUGERIDO, sem confirmar e sem evento; prazo e equipe podem ficar em branco', async () => {
    world.activities.ext1 = extracao(['DESIGN']);
    const r = await patch({ units: [{ unitCode: 'DESIGN', order: 1, source: 'IA_SUGERIDO' }, { unitCode: 'DADOS', order: 2 }], suggestionRef: 'ext1', confirm: false });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ confirmed: false, units: 0 });
    const plano = dado('create');
    expect(plano).toMatchObject({ cardId: 'c1', confirmed: false, confirmedAt: null, confirmedById: null, generalDueDate: null });
    expect(plano.units.create).toEqual([
      { unitId: 'u-design', order: 1, plannedSize: null, dueDate: null, source: 'IA_SUGERIDO' },
      { unitId: 'u-dados', order: 2, plannedSize: null, dueDate: null, source: 'MANUAL' },
    ]);
    expect(world.writes).toEqual(['plan.create']);
  });

  it('confirmar grava o plano confirmado pelo autor da sessão e o evento PLAN_CONFIRMED com a Etapa do Card', async () => {
    const r = await patch({ generalDueDate: '2027-07-15', units: [unidadeCompleta()], confirm: true });
    expect(r.status).toBe(200);
    expect(dado('create')).toMatchObject({ confirmed: true, confirmedById: 'dir' });
    expect(dado('create').confirmedAt).toBeInstanceOf(Date);
    expect(dado('event')).toMatchObject({ type: 'PLAN_CONFIRMED', actorId: 'dir', actorNameSnapshot: 'Pessoa dir', fromPhaseId: 'ph-rp', toPhaseId: 'ph-rp' });
  });

  it('salvar de novo um plano já confirmado sem `confirm` retira a confirmação e não cria evento (R9.8)', async () => {
    world.card = { projectPlan: { id: 'plan1', confirmed: true, units: [] } };
    const r = await patch({ generalDueDate: '2027-07-15', units: [unidadeCompleta()] });
    expect(r.status).toBe(200);
    expect(dado('update')).toMatchObject({ confirmed: false, confirmedAt: null, confirmedById: null });
    expect(world.writes).toEqual(['unit.deleteMany', 'plan.update']);
  });

  it('unidade que não existe → 400 UNIT_NOT_FOUND, nada é gravado e nenhuma sugestão da IA vira plano', async () => {
    const r = await patch({ units: [{ unitCode: 'INEXISTENTE', order: 1, source: 'IA_SUGERIDO' }], confirm: false });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('UNIT_NOT_FOUND');
    expect(world.writes).toEqual([]);
  });

  it('confirmar sem prazo geral → 400 INVALID_PROJECT_PLAN e nada é gravado', async () => {
    const r = await patch({ units: [unidadeCompleta()], confirm: true });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('INVALID_PROJECT_PLAN');
    expect(world.writes).toEqual([]);
  });

  it('quem não tem o papel da Diretoria não grava, mesmo com sugestão da IA (403)', async () => {
    world.session = 'ger';
    const r = await patch({ units: [{ unitCode: 'DESIGN', order: 1, source: 'IA_SUGERIDO' }], confirm: false });
    expect(r.status).toBe(403);
    expect(world.writes).toEqual([]);
  });
});

// D-72: o rótulo enviado pelo cliente não basta; IA_SUGERIDO exige comprovar a origem em uma extração do PRÓPRIO Card.
describe('PATCH project-plan: origem IA_SUGERIDO comprovada no servidor (D-72)', () => {
  const ia = (unitCode: string, order: number) => ({ unitCode, order, source: 'IA_SUGERIDO' as const });

  it('origem verificável: a unidade está na extração do mesmo Card, então fica IA_SUGERIDO e não há aviso', async () => {
    world.activities.ext1 = extracao(['DESIGN', 'DADOS']);
    const r = await patch({ units: [ia('DESIGN', 1), ia('DADOS', 2)], suggestionRef: 'ext1' });
    expect(r.status).toBe(200);
    expect(fontes()).toEqual([['u-design', 'IA_SUGERIDO'], ['u-dados', 'IA_SUGERIDO']]);
    expect(r.body.downgraded).toBeUndefined();
  });

  it('rótulo IA_SUGERIDO sem suggestionRef é rebaixado a MANUAL, com aviso, sem falhar a gravação', async () => {
    const r = await patch({ units: [ia('DESIGN', 1)] });
    expect(r.status).toBe(200);
    expect(fontes()).toEqual([['u-design', 'MANUAL']]);
    expect(r.body.downgraded).toEqual(['DESIGN']);
    expect(world.writes).toEqual(['plan.create']);
  });

  it('suggestionRef que não existe é rebaixado a MANUAL', async () => {
    const r = await patch({ units: [ia('DESIGN', 1)], suggestionRef: 'inexistente' });
    expect(r.status).toBe(200);
    expect(fontes()).toEqual([['u-design', 'MANUAL']]);
    expect(r.body.downgraded).toEqual(['DESIGN']);
  });

  it('referência de extração de OUTRO Card nunca comprova', async () => {
    world.activities.alheia = extracao(['DESIGN'], { cardId: 'outro-card' });
    const r = await patch({ units: [ia('DESIGN', 1)], suggestionRef: 'alheia' });
    expect(r.status).toBe(200);
    expect(fontes()).toEqual([['u-design', 'MANUAL']]);
    expect(r.body.downgraded).toEqual(['DESIGN']);
  });

  it('item criado manualmente fica MANUAL, sem aviso, e nem consulta a atividade', async () => {
    world.own['cardActivity.findUnique'] = () => { throw new Error('não deveria consultar a atividade'); };
    const r = await patch({ units: [{ unitCode: 'DESIGN', order: 1, source: 'MANUAL' }, { unitCode: 'DADOS', order: 2 }], suggestionRef: 'ext1' });
    expect(r.status).toBe(200);
    expect(fontes()).toEqual([['u-design', 'MANUAL'], ['u-dados', 'MANUAL']]);
    expect(r.body.downgraded).toBeUndefined();
  });

  it('extração sem aquela unidade: só a unidade não sugerida é rebaixada', async () => {
    world.activities.ext1 = extracao(['DESIGN']);
    const r = await patch({ units: [ia('DESIGN', 1), ia('DADOS', 2)], suggestionRef: 'ext1' });
    expect(r.status).toBe(200);
    expect(fontes()).toEqual([['u-design', 'IA_SUGERIDO'], ['u-dados', 'MANUAL']]);
    expect(r.body.downgraded).toEqual(['DADOS']);
  });

  it('atividade que não é uma extração (outra ação, outro tipo ou metadata ilegível) não comprova', async () => {
    world.activities.outra = extracao(['DESIGN'], { metadata: JSON.stringify({ action: 'OUTRA_COISA', planSuggestions: [{ unitCode: 'DESIGN', order: 1 }] }) });
    world.activities.tipo = extracao(['DESIGN'], { type: 'PHASE_CHANGE' });
    world.activities.lixo = extracao(['DESIGN'], { metadata: '{não é json' });
    world.activities.vazia = extracao(['DESIGN'], { metadata: null });
    for (const ref of ['outra', 'tipo', 'lixo', 'vazia']) {
      world.data = [];
      const r = await patch({ units: [ia('DESIGN', 1)], suggestionRef: ref });
      expect(r.status).toBe(200);
      expect(fontes()).toEqual([['u-design', 'MANUAL']]);
      expect(r.body.downgraded).toEqual(['DESIGN']);
    }
  });

  it('a ordem no plano não é exigida: unidade sugerida e colocada depois de uma manual continua comprovada', async () => {
    world.activities.ext1 = extracao(['DESIGN']);
    const r = await patch({ units: [{ unitCode: 'DADOS', order: 1 }, ia('DESIGN', 2)], suggestionRef: 'ext1' });
    expect(r.status).toBe(200);
    expect(fontes()).toEqual([['u-dados', 'MANUAL'], ['u-design', 'IA_SUGERIDO']]);
  });

  it('unidade já gravada como IA_SUGERIDO no plano do próprio Card continua comprovada ao editar o rascunho (sem nova extração)', async () => {
    world.card = { projectPlan: { id: 'plan1', confirmed: false, units: [{ source: 'IA_SUGERIDO', unit: { code: 'DESIGN' } }, { source: 'MANUAL', unit: { code: 'DADOS' } }] } };
    const r = await patch({ units: [{ ...ia('DESIGN', 1), plannedSize: 2 }, ia('DADOS', 2)] });
    expect(r.status).toBe(200);
    const unidades = dado('update').units.create.map((unit: any) => [unit.unitId, unit.source]);
    expect(unidades).toEqual([['u-design', 'IA_SUGERIDO'], ['u-dados', 'MANUAL']]);
    expect(r.body.downgraded).toEqual(['DADOS']);
  });

  it('suggestionRef vazio é recusado pelo esquema (400) e nada é gravado', async () => {
    const r = await patch({ units: [ia('DESIGN', 1)], suggestionRef: '   ' });
    expect(r.status).toBe(400);
    expect(world.writes).toEqual([]);
  });
});
