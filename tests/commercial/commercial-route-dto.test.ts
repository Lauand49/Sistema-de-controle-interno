/**
 * Conteúdo do DTO de GET /api/cards/[id]/commercial (tarefa 7.8, R10.11, R13.7, R14.3, R14.8): eventos em ordem
 * cronológica, histórico de valores, plano, marcas de cancelado/legado/ganho vigente e versões do PDF sem binário nem
 * valores de campos do Card. A autorização está em `commercial-detail-access.test.ts` e nos testes de acesso.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({ card: null as any }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api')>()), withUnitOrg: async (actor: unknown) => actor }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'neg' } }) }));
vi.mock('@/lib/users', () => ({ findUserDTO: async () => ({ id: 'neg', name: 'Ana', email: 'a@x', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [] }) }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    phase: { findMany: async () => [{ id: 'rp', name: 'Proposta' }, { id: 'ganho', name: 'Fechado/Ganho' }] },
    pricingProposal: { findUnique: async () => null },
  },
}));
vi.mock('@/lib/commercial/repository', () => ({ loadCommercialCard: async () => world.card }));

const money = (value: string) => ({ toFixed: () => value });
const at = (iso: string) => new Date(iso);
const event = (id: string, type: string, iso: string, over: Record<string, unknown> = {}) => ({ id, type, occurredAt: at(iso), actorNameSnapshot: 'Ana', fromPhaseId: null, toPhaseId: null, valueBefore: null, valueAfter: null, justification: null, metadata: null, ...over });

function card(over: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    title: 'SEGREDO-DO-CARD',
    cancelledAt: null,
    finalNegotiatedValue: money('1200.00'),
    values: [{ value: 'SEGREDO-DE-CAMPO' }],
    phase: { stageType: 'GANHO', pipe: { unit: { code: 'NEGOCIOS' } } },
    commercialEvents: [
      event('e1', 'RP_CONCLUDED', '2027-03-01T10:00:00Z', { fromPhaseId: 'rp', toPhaseId: 'ganho', valueAfter: money('1000.00') }),
      event('e2', 'CLOSED_WON', '2027-03-02T10:00:00Z', { fromPhaseId: 'rp', toPhaseId: 'ganho', valueBefore: money('1000.00'), valueAfter: money('1000.00') }),
      event('e3', 'VALUE_ADJUSTED', '2027-03-03T10:00:00Z', { fromPhaseId: 'ganho', toPhaseId: 'ganho', valueBefore: money('1000.00'), valueAfter: money('1200.00'), justification: 'Escopo ampliado.' }),
    ],
    projectPlan: { confirmed: true, confirmedAt: at('2027-03-01T09:00:00Z'), generalDueDate: at('2027-07-15T12:00:00Z'), units: [{ order: 1, plannedSize: 2, dueDate: at('2027-06-30T12:00:00Z'), source: 'IA_SUGERIDO', unit: { code: 'DESIGN', name: 'Design e Concepção' } }] },
    documentAttachments: [
      { version: 2, fileName: 'v2.pdf', createdAt: at('2027-03-02T09:00:00Z'), data: Buffer.from('BINARIO') },
      { version: 1, fileName: 'v1.pdf', createdAt: at('2027-03-01T09:00:00Z'), data: Buffer.from('BINARIO') },
    ],
    ...over,
  };
}
const get = async () => {
  const { GET } = await import('@/app/api/cards/[id]/commercial/route');
  const res = await GET(new Request('http://x'), { params: { id: 'c1' } });
  return { status: res.status, text: await res.clone().text(), body: (await res.json()) as any, headers: res.headers };
};

beforeEach(() => { world.card = card(); });

describe('GET /api/cards/[id]/commercial: conteúdo', () => {
  it('devolve eventos em ordem, histórico de valores, plano, marcas e versões do PDF, sem binário nem valores de campos', async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    expect(r.body.events.map((e: any) => [e.type, e.fromPhase, e.toPhase])).toEqual([['RP_CONCLUDED', 'Proposta', 'Fechado/Ganho'], ['CLOSED_WON', 'Proposta', 'Fechado/Ganho'], ['VALUE_ADJUSTED', 'Fechado/Ganho', 'Fechado/Ganho']]);
    expect(r.body.valueHistory.original).toMatchObject({ value: '1000.00', confirmedBy: 'Ana' });
    expect(r.body.valueHistory.current).toBe('1200.00');
    expect(r.body.valueHistory.entries.map((e: any) => [e.type, e.valueBefore, e.valueAfter, e.justification])).toEqual([['RP_CONCLUDED', null, '1000.00', null], ['CLOSED_WON', '1000.00', '1000.00', null], ['VALUE_ADJUSTED', '1000.00', '1200.00', 'Escopo ampliado.']]);
    expect(r.body.plan).toEqual({ confirmed: true, confirmedAt: '2027-03-01T09:00:00.000Z', generalDueDate: '2027-07-15', units: [{ unitCode: 'DESIGN', unitName: 'Design e Concepção', order: 1, plannedSize: 2, dueDate: '2027-06-30', source: 'IA_SUGERIDO' }] });
    expect(r.body).toMatchObject({ unitCode: 'NEGOCIOS', cancelled: false, legacyWon: false, wonActive: true });
    expect(r.body.proposalVersions.map((v: any) => v.version)).toEqual([1, 2]);
    expect(r.text).not.toMatch(/BINARIO|SEGREDO|data"/);
  });

  it('Card cancelado: cancelled true e wonActive false; Card legado em GANHO: legacyWon true, sem histórico inventado', async () => {
    world.card = card({ cancelledAt: at('2027-03-04T10:00:00Z') });
    expect((await get()).body).toMatchObject({ cancelled: true, wonActive: false, legacyWon: false });
    world.card = card({ commercialEvents: [], finalNegotiatedValue: null, projectPlan: null, documentAttachments: [] });
    const r = await get();
    expect(r.body).toMatchObject({ legacyWon: true, wonActive: false, plan: null, events: [], proposalVersions: [] });
    expect(r.body.valueHistory).toMatchObject({ original: null, current: null, entries: [] });
  });
});
describe('GET /api/cards/[id]/commercial: histórico de valores pela função pura (3.22, 6.7, 7.8)', () => {
  const rp = (metadata: unknown, over: Record<string, unknown> = {}) => event('e1', 'RP_CONCLUDED', '2027-03-01T10:00:00Z', { fromPhaseId: 'rp', toPhaseId: 'ganho', valueAfter: money('1000.00'), metadata, ...over });
  it('RP_CONCLUDED com metadata.attachmentVersion → original.fromAttachmentVersion (objeto ou texto JSON)', async () => {
    world.card = card({ commercialEvents: [rp({ attachmentVersion: 2 })] });
    expect((await get()).body.valueHistory.original).toMatchObject({ value: '1000.00', fromAttachmentVersion: 2 });
    world.card = card({ commercialEvents: [rp('{"attachmentVersion":3}')] });
    expect((await get()).body.valueHistory.original.fromAttachmentVersion).toBe(3);
  });
  it('evento antigo sem metadata, com metadata sem versão ou inválida → fromAttachmentVersion null (nada é inventado)', async () => {
    for (const metadata of [null, {}, { attachmentVersion: 0 }, { attachmentVersion: '2' }, { attachmentVersion: 1.5 }, 'não é json']) {
      world.card = card({ commercialEvents: [rp(metadata)] });
      const { body } = await get();
      expect(body.valueHistory.original).toMatchObject({ value: '1000.00', fromAttachmentVersion: null });
    }
  });
  it('o anexo legado nunca é consultado: a rota só lê as versões novas do Card (a tabela legada nem existe no Prisma simulado)', async () => {
    world.card = card({ commercialEvents: [rp({ attachmentVersion: 1 })] });
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body.proposalVersions.map((v: any) => v.version)).toEqual([1, 2]);
  });
  it('ordem cronológica com desempate (RP, Fechamento, Ajuste) mesmo com eventos fora de ordem na mesma data, e um registro por mudança', async () => {
    const same = '2027-03-02T10:00:00Z';
    world.card = card({
      finalNegotiatedValue: money('1200.00'),
      commercialEvents: [
        event('e3', 'VALUE_ADJUSTED', same, { valueBefore: money('1000.00'), valueAfter: money('1200.00'), justification: 'Escopo.' }),
        event('e2', 'CLOSED_WON', same, { valueBefore: money('1000.00'), valueAfter: money('1000.00') }),
        event('e1', 'RP_CONCLUDED', same, { valueAfter: money('1000.00') }),
        event('e0', 'PLAN_CONFIRMED', '2027-03-01T10:00:00Z'),
        event('e9', 'REOPENED', '2027-03-05T10:00:00Z'),
      ],
    });
    const { body } = await get();
    expect(body.valueHistory.entries.map((e: any) => e.id)).toEqual(['e1', 'e2', 'e3']);
    expect(body.valueHistory.entries.at(-1).valueAfter).toBe(body.valueHistory.current);
    expect(body.events).toHaveLength(5);
  });
});
