/**
 * Acesso à classificação de Etapas (tarefa 7.19): PATCH de `pipes/[id]/phases/[phaseId]/stage-type` e a validação de
 * `isFinal`/unicidade em `POST /api/pipes`. Quem classifica é quem edita a unidade do funil; a classificação só vale
 * com `stageType` explícito (a confirmação da pessoa) e só tipos comerciais no funil da unidade de vendas.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, NEGOCIOS_EDITORS, type PersonaId } from './support/commercial-personas';
import { denialBody } from './support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], unitCode: 'NEGOCIOS', phases: [] as any[], created: [] as any[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('./support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('./support/commercial-mocks')).makePrismaMock(world));

const PARAMS = { id: 'pipe1', phaseId: 'ph1' };
const classify = (body: unknown) => import('@/app/api/pipes/[id]/phases/[phaseId]/stage-type/route').then(({ PATCH }) => PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), { params: PARAMS }));
const createPipe = (phases: unknown[], department = 'NEGOCIOS') => import('@/app/api/pipes/route').then(({ POST }) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ name: 'Funil', department, phases }) }), { params: undefined as never }));
const entrar = (id: string | null) => { world.session = id; };

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.writes = [];
  world.created = [];
  world.unitCode = 'NEGOCIOS';
  world.phases = [
    { id: 'ph1', stageType: 'NAO_CLASSIFICADA', isFinal: false },
    { id: 'ph2', stageType: 'GANHO', isFinal: true },
  ];
  world.own = {
    'pipe.findUnique': () => ({ id: 'pipe1', unit: { code: world.unitCode } }),
    'phase.findFirst': () => ({ id: 'ph1' }),
    'phase.findMany': () => world.phases,
    'phase.update': ({ data }: any) => { world.writes.push('phase.update'); return { id: 'ph1', name: 'Etapa', stageType: data.stageType }; },
    'pipe.create': ({ data }: any) => {
      world.writes.push('pipe.create');
      world.created.push(data);
      return { id: 'pipe1', name: data.name, description: null, icon: 'Kanban', unit: { code: 'NEGOCIOS' }, phases: [] };
    },
  };
});

describe('PATCH stage-type: acesso', () => {
  it('sem sessão → 401; pendente e inativo → 403, sem gravar', async () => {
    expect((await classify({ stageType: 'RD', confirmed: true })).status).toBe(401);
    for (const id of ['pend', 'inat'] as PersonaId[]) { entrar(id); expect((await classify({ stageType: 'RD', confirmed: true })).status).toBe(403); }
    expect(world.writes).toEqual([]);
  });

  it.each(NEGOCIOS_EDITORS)('%s (Presidente, Vice, gerente e assessor de Negócios) classifica', async (id) => {
    entrar(id);
    const r = await classify({ stageType: 'RD', confirmed: true });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: 'ph1', stageType: 'RD' });
    expect(world.writes).toEqual(['phase.update']);
  });

  it.each(['outro', 'sem', 'dir'] as PersonaId[])('%s (outra unidade, sem vínculo, Diretoria sem vínculo) → 403, sem gravar', async (id) => {
    entrar(id);
    const r = await classify({ stageType: 'RD', confirmed: true });
    expect(r.status).toBe(403);
    expect(Object.keys((await denialBody(r)).json)).toEqual(['error']);
    expect(world.writes).toEqual([]);
  });

  it('hierarquia indisponível → 503 para todos, inclusive Presidência e Vice', async () => {
    world.orgDown = true;
    for (const id of ['pres', 'vice', 'ass', 'outro'] as PersonaId[]) { entrar(id); expect((await classify({ stageType: 'RD', confirmed: true })).status).toBe(503); }
    expect(world.writes).toEqual([]);
  });

  it('funil inexistente → 404', async () => {
    world.own['pipe.findUnique'] = () => null;
    entrar('pres');
    expect((await classify({ stageType: 'RD', confirmed: true })).status).toBe(404);
  });
});

describe('PATCH stage-type: classificação explícita e regras do funil', () => {
  it.each([
    ['sem stageType', { confirmed: true }],
    ['stageType desconhecido', { stageType: 'QUALQUER', confirmed: true }],
    ['campo extra no corpo', { stageType: 'RD', confirmed: true, isFinal: true }],
  ])('%s → 400 e nada é gravado', async (_nome, corpo) => {
    entrar('pres');
    expect((await classify(corpo)).status).toBe(400);
    expect(world.writes).toEqual([]);
  });

  it.each([
    ['sem o campo confirmed', { stageType: 'RD' }],
    ['confirmed: false', { stageType: 'RD', confirmed: false }],
    ['confirmed como texto', { stageType: 'RD', confirmed: 'true' }],
  ])('sem confirmação (%s) → 400 CONFIRMATION_REQUIRED em português e nada é gravado', async (_nome, corpo) => {
    entrar('pres');
    const r = await classify(corpo);
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ code: 'CONFIRMATION_REQUIRED', error: 'Confirme a classificação da etapa antes de gravar.' });
    expect(world.writes).toEqual([]);
  });
  it('confirmado (confirmed: true) é aceito e grava', async () => {
    entrar('pres');
    expect((await classify({ stageType: 'RD', confirmed: true })).status).toBe(200);
    expect(world.writes).toEqual(['phase.update']);
  });
  it('a Etapa precisa pertencer ao funil → 404', async () => {
    world.own['phase.findFirst'] = () => null;
    entrar('pres');
    expect((await classify({ stageType: 'RD', confirmed: true })).status).toBe(404);
    expect(world.writes).toEqual([]);
  });

  it('tipo único repetido no funil → 400', async () => {
    world.phases = [{ id: 'ph1', stageType: 'NAO_CLASSIFICADA', isFinal: false }, { id: 'ph2', stageType: 'RD', isFinal: false }];
    entrar('ass');
    const r = await classify({ stageType: 'RD', confirmed: true });
    expect(r.status).toBe(400);
    expect(world.writes).toEqual([]);
  });

  it('GANHO e PERDIDO exigem Etapa final → 400 (isFinal)', async () => {
    entrar('ass');
    for (const stageType of ['GANHO', 'PERDIDO']) expect((await classify({ stageType, confirmed: true })).status).toBe(400);
    expect(world.writes).toEqual([]);
  });

  it('fora da unidade de vendas só OUTRA e NAO_CLASSIFICADA: tipo comercial → 400; OUTRA → 200', async () => {
    world.unitCode = 'GENTE';
    entrar('outro'); // assessor de GENTE edita o funil de GENTE
    expect((await classify({ stageType: 'RD', confirmed: true })).status).toBe(400);
    expect(world.writes).toEqual([]);
    expect((await classify({ stageType: 'OUTRA', confirmed: true })).status).toBe(200);
  });
});

describe('POST /api/pipes: isFinal e tipos comerciais na criação', () => {
  it('GANHO sem isFinal → 400 e o funil não é criado', async () => {
    entrar('ass');
    const r = await createPipe([{ name: 'Entrada' }, { name: 'Ganho', stageType: 'GANHO', isFinal: false }]);
    expect(r.status).toBe(400);
    expect(world.writes).toEqual([]);
  });

  it('GANHO e PERDIDO finais, tipos únicos → 201', async () => {
    entrar('ass');
    const r = await createPipe([{ name: 'RD', stageType: 'RD' }, { name: 'Ganho', stageType: 'GANHO', isFinal: true }, { name: 'Perdido', stageType: 'PERDIDO', isFinal: true }]);
    expect(r.status).toBe(201);
    expect(world.created[0].phases.create.map((p: any) => p.stageType)).toEqual(['RD', 'GANHO', 'PERDIDO']);
  });

  it('tipo único repetido → 400', async () => {
    entrar('ass');
    expect((await createPipe([{ name: 'A', stageType: 'RP' }, { name: 'B', stageType: 'RP' }])).status).toBe(400);
    expect(world.writes).toEqual([]);
  });

  it('tipo comercial em funil de outra unidade → 400; membro de outra unidade não cria no funil de Negócios → 403', async () => {
    entrar('outro');
    expect((await createPipe([{ name: 'A', stageType: 'RP' }], 'GENTE')).status).toBe(400);
    expect((await createPipe([{ name: 'A' }], 'NEGOCIOS')).status).toBe(403);
    expect(world.writes).toEqual([]);
  });
});
