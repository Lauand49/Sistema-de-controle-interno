/** PDF da proposta: validação no servidor (tipo real, tamanho, fase), permissões e vínculo ao card certo. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_ATTACHMENT_BYTES, contentDisposition, looksLikePdf, sanitizePdfFileName } from '@/lib/card-attachment';

const world = vi.hoisted(() => ({
  actor: 'neg' as string,
  phaseName: 'Proposta',
  stored: null as null | { cardId: string; fileName: string; data: Buffer; sizeBytes: number },
  upserts: [] as any[],
  deletes: [] as string[],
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
          ? { id: 'c1', title: 't', phase: { name: world.phaseName, pipe: { unit: { code: 'NEGOCIOS' } } } }
          : null,
    },
    cardAttachment: {
      findUnique: async ({ where, select }: any) => {
        const s = world.stored;
        if (!s || s.cardId !== where.cardId) return null;
        const row: any = { id: 'a1', fileName: s.fileName, sizeBytes: s.sizeBytes, createdAt: new Date(), uploadedBy: { id: 'neg', name: 'Ana' } };
        if (select?.data) row.data = s.data; // honra o select: os metadados nunca trazem o conteúdo
        return row;
      },
      upsert: async (args: any) => {
        world.upserts.push(args);
        world.stored = { cardId: args.where.cardId, fileName: args.create.fileName, data: args.create.data, sizeBytes: args.create.sizeBytes };
        return { id: 'a1', fileName: args.create.fileName, sizeBytes: args.create.sizeBytes, createdAt: new Date(), uploadedBy: { id: 'neg', name: 'Ana' } };
      },
      delete: async ({ where }: any) => { world.deletes.push(where.cardId); world.stored = null; return {}; },
    },
    cardActivity: { create: async () => ({}) },
  };
  return { prisma };
});

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const upload = async (name: string, bytes: Buffer | string, type = 'application/pdf', cardId = 'c1') => {
  const { POST } = await import('@/app/api/cards/[id]/attachment/route');
  const form = new FormData();
  form.append('file', new File([typeof bytes === 'string' ? bytes : new Uint8Array(bytes)], name, { type }));
  const res = await POST(new Request('http://x', { method: 'POST', body: form }), { params: { id: cardId } });
  return { status: res.status, body: (await res.json()) as any };
};
const get = async (qs = '', cardId = 'c1') => {
  const { GET } = await import('@/app/api/cards/[id]/attachment/route');
  return GET(new Request(`http://x/api/cards/${cardId}/attachment${qs}`), { params: { id: cardId } });
};

beforeEach(() => {
  world.actor = 'neg';
  world.phaseName = 'Proposta';
  world.stored = null;
  world.upserts = [];
  world.deletes = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('helpers', () => {
  it('detecta PDF pelo conteúdo, não pelo nome', () => {
    expect(looksLikePdf(PDF)).toBe(true);
    expect(looksLikePdf(Buffer.from('<html>%PDF-</html>'.replace('%PDF-', '')))).toBe(false);
    expect(looksLikePdf(Buffer.from('MZ\u0090\u0000'))).toBe(false);
  });
  it('sanitiza o nome do arquivo', () => {
    expect(sanitizePdfFileName('../../etc/passwd')).toBe('passwd.pdf');
    expect(sanitizePdfFileName('Proposta "Cliente".pdf')).toBe('Proposta Cliente.pdf');
    expect(sanitizePdfFileName('')).toBe('proposta.pdf');
    expect(sanitizePdfFileName('a'.repeat(300) + '.pdf').length).toBeLessThanOrEqual(114);
  });
  it('Content-Disposition tem nome ASCII e UTF-8', () => {
    const h = contentDisposition('Proposta Ação.pdf', true);
    expect(h).toContain('attachment; filename="Proposta Acao.pdf"');
    expect(h).toContain("filename*=UTF-8''Proposta%20A%C3%A7%C3%A3o.pdf");
    expect(contentDisposition('a.pdf', false).startsWith('inline')).toBe(true);
  });
});

describe('POST /api/cards/[id]/attachment', () => {
  it('anexa um PDF válido na fase Proposta', async () => {
    const r = await upload('Proposta Acme.pdf', PDF);
    expect(r.status).toBe(201);
    expect(r.body.attachment.fileName).toBe('Proposta Acme.pdf');
    expect(world.upserts[0].where).toEqual({ cardId: 'c1' }); // vinculado ao card da URL
    expect(world.upserts[0].create.mimeType).toBe('application/pdf');
  });

  it('recusa arquivo que diz ser PDF mas não é (415) e arquivo vazio (400)', async () => {
    expect((await upload('x.pdf', 'isto não é pdf')).status).toBe(415);
    expect((await upload('x.pdf', Buffer.alloc(0))).status).toBe(400);
    expect(world.upserts).toEqual([]);
  });

  it('recusa arquivo acima de 10 MB (413)', async () => {
    const grande = Buffer.concat([PDF, Buffer.alloc(MAX_ATTACHMENT_BYTES)]);
    expect((await upload('grande.pdf', grande)).status).toBe(413);
    expect(world.upserts).toEqual([]);
  });

  it('só na fase Proposta', async () => {
    world.phaseName = 'Diagnóstico';
    const r = await upload('p.pdf', PDF);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/fase Proposta/);
  });

  it('quem não participa da unidade recebe 403; card inexistente 404; corpo sem arquivo 400', async () => {
    world.actor = 'gente';
    expect((await upload('p.pdf', PDF)).status).toBe(403);
    world.actor = 'neg';
    expect((await upload('p.pdf', PDF, 'application/pdf', 'outro')).status).toBe(404);
    const { POST } = await import('@/app/api/cards/[id]/attachment/route');
    const res = await POST(new Request('http://x', { method: 'POST', body: new FormData() }), { params: { id: 'c1' } });
    expect(res.status).toBe(400);
  });

  it('substituir mantém um único anexo por card (upsert por cardId)', async () => {
    await upload('v1.pdf', PDF);
    await upload('v2.pdf', PDF);
    expect(world.upserts.map((u) => u.where.cardId)).toEqual(['c1', 'c1']);
    expect(world.stored?.fileName).toBe('v2.pdf');
  });
});

describe('GET e DELETE /api/cards/[id]/attachment', () => {
  it('baixa o PDF com cabeçalhos seguros e metadados em ?meta=1', async () => {
    await upload('Proposta.pdf', PDF);
    const res = await get('?download=1');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF)).toBe(true);
    const meta = await (await get('?meta=1')).json();
    expect(meta.attachment.fileName).toBe('Proposta.pdf');
    expect(JSON.stringify(meta)).not.toContain('data');
  });

  it('outra unidade não lê o anexo (403); sem anexo 404', async () => {
    await upload('Proposta.pdf', PDF);
    world.actor = 'gente';
    expect((await get()).status).toBe(403);
    expect((await get('?meta=1')).status).toBe(403);
    world.actor = 'neg';
    world.stored = null;
    expect((await get()).status).toBe(404);
  });

  it('remover: permitido a quem edita; 403 para outra unidade', async () => {
    await upload('Proposta.pdf', PDF);
    const { DELETE } = await import('@/app/api/cards/[id]/attachment/route');
    world.actor = 'gente';
    expect((await DELETE(new Request('http://x', { method: 'DELETE' }), { params: { id: 'c1' } })).status).toBe(403);
    expect(world.deletes).toEqual([]);
    world.actor = 'neg';
    expect((await DELETE(new Request('http://x', { method: 'DELETE' }), { params: { id: 'c1' } })).status).toBe(200);
    expect(world.deletes).toEqual(['c1']);
  });
});
