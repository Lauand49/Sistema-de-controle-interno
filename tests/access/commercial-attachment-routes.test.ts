/**
 * Acesso às rotas de anexo e extração do PDF da proposta (tarefa 7.16): GET/POST/DELETE de `attachment/[purpose]`
 * (só `PROPOSTA`; outra finalidade → 400), listagem de versões (`?meta=1`) e `extract`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg, NEGOCIOS_EDITORS, type PersonaId } from './support/commercial-personas';
import { cardFixture, denialBody } from './support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('./support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('./support/commercial-mocks')).makePrismaMock(world));
// Sem chave de IA: a extração responde "indisponível" (200) quando a autorização passa.
vi.mock('@/lib/leads/deps', () => ({ getProposalAiDeps: () => ({ client: null, usage: { reserve: async () => true, count: async () => 0 }, limit: 10, now: () => new Date('2026-09-29T00:00:00Z') }) }));

const P = { id: 'c1', purpose: 'PROPOSTA' };
const PDF = () => new File([new TextEncoder().encode('%PDF-1.7\n%conteudo')], 'proposta.pdf', { type: 'application/pdf' });
const upload = () => { const form = new FormData(); form.set('file', PDF()); return new Request('http://x', { method: 'POST', body: form }); };
const entrar = (id: string | null) => { world.session = id; };

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = null;
  world.orgDown = false;
  world.writes = [];
  const version = { id: 'd1', version: 1, fileName: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 12, createdAt: new Date(), data: Buffer.from('%PDF-1.7 SEGREDO') };
  world.own = {
    'card.findUnique': () => cardFixture(),
    'cardDocumentAttachment.findMany': () => [version],
    'cardDocumentAttachment.findFirst': () => version,
    'cardDocumentAttachment.count': () => 1,
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('attachment.create'); return { id: 'd2', ...data, createdAt: new Date() }; },
    'cardAttachment.findUnique': () => ({ id: 'a1', fileName: 'antigo.pdf', sizeBytes: 12, createdAt: new Date(), data: Buffer.from('%PDF-1.4 SEGREDO'), uploadedBy: null }),
    'cardActivity.create': () => { world.writes.push('activity'); return {}; },
  };
});

const chamadas = {
  'GET versões (?meta=1)': async () => (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).GET(new Request('http://x?meta=1'), { params: P }),
  'GET PDF atual': async () => (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).GET(new Request('http://x'), { params: P }),
  'GET versão anterior (?version=1)': async () => (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).GET(new Request('http://x?version=1'), { params: P }),
  'POST nova versão': async () => (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).POST(upload(), { params: P }),
  'DELETE versão': async () => (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).DELETE(new Request('http://x', { method: 'DELETE' }), { params: P }),
  'POST extract': async () => (await import('@/app/api/cards/[id]/attachment/extract/route')).POST(new Request('http://x', { method: 'POST' }), { params: { id: 'c1' } }),
};
type Nome = keyof typeof chamadas;
const LEITURA: Nome[] = ['GET versões (?meta=1)', 'GET PDF atual', 'GET versão anterior (?version=1)'];
/** Status quando a autorização passa. DELETE sempre recusa com 409 (versões são preservadas), o que prova que passou. */
const SUCESSO: Record<Nome, number> = { 'GET versões (?meta=1)': 200, 'GET PDF atual': 200, 'GET versão anterior (?version=1)': 200, 'POST nova versão': 201, 'DELETE versão': 409, 'POST extract': 200 };

describe.each(Object.keys(chamadas) as Nome[])('%s', (nome) => {
  const chamar = chamadas[nome];

  it('sem sessão → 401; pendente e inativo → 403', async () => {
    expect((await chamar()).status).toBe(401);
    for (const id of ['pend', 'inat'] as PersonaId[]) { entrar(id); expect((await chamar()).status).toBe(403); }
    expect(world.writes).toEqual([]);
  });

  it.each(NEGOCIOS_EDITORS)('%s (Presidente, Vice, gerente e assessor de Negócios) é autorizado', async (id) => {
    entrar(id);
    const r = await chamar();
    expect(r.status).toBe(SUCESSO[nome]);
  });

  it.each(['outro', 'sem', 'dir'] as PersonaId[])('%s (outra unidade, sem vínculo, Diretoria sem vínculo) → 403 sem conteúdo', async (id) => {
    entrar(id);
    const r = await chamar();
    expect(r.status).toBe(403);
    const { text, json } = await denialBody(r);
    expect(Object.keys(json)).toEqual(['error']);
    expect(text).not.toContain('SEGREDO');
    expect(world.writes).toEqual([]);
  });

  it('hierarquia indisponível → 503 para todos, inclusive Presidência e Vice', async () => {
    world.orgDown = true;
    for (const id of ['pres', 'vice', 'ass', 'outro'] as PersonaId[]) { entrar(id); expect((await chamar()).status).toBe(503); }
    expect(world.writes).toEqual([]);
  });
});

describe('finalidade diferente de PROPOSTA', () => {
  it.each(['DIAGNOSTICO', 'qualquer'])('%s → 400 em GET, POST e DELETE, antes de ler o Card', async (purpose) => {
    entrar('pres');
    const { GET, POST, DELETE } = await import('@/app/api/cards/[id]/attachment/[purpose]/route');
    const params = { id: 'c1', purpose };
    for (const r of [await GET(new Request('http://x'), { params }), await POST(upload(), { params }), await DELETE(new Request('http://x', { method: 'DELETE' }), { params })]) {
      expect(r.status).toBe(400);
      expect((await r.json()).code).toBe('UNKNOWN_ATTACHMENT_PURPOSE');
    }
    expect(world.writes).toEqual([]);
  });
});

describe('leitura: o assessor lê as versões; a pessoa de fora nunca vê versões anteriores nem o anexo antigo', () => {
  it('quem lê recebe a lista de versões sem o binário', async () => {
    entrar('ass');
    const body = await (await chamadas['GET versões (?meta=1)']()).json();
    expect(body.versions).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain('SEGREDO');
  });

  it.each(LEITURA)('%s: membro de outra unidade não recebe nenhum byte', async (nome) => {
    entrar('outro');
    const r = await chamadas[nome]();
    expect(r.status).toBe(403);
    expect(await r.text()).not.toContain('SEGREDO');
  });
});
