/**
 * Erros das rotas de anexo do PDF da proposta (tarefa 7.21): `attachment/[purpose]` (GET/POST/DELETE). A leitura do PDF
 * por IA (`attachment/extract`: fora da RP, sem PDF, sem chave e sem cota) já tem cobertura própria em
 * `tests/funnel/proposal-extract-route.test.ts`, que continua valendo sem alteração. O acesso por persona está em
 * `tests/access/commercial-attachment-routes.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';

const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], queries: [] as any[], versions: 0 }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const T0 = new Date('2027-03-01T13:00:00Z');
const P = { id: 'c1', purpose: 'PROPOSTA' };
const PDF = new TextEncoder().encode('%PDF-1.7\n%conteudo');
const form = (bytes: Uint8Array, name = 'proposta.pdf') => { const f = new FormData(); f.set('file', new File([bytes], name, { type: 'application/pdf' })); return new Request('http://x', { method: 'POST', body: f }); };
const rota = () => import('@/app/api/cards/[id]/attachment/[purpose]/route');
const enviar = async (request: Request) => { const r = await (await rota()).POST(request, { params: P }); return { status: r.status, body: (await r.json()) as any }; };
const excluir = async () => { const r = await (await rota()).DELETE(new Request('http://x', { method: 'DELETE' }), { params: P }); return { status: r.status, body: (await r.json()) as any }; };

function card(stageType: string, name: string, over: Record<string, unknown> = {}) {
  world.own['card.findUnique'] = () => cardFixture(over, { stageType, name });
}

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.queries = [];
  world.versions = 0;
  world.own = {
    'cardDocumentAttachment.findMany': (args) => { world.queries.push(['findMany', args]); return Array.from({ length: world.versions }, (_, index) => ({ version: index + 1 })); },
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('create'); return { id: 'd1', createdAt: T0, ...data }; },
    'cardActivity.create': () => { world.writes.push('activity'); return {}; },
    // anexo antigo (legado): nunca deve ser lido nem contado pela rota nova
    'cardAttachment.findUnique': (args) => { world.queries.push(['legacy', args]); return { id: 'legado' }; },
    'cardAttachment.count': (args) => { world.queries.push(['legacy', args]); return 1; },
  };
  card('RP', 'Proposta');
});

describe('POST do PDF da proposta: Etapa aceita', () => {
  it.each([['RD', 'Diagnóstico'], ['REUNIAO_MARCADA', 'Reunião marcada'], ['PERDIDO', 'Perdido'], ['OUTRA', 'Outra']])('Card em %s → 400 informando que só vale na RP ou com ganho vigente', async (stageType, name) => {
    card(stageType, name);
    const r = await enviar(form(PDF));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/RP/);
    expect(world.writes).toEqual([]);
  });

  it('com ganho vigente aceita (correção por nova versão); com o ganho cancelado, não', async () => {
    card('GANHO', 'Ganho', { commercialEvents: [{ type: 'CLOSED_WON', occurredAt: T0 }] });
    expect((await enviar(form(PDF))).status).toBe(201);
    card('GANHO', 'Ganho', { cancelledAt: T0, commercialEvents: [{ type: 'CLOSED_WON', occurredAt: T0 }, { type: 'CANCELLED', occurredAt: T0 }] });
    expect((await enviar(form(PDF))).status).toBe(400);
  });
});

describe('POST do PDF da proposta: arquivo', () => {
  it('arquivo que não é PDF (assinatura) → 415 UNSUPPORTED_FILE_TYPE, mesmo com nome e tipo de PDF', async () => {
    const r = await enviar(form(new TextEncoder().encode('MZ executável disfarçado'), 'proposta.pdf'));
    expect(r.status).toBe(415);
    expect(r.body.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(r.body.error).toMatch(/PDF/);
    expect(world.writes).toEqual([]);
  });

  it('imagem válida também não serve como PDF da proposta → 415', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect((await enviar(form(png, 'proposta.png'))).status).toBe(415);
  });

  it('acima de 10 MB e vazio → 413 FILE_TOO_LARGE', async () => {
    const grande = new Uint8Array(10 * 1024 * 1024 + 1);
    grande.set(PDF);
    for (const bytes of [grande, new Uint8Array(0)]) {
      const r = await enviar(form(bytes));
      expect(r.status).toBe(413);
      expect(r.body.code).toBe('FILE_TOO_LARGE');
    }
    expect(world.writes).toEqual([]);
  });

  it('corpo sem o campo "file" → 400', async () => {
    const vazio = new FormData();
    vazio.set('outro', 'x');
    expect((await enviar(new Request('http://x', { method: 'POST', body: vazio }))).status).toBe(400);
  });
});

describe('limite de 20 versões', () => {
  it('a 21ª versão nova → 422 PROPOSAL_VERSION_LIMIT com o limite na mensagem; nada é gravado', async () => {
    world.versions = 20;
    const r = await enviar(form(PDF));
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PROPOSAL_VERSION_LIMIT');
    expect(r.body.error).toMatch(/20/);
    expect(world.writes).toEqual([]);
  });

  it('a 20ª versão ainda é aceita e recebe o número seguinte', async () => {
    world.versions = 19;
    const r = await enviar(form(PDF));
    expect(r.status).toBe(201);
    expect(r.body.attachment.version).toBe(20);
  });

  it('o anexo antigo (legado) não conta nem numera: Card só com legado grava a versão 1 e o legado não é consultado', async () => {
    world.versions = 0;
    const r = await enviar(form(PDF));
    expect(r.status).toBe(201);
    expect(r.body.attachment.version).toBe(1);
    expect(world.queries.filter(([tabela]) => tabela === 'legacy')).toEqual([]);
    expect(world.queries.find(([tabela]) => tabela === 'findMany')![1].where).toMatchObject({ cardId: 'c1', purpose: 'PROPOSTA' });
  });
});

describe('exclusão do PDF da proposta: 409 PROPOSAL_LOCKED', () => {
  it('com ganho vigente → 409 orientando anexar nova versão, sem apagar nada', async () => {
    card('GANHO', 'Ganho', { commercialEvents: [{ type: 'CLOSED_WON', occurredAt: T0 }] });
    const r = await excluir();
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PROPOSAL_LOCKED');
    expect(r.body.error).toMatch(/nova versão/i);
    expect(world.writes).toEqual([]);
  });

  it('versões da proposta são preservadas: a rota nunca exclui, nem na RP', async () => {
    const r = await excluir();
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PROPOSAL_LOCKED');
    expect(world.writes).toEqual([]);
  });
});

describe('finalidade desconhecida', () => {
  it('→ 400 UNKNOWN_ATTACHMENT_PURPOSE com a orientação do documento do diagnóstico', async () => {
    const r = await (await rota()).POST(form(PDF), { params: { id: 'c1', purpose: 'DIAGNOSTICO' } });
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(body.code).toBe('UNKNOWN_ATTACHMENT_PURPOSE');
    expect(body.error).toMatch(/reunião/i);
  });
});
