/**
 * Ligação das rotas de projeto às portas comerciais reais (valor final negociado e PDF vigente da proposta).
 * Offline: serviço, repositório, portas e rotas reais sobre um Prisma simulado em memória (sem rede, sem banco).
 * O `CardAttachment` legado é dado de teste e nunca pode aparecer (D-47, D-59).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';

type Json = Record<string, any>;

const world = vi.hoisted(() => ({
  session: null as null | { id: string },
  pessoas: {} as Record<string, any>,
  projects: [] as Json[],
  cards: {} as Record<string, Json>,
  docs: [] as Json[],
  legacy: [] as Json[],
  orgFails: false,
  reads: { card: 0, docs: 0, legacy: 0, bytes: 0 },
  cardSelects: [] as unknown[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: world.session } : null) }));
vi.mock('@/lib/users', async (orig) => {
  const real = await orig<typeof import('@/lib/users')>();
  return { ...real, findUserDTO: async (id: string) => world.pessoas[id] ?? null };
});
vi.mock('@/lib/prisma', () => {
  const pick = (row: Json | null | undefined, select?: Json) => {
    if (!row) return null;
    if (!select) return row;
    return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]]));
  };
  const newestFirst = (a: Json, b: Json) => b.createdAt.getTime() - a.createdAt.getTime();
  const empty = async () => [];
  const orgList = async () => {
    if (world.orgFails) throw new Error('hierarquia fora do ar');
    return [];
  };
  const prisma = {
    project: {
      findMany: async () => [...world.projects].sort(newestFirst),
      findUnique: async ({ where }: Json) => world.projects.find((p) => p.id === where.id) ?? null,
      findFirst: async ({ where, select }: Json) =>
        pick([...world.projects].filter((p) => p.cardId === where.cardId).sort(newestFirst)[0], select),
    },
    card: {
      findUnique: async ({ where, select }: Json) => {
        world.reads.card += 1;
        world.cardSelects.push(select);
        return pick(world.cards[where.id], select);
      },
    },
    cardDocumentAttachment: {
      findFirst: async ({ where, orderBy, select }: Json) => {
        world.reads.docs += 1;
        if (select?.data) world.reads.bytes += 1;
        const rows = world.docs.filter((d) => d.cardId === where.cardId && d.purpose === where.purpose);
        rows.sort((a, b) => (orderBy?.version === 'asc' ? a.version - b.version : b.version - a.version));
        return pick(rows[0], select);
      },
    },
    cardAttachment: {
      findUnique: async ({ where }: Json) => {
        world.reads.legacy += 1;
        return world.legacy.find((l) => l.cardId === where.cardId) ?? null;
      },
    },
    projectEvent: { findMany: empty },
    user: { findMany: empty },
    orgRole: { findFirst: async () => null, findMany: orgList },
    orgRoleHolder: { findMany: orgList },
    unit: { findMany: empty },
    unitManagerAssignment: { findMany: empty },
    managerDelegation: { findMany: empty },
  };
  return { prisma };
});

import { GET as listar } from '@/app/api/projects/route';
import { GET as resumo } from '@/app/api/projects/[id]/summary/route';
import { GET as detalhe } from '@/app/api/projects/[id]/route';
import { GET as proposta } from '@/app/api/projects/[id]/proposal/route';
import { commercialProposalPdfReader, readCurrentProposalPdfFile } from '@/lib/commercial/execucao-ports';
import { getProposalPdfFile } from '@/lib/execucao/route-deps';
import { makeActor } from './support/fake-service-deps';

const D = (v: string) => new Prisma.Decimal(v);
const bytes = (text: string) => Buffer.from(text);
const day = new Date('2027-06-10T12:00:00.000Z');

function projeto(over: Json = {}): Json {
  return {
    id: 'p1',
    cardId: 'c1',
    status: 'EM_ANDAMENTO',
    completedValue: null,
    createdAt: new Date('2026-03-01T12:00:00.000Z'),
    card: { title: 'Site institucional', description: 'Projeto do cliente' },
    generalDueDateOriginal: day,
    generalDueDateCurrent: day,
    stages: [],
    pendencies: [],
    ...over,
  };
}

function doc(version: number, purpose = 'PROPOSTA', over: Json = {}): Json {
  return {
    id: `d-${purpose}-${version}`,
    cardId: 'c1',
    purpose,
    version,
    fileName: `${purpose.toLowerCase()}-v${version}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: `%PDF-v${version}`.length,
    data: bytes(`%PDF-v${version}`),
    createdAt: new Date(`2026-02-0${Math.min(version, 9)}T12:00:00.000Z`),
    ...over,
  };
}

const ctx = (id = 'p1') => ({ params: { id } });
const req = (path = '/') => new Request(`http://x${path}`);
const entrar = (id: string | null) => {
  world.session = id ? { id } : null;
};
const texto = async (res: Response) => Buffer.from(await res.arrayBuffer()).toString();

beforeEach(() => {
  world.session = null;
  world.projects = [projeto()];
  world.cards = { c1: { finalNegotiatedValue: D('1500'), originalProposalValue: D('900') } };
  world.docs = [];
  world.legacy = [];
  world.orgFails = false;
  world.reads = { card: 0, docs: 0, legacy: 0, bytes: 0 };
  world.cardSelects = [];
  world.pessoas = {
    pres: makeActor('pres', { globalRole: 'PRESIDENTE' } as never),
    assessor: makeActor('assessor', { departmentCode: 'NEGOCIOS' } as never),
    pend: makeActor('pend', { status: 'PENDENTE' } as never),
  };
});

describe('Valor_Previsto do resumo (Card.finalNegotiatedValue)', () => {
  it('card com valor final: resumo, lista e detalhe mostram "R$ 1.500,00" e nunca o valor original', async () => {
    entrar('assessor');
    const lista = await (await listar(req('/api/projects'), { params: {} as never })).json();
    expect(lista.projects[0].predictedValue).toBe('R$ 1.500,00');
    const sum = await (await resumo(req(), ctx())).json();
    expect(sum.summary.predictedValue).toBe('R$ 1.500,00');
    entrar('pres');
    const det = await (await detalhe(req(), ctx())).json();
    expect(det.summary.predictedValue).toBe('R$ 1.500,00');
    // A porta lê só o valor final negociado, nunca `originalProposalValue`.
    expect(world.cardSelects.every((s) => JSON.stringify(s) === '{"finalNegotiatedValue":true}')).toBe(true);
    expect(JSON.stringify([lista, sum, det])).not.toMatch(/900/);
  });

  it('valor ausente (nulo ou card sem registro): predictedValue null', async () => {
    entrar('assessor');
    world.cards.c1 = { finalNegotiatedValue: null, originalProposalValue: D('900') };
    expect((await (await resumo(req(), ctx())).json()).summary.predictedValue).toBeNull();
    world.cards = {};
    expect((await (await resumo(req(), ctx())).json()).summary.predictedValue).toBeNull();
  });

  it('projeto concluído mostra o completedValue congelado, sem consultar o valor vivo do Card', async () => {
    entrar('assessor');
    world.cards.c1 = { finalNegotiatedValue: D('9999'), originalProposalValue: D('900') };
    world.projects = [projeto({ status: 'CONCLUIDO', completedValue: D('1500') })];
    const sum = await (await resumo(req(), ctx())).json();
    expect(sum.summary.predictedValue).toBe('R$ 1.500,00');
    expect(world.reads.card).toBe(0);
  });

  it('projeto concluído com valor zero mostra "R$ 0,00", não o valor vivo', async () => {
    entrar('assessor');
    world.cards.c1 = { finalNegotiatedValue: D('9999'), originalProposalValue: null };
    world.projects = [projeto({ status: 'CONCLUIDO', completedValue: D('0') })];
    const sum = await (await resumo(req(), ctx())).json();
    expect(sum.summary.predictedValue).toBe('R$ 0,00');
    expect(world.reads.card).toBe(0);
  });

  it('projeto cancelado ou em andamento usa o valor vivo do Card', async () => {
    entrar('assessor');
    for (const status of ['AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO', 'CANCELADO']) {
      world.projects = [projeto({ status })];
      expect((await (await resumo(req(), ctx())).json()).summary.predictedValue).toBe('R$ 1.500,00');
    }
  });
});

describe('PDF vigente da proposta (CardDocumentAttachment, purpose PROPOSTA)', () => {
  it('com v1, v2, v3 e um DIAGNOSTICO de versão maior: resumo e download usam a v3 da proposta', async () => {
    world.docs = [doc(2), doc(9, 'DIAGNOSTICO', { meetingId: 'm1' }), doc(1), doc(3)];
    entrar('assessor');
    const sum = await (await resumo(req(), ctx())).json();
    expect(sum.summary.proposalPdf).toEqual({ href: '/api/projects/p1/proposal' });

    entrar('pres');
    const res = await proposta(req('/?download=1'), ctx());
    expect(res.status).toBe(200);
    expect(await texto(res)).toBe('%PDF-v3');
    expect(res.headers.get('Content-Length')).toBe(String('%PDF-v3'.length));
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment/);
    expect(res.headers.get('Content-Disposition')).toContain('proposta-v3.pdf');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
  });

  it('metadados e bytes concordam: mesma versão (3), nunca a v1/v2 nem o diagnóstico', async () => {
    world.docs = [doc(1), doc(3), doc(2), doc(7, 'DIAGNOSTICO', { meetingId: 'm1' })];
    const ref = await commercialProposalPdfReader.readCurrentProposalPdf('c1');
    const file = await readCurrentProposalPdfFile('c1');
    expect(ref).toEqual({ href: '/api/projects/p1/proposal', fileName: 'proposta-v3.pdf' });
    expect(file?.fileName).toBe(ref?.fileName);
    expect(Buffer.from(file!.data).toString()).toBe('%PDF-v3');
    expect((await getProposalPdfFile('p1'))?.fileName).toBe('proposta-v3.pdf');
  });

  it('a rota não amplia o acesso: ?version= e outros parâmetros não escolhem outra versão', async () => {
    world.docs = [doc(1), doc(2), doc(3)];
    entrar('pres');
    const res = await proposta(req('/?version=1&purpose=DIAGNOSTICO'), ctx());
    expect(await texto(res)).toBe('%PDF-v3');
    expect(res.headers.get('Content-Disposition')).toMatch(/^inline/);
  });

  it('só diagnóstico (sem proposta nova): resumo sem PDF e download 404', async () => {
    world.docs = [doc(1, 'DIAGNOSTICO', { meetingId: 'm1' })];
    entrar('pres');
    expect((await (await resumo(req(), ctx())).json()).summary.proposalPdf).toBeNull();
    expect((await proposta(req(), ctx())).status).toBe(404);
  });

  it('card só com CardAttachment legado: proposalPdf null e download 404, sem ler o legado', async () => {
    world.legacy = [{ cardId: 'c1', fileName: 'legado.pdf', sizeBytes: 5, data: bytes('%PDF-') }];
    entrar('pres');
    const sum = await (await resumo(req(), ctx())).json();
    expect(sum.summary.proposalPdf).toBeNull();
    const lista = await (await listar(req('/api/projects'), { params: {} as never })).json();
    expect(lista.projects[0].proposalPdf).toBeNull();
    expect((await proposta(req(), ctx())).status).toBe(404);
    expect(world.reads.legacy).toBe(0);
  });

  it('legado + versão nova: vale só a versão nova', async () => {
    world.legacy = [{ cardId: 'c1', fileName: 'legado.pdf', sizeBytes: 5, data: bytes('%PDF-') }];
    world.docs = [doc(1)];
    entrar('pres');
    expect(await texto(await proposta(req(), ctx()))).toBe('%PDF-v1');
    expect(world.reads.legacy).toBe(0);
  });

  it('projeto inexistente → 404 e nenhuma leitura de anexo', async () => {
    world.docs = [doc(1)];
    entrar('pres');
    expect((await proposta(req(), ctx('nao-existe'))).status).toBe(404);
    expect(world.reads.docs).toBe(0);
  });
});

describe('permissões da rota de proposta (inalteradas)', () => {
  beforeEach(() => {
    world.docs = [doc(1), doc(2)];
  });

  it('401 sem sessão; 403 para pendente', async () => {
    expect((await proposta(req(), ctx())).status).toBe(401);
    entrar('pend');
    expect((await proposta(req(), ctx())).status).toBe(403);
    expect(world.reads.docs).toBe(0);
  });

  it('403 sem acesso ao detalhe: corpo sem dados do PDF e nenhum byte lido', async () => {
    entrar('assessor');
    const res = await proposta(req(), ctx());
    expect(res.status).toBe(403);
    expect(await texto(res)).not.toMatch(/PDF|proposta-v/);
    expect(world.reads.bytes).toBe(0);
  });

  it('503 com a hierarquia indisponível, inclusive para a Presidência', async () => {
    world.orgFails = true;
    entrar('pres');
    const res = await proposta(req(), ctx());
    expect(res.status).toBe(503);
    expect(Object.keys(await res.json())).toEqual(['error']);
    expect(world.reads.docs).toBe(0);
  });

  it('o resumo continua aberto a todo membro ativo; pendente e anônimo não', async () => {
    expect((await resumo(req(), ctx())).status).toBe(401);
    entrar('pend');
    expect((await resumo(req(), ctx())).status).toBe(403);
    entrar('assessor');
    expect((await resumo(req(), ctx())).status).toBe(200);
  });
});
