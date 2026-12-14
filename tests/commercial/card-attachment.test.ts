/**
 * Tarefa 3.13: `lib/card-attachment.ts` por finalidade (R6.2, R6.4, R6.5, R6.6). Regras puras (assinatura, tamanho, Etapa
 * aceita) e as duas rotas reais (`attachment/[purpose]` e `meetings/[meetingId]/document`) com o Prisma simulado, para
 * provar que a extensão e o `Content-Type` do cliente são ignorados e que as mensagens trazem a Etapa e os formatos aceitos.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
import {
  MAX_ATTACHMENT_BYTES, contentDisposition, looksLikePdf, sanitizePdfFileName, attachmentSizeAllowed, attachmentTypeAllowed, canAttachDiagnosticDocument, canAttachProposal, detectAttachmentType,
} from '@/lib/card-attachment';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import type { StageType } from '@/lib/stage-type';

const world = vi.hoisted(() => ({
  session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>,
  writes: [] as string[], saved: [] as any[], meeting: null as any,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));

const PDF = new TextEncoder().encode('%PDF-1.7\n%conteudo');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
const GIF = new TextEncoder().encode('GIF89a\u0001\u0000');
const FALSO = new TextEncoder().encode('MZ executável disfarçado');
const bytesOf = (n: number, head = PDF) => { const out = new Uint8Array(n); out.set(head.subarray(0, Math.min(head.length, n))); return out; };

describe('detectAttachmentType: formato pela assinatura do conteúdo (R6.2, D-42)', () => {
  it.each([
    ['PDF', PDF, 'application/pdf', '.pdf'],
    ['JPEG', JPEG, 'image/jpeg', '.jpg'],
    ['PNG', PNG, 'image/png', '.png'],
    ['WebP', WEBP, 'image/webp', '.webp'],
  ])('reconhece %s e deriva o mimeType da assinatura', (_nome, bytes, mimeType, extension) => {
    expect(detectAttachmentType(bytes)).toEqual({ mimeType, extension });
  });

  it('recusa GIF, texto, vazio, assinaturas truncadas e RIFF que não é WebP', () => {
    const riffWave = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]);
    for (const bytes of [GIF, FALSO, new Uint8Array(0), PDF.subarray(0, 4), JPEG.subarray(0, 2), PNG.subarray(0, 7), WEBP.subarray(0, 11), riffWave]) {
      expect(detectAttachmentType(bytes)).toBeNull();
    }
  });

  it('a assinatura vale só no início do arquivo: PDF com lixo antes do cabeçalho é recusado', () => {
    expect(detectAttachmentType(new TextEncoder().encode('lixo%PDF-1.7'))).toBeNull();
  });
});

describe('attachmentTypeAllowed por finalidade (R6.2)', () => {
  it('PROPOSTA aceita só PDF; DIAGNOSTICO aceita PDF, JPEG, PNG e WebP', () => {
    for (const [bytes, proposta] of [[PDF, true], [JPEG, false], [PNG, false], [WEBP, false], [GIF, false], [FALSO, false]] as const) {
      expect(attachmentTypeAllowed('PROPOSTA', bytes)).toBe(proposta);
    }
    for (const [bytes, diagnostico] of [[PDF, true], [JPEG, true], [PNG, true], [WEBP, true], [GIF, false], [FALSO, false]] as const) {
      expect(attachmentTypeAllowed('DIAGNOSTICO', bytes)).toBe(diagnostico);
    }
  });

  it('a configuração lista os mesmos formatos que o código aceita', () => {
    expect(COMMERCIAL_CONFIG.attachments.proposalMimeTypes).toEqual(['application/pdf']);
    expect([...COMMERCIAL_CONFIG.attachments.diagnosticMimeTypes].sort()).toEqual(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    for (const bytes of [PDF, JPEG, PNG, WEBP]) expect(COMMERCIAL_CONFIG.attachments.diagnosticMimeTypes).toContain(detectAttachmentType(bytes)!.mimeType);
  });
});

describe('attachmentSizeAllowed: limite de 10 MB (R6.2)', () => {
  const sized = (byteLength: number) => ({ byteLength }) as Uint8Array;
  it('1 byte e exatamente 10 MB passam; vazio e 10 MB + 1 byte não', () => {
    expect(attachmentSizeAllowed(sized(0))).toBe(false);
    expect(attachmentSizeAllowed(sized(1))).toBe(true);
    expect(attachmentSizeAllowed(sized(10 * 1024 * 1024))).toBe(true);
    expect(attachmentSizeAllowed(sized(10 * 1024 * 1024 + 1))).toBe(false);
  });
  it('o limite do código e o da configuração são o mesmo', () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(10 * 1024 * 1024);
    expect(COMMERCIAL_CONFIG.attachments.maxFileBytes).toBe(MAX_ATTACHMENT_BYTES);
  });
});

describe('canAttachProposal: Etapa aceita pelo Tipo_de_Etapa (R6.4)', () => {
  it.each<[StageType, boolean]>([['RP', true], ['REUNIAO_MARCADA', false], ['RD', false], ['GANHO', false], ['PERDIDO', false], ['OUTRA', false]])(
    'Etapa classificada %s → %s (o nome da Etapa não é consultado)', (stageType, accepted) => {
      expect(canAttachProposal(stageType, 'Proposta')).toBe(accepted);
      expect(canAttachProposal(stageType, 'Qualquer nome')).toBe(accepted);
    },
  );

  it('em Ganho_Vigente aceita; GANHO sem vigência (cancelado ou legado) não', () => {
    expect(canAttachProposal('GANHO', 'Fechado/Ganho', true)).toBe(true);
    expect(canAttachProposal('GANHO', 'Fechado/Ganho', false)).toBe(false);
  });

  it('NAO_CLASSIFICADA (ou sem tipo) mantém a regra antiga pelo nome, só nela', () => {
    for (const stageType of ['NAO_CLASSIFICADA', undefined] as const) {
      expect(canAttachProposal(stageType, 'Proposta')).toBe(true);
      expect(canAttachProposal(stageType, 'PROPOSTA comercial')).toBe(true);
      expect(canAttachProposal(stageType, 'Diagnóstico')).toBe(false);
    }
  });
});

describe('canAttachDiagnosticDocument: quando o documento do diagnóstico é aceito (R6.5, R6.6, D-57)', () => {
  const ok = (stageType: StageType, createdDirectlyInRp = false, over: Partial<{ meetingType: 'RD' | 'RP'; meetingHidden: boolean }> = {}) =>
    canAttachDiagnosticDocument({ meetingType: 'RD', meetingHidden: false, stageType, createdDirectlyInRp, ...over });

  it.each<[StageType, boolean, boolean]>([
    ['REUNIAO_MARCADA', false, true], ['RD', false, true], ['RP', true, true], ['RP', false, false],
    ['GANHO', false, false], ['PERDIDO', false, false], ['OUTRA', false, false], ['NAO_CLASSIFICADA', false, false], ['NAO_CLASSIFICADA', true, false],
  ])('reunião RD visível com o Card em %s (criado direto na RP: %s) → %s', (stageType, direto, aceito) => {
    expect(ok(stageType, direto)).toBe(aceito);
  });

  it('reunião RP ou oculta é recusada em qualquer Etapa', () => {
    for (const stageType of ['REUNIAO_MARCADA', 'RD', 'RP'] as StageType[]) {
      expect(ok(stageType, true, { meetingType: 'RP' })).toBe(false);
      expect(ok(stageType, true, { meetingHidden: true })).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Rotas reais: extensão e Content-Type do cliente são ignorados; mensagens com a Etapa aceita e com os formatos.
// ---------------------------------------------------------------------------------------------------------------------
const P_PROPOSTA = { id: 'c1', purpose: 'PROPOSTA' };
const P_DOC = { id: 'c1', meetingId: 'm1' };
const T0 = new Date('2027-03-01T13:00:00Z');
const form = (bytes: Uint8Array, name: string, type: string) => { const f = new FormData(); f.set('file', new File([bytes], name, { type })); return new Request('http://x', { method: 'POST', body: f }); };
const postProposta = async (bytes: Uint8Array, name = 'proposta.pdf', type = 'application/pdf') => { const r = await (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).POST(form(bytes, name, type), { params: P_PROPOSTA }); return { status: r.status, body: (await r.json()) as any }; };
const postDoc = async (bytes: Uint8Array, name = 'diagnostico.pdf', type = 'application/pdf') => { const r = await (await import('@/app/api/cards/[id]/meetings/[meetingId]/document/route')).POST(form(bytes, name, type), { params: P_DOC }); return { status: r.status, body: (await r.json()) as any }; };
function card(stageType: string, name: string, over: Record<string, unknown> = {}) {
  world.own['card.findUnique'] = () => cardFixture(over, { stageType, name });
}

beforeEach(() => {
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.saved = [];
  world.meeting = { id: 'm1', cardId: 'c1', type: 'RD', scheduledAt: T0, heldAt: T0, notes: null, hiddenAt: null, createdAt: T0 };
  world.own = {
    'cardMeeting.findFirst': () => world.meeting,
    'cardDocumentAttachment.count': () => 0,
    'cardDocumentAttachment.findFirst': () => null,
    'cardDocumentAttachment.findUnique': () => null,
    'cardDocumentAttachment.deleteMany': () => ({ count: 0 }),
    'cardDocumentAttachment.create': ({ data }: any) => { world.writes.push('create'); world.saved.push(data); return { id: 'd1', createdAt: T0, ...data }; },
    'cardActivity.create': () => { world.writes.push('activity'); return {}; },
  };
  card('RP', 'Proposta');
});

describe('rotas: o formato vem da assinatura, nunca da extensão nem do Content-Type (R6.2)', () => {
  it('conteúdo falso com extensão .pdf e tipo de PDF é recusado nas duas finalidades (415)', async () => {
    expect((await postProposta(FALSO, 'proposta.pdf', 'application/pdf')).status).toBe(415);
    card('RD', 'Diagnóstico');
    expect((await postDoc(FALSO, 'diagnostico.pdf', 'application/pdf')).status).toBe(415);
    expect(world.writes).toEqual([]);
  });

  it('conteúdo falso com Content-Type de imagem e extensão de imagem é recusado (415)', async () => {
    card('RD', 'Diagnóstico');
    for (const [name, type] of [['foto.png', 'image/png'], ['foto.jpg', 'image/jpeg'], ['foto.webp', 'image/webp']]) {
      expect((await postDoc(FALSO, name, type)).status).toBe(415);
    }
    expect(world.writes).toEqual([]);
  });

  it('o mimeType gravado vem da assinatura, mesmo com extensão e tipo trocados', async () => {
    card('RD', 'Diagnóstico');
    for (const [bytes, mimeType] of [[PDF, 'application/pdf'], [JPEG, 'image/jpeg'], [PNG, 'image/png'], [WEBP, 'image/webp']] as const) {
      world.saved = [];
      const r = await postDoc(bytes, 'arquivo.txt', 'text/plain');
      expect(r.status).toBe(201);
      expect(world.saved[0].mimeType).toBe(mimeType);
    }
  });

  it('proposta: imagem válida é recusada (só PDF); PDF com extensão e tipo de imagem é aceito', async () => {
    expect((await postProposta(PNG, 'proposta.pdf', 'application/pdf')).status).toBe(415);
    const r = await postProposta(PDF, 'proposta.png', 'image/png');
    expect(r.status).toBe(201);
    expect(world.saved[0].mimeType).toBe('application/pdf');
  });

  it('GIF e outros formatos → 415 com a lista de formatos aceitos do diagnóstico', async () => {
    card('RD', 'Diagnóstico');
    const r = await postDoc(GIF, 'animacao.gif', 'image/gif');
    expect(r.status).toBe(415);
    expect(r.body.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(r.body.error).toMatch(/PDF, JPG, PNG ou WebP/);
    card('RP', 'Proposta');
    const proposta = await postProposta(GIF, 'animacao.gif', 'image/gif');
    expect(proposta.status).toBe(415);
    expect(proposta.body.error).toMatch(/PDF/);
  });

  it('10 MB exatos são aceitos e 10 MB + 1 byte → 413 FILE_TOO_LARGE, nas duas finalidades', async () => {
    card('RD', 'Diagnóstico');
    expect((await postDoc(bytesOf(10 * 1024 * 1024))).status).toBe(201);
    const docGrande = await postDoc(bytesOf(10 * 1024 * 1024 + 1));
    expect(docGrande.status).toBe(413);
    expect(docGrande.body.code).toBe('FILE_TOO_LARGE');
    card('RP', 'Proposta');
    expect((await postProposta(bytesOf(10 * 1024 * 1024))).status).toBe(201);
    expect((await postProposta(bytesOf(10 * 1024 * 1024 + 1))).status).toBe(413);
  });
});

describe('rotas: Etapa aceita por finalidade e mensagem que a informa (R6.4, R6.5, R6.6)', () => {
  it.each([['REUNIAO_MARCADA', 'Reunião marcada'], ['RD', 'Diagnóstico'], ['PERDIDO', 'Perdido'], ['OUTRA', 'Outra']])('proposta com o Card em %s → 400 informando RP ou ganho vigente', async (stageType, name) => {
    card(stageType, name);
    const r = await postProposta(PDF);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/RP/);
    expect(r.body.error).toMatch(/ganho vigente/);
    expect(world.writes).toEqual([]);
  });

  it('proposta: RP aceita; Ganho_Vigente aceita; Ganho cancelado recusa; o nome "Proposta" numa Etapa OUTRA não vale', async () => {
    expect((await postProposta(PDF)).status).toBe(201);
    card('GANHO', 'Ganho', { commercialEvents: [{ type: 'CLOSED_WON', occurredAt: T0 }] });
    expect((await postProposta(PDF)).status).toBe(201);
    card('GANHO', 'Ganho', { cancelledAt: T0, commercialEvents: [{ type: 'CLOSED_WON', occurredAt: T0 }, { type: 'CANCELLED', occurredAt: T0 }] });
    expect((await postProposta(PDF)).status).toBe(400);
    card('OUTRA', 'Proposta');
    expect((await postProposta(PDF)).status).toBe(400);
  });

  it('proposta em Etapa NAO_CLASSIFICADA segue pelo nome da Etapa (compatibilidade)', async () => {
    card('NAO_CLASSIFICADA', 'Proposta');
    expect((await postProposta(PDF)).status).toBe(201);
    card('NAO_CLASSIFICADA', 'Diagnóstico');
    expect((await postProposta(PDF)).status).toBe(400);
  });

  it.each([['REUNIAO_MARCADA', false], ['RD', false], ['RP', true]])('diagnóstico aceito com o Card em %s (criado direto na RP: %s)', async (stageType, direto) => {
    card(stageType, stageType, { createdDirectlyInRp: direto });
    expect((await postDoc(PDF)).status).toBe(201);
  });

  it.each([['RP', false], ['GANHO', false], ['PERDIDO', false], ['OUTRA', false], ['NAO_CLASSIFICADA', true]])('diagnóstico com o Card em %s (direto: %s) → 422 com as Etapas aceitas na mensagem', async (stageType, direto) => {
    card(stageType, 'Reunião de diagnóstico', { createdDirectlyInRp: direto });
    const r = await postDoc(PDF);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('MEETING_DOCUMENT_NOT_ALLOWED');
    expect(r.body.error).toMatch(/Reunião marcada/);
    expect(r.body.error).toMatch(/Reunião de diagnóstico/);
    expect(world.writes).toEqual([]);
  });

  it('diagnóstico em reunião RP ou oculta → 422 sem gravar', async () => {
    card('RD', 'Diagnóstico');
    world.meeting = { ...world.meeting, type: 'RP' };
    expect((await postDoc(PDF)).status).toBe(422);
    world.meeting = { ...world.meeting, type: 'RD', hiddenAt: T0 };
    expect((await postDoc(PDF)).status).toBe(422);
    expect(world.writes).toEqual([]);
  });

  it('o diagnóstico não entra na rota da proposta: finalidade DIAGNOSTICO em attachment/[purpose] → 400', async () => {
    const r = await (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).POST(form(PDF, 'd.pdf', 'application/pdf'), { params: { id: 'c1', purpose: 'DIAGNOSTICO' } });
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe('UNKNOWN_ATTACHMENT_PURPOSE');
  });
});
// Cobertura restaurada do antigo tests/funnel/attachment.test.ts (rota `attachment/route.ts` removida): auxiliares ainda
// usados pelas rotas atuais e cabeçalhos seguros da leitura do PDF.
describe('auxiliares do PDF da proposta (ainda usados pelas rotas)', () => {
  it('looksLikePdf detecta o PDF pelo conteúdo, não pelo nome', () => {
    expect(looksLikePdf(PDF)).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode('<html></html>'))).toBe(false);
    expect(looksLikePdf(new TextEncoder().encode('MZ\u0090\u0000'))).toBe(false);
  });
  it('sanitizePdfFileName tira caminho e aspas, completa a extensão e limita o tamanho', () => {
    expect(sanitizePdfFileName('../../etc/passwd')).toBe('passwd.pdf');
    expect(sanitizePdfFileName('Proposta "Cliente".pdf')).toBe('Proposta Cliente.pdf');
    expect(sanitizePdfFileName('')).toBe('proposta.pdf');
    expect(sanitizePdfFileName('a'.repeat(300) + '.pdf').length).toBeLessThanOrEqual(114);
  });
  it('contentDisposition tem nome ASCII de reserva e nome UTF-8', () => {
    const h = contentDisposition('Proposta Ação.pdf', true);
    expect(h).toContain('attachment; filename="Proposta Acao.pdf"');
    expect(h).toContain("filename*=UTF-8''Proposta%20A%C3%A7%C3%A3o.pdf");
    expect(contentDisposition('a.pdf', false).startsWith('inline')).toBe(true);
  });
});
describe('GET attachment/[purpose]: cabeçalhos seguros e metadados sem conteúdo', () => {
  const versao = { id: 'd1', version: 1, fileName: 'Proposta.pdf', mimeType: 'application/pdf', sizeBytes: PDF.byteLength, createdAt: T0, data: Buffer.from(PDF) };
  const get = async (qs = '') => (await import('@/app/api/cards/[id]/attachment/[purpose]/route')).GET(new Request(`http://x/${qs}`), { params: P_PROPOSTA });
  it('baixa o PDF com tipo, disposição, nosniff e no-store', async () => {
    world.own['cardDocumentAttachment.findFirst'] = () => versao;
    const res = await get('?download=1');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(PDF))).toBe(true);
  });
  it('?meta=1 devolve os metadados sem o binário; sem anexo → 404', async () => {
    const { data: _data, ...meta } = versao;
    world.own['cardDocumentAttachment.findMany'] = () => [meta];
    const body = await (await get('?meta=1')).json();
    expect(body.attachment.fileName).toBe('Proposta.pdf');
    expect(JSON.stringify(body)).not.toContain('"data"');
    world.own['cardDocumentAttachment.findMany'] = () => [];
    world.own['cardDocumentAttachment.findFirst'] = () => null;
    expect((await get('?meta=1')).status).toBe(404);
    expect((await get()).status).toBe(404);
  });
});
