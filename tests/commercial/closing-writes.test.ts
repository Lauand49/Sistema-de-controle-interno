/**
 * Escritas do Fechamento pela rota `move` e pelo repositório comercial reais, com o Prisma simulado (sem banco):
 * - PERDIDO → GANHO (decisão aprovada): só entra se todas as validações passam; tudo antes de qualquer escrita; falha
 *   do Projeto não deixa escrita (a reversão é simulada pela transação do teste; a atomicidade REAL é a tarefa 10.3);
 * - `RP_CONCLUDED.metadata.attachmentVersion` (6.7/7.8);
 * - `hasProposalPdf` vem só de `CardDocumentAttachment` PROPOSTA (3.10, D-59);
 * - `unitCode` chega ao gate e Etapa sem classificação → GANHO é Fechamento no funil misto.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommercialOrg } from '../access/support/commercial-personas';
import { cardFixture } from '../access/support/commercial-mocks';
const world = vi.hoisted(() => ({ session: null as string | null, fake: null as any, orgDown: false, own: {} as Record<string, (a: any) => unknown>, writes: [] as string[], data: [] as any[], attempted: 0, legacyReads: 0, at: 'rp', card: {} as Record<string, unknown>, phases: [] as any[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/auth', () => ({ auth: async () => (world.session ? { user: { id: world.session } } : null) }));
vi.mock('@/lib/users', async (orig) => ({ ...(await orig<typeof import('@/lib/users')>()), findUserDTO: async (id: string) => (await import('../access/support/commercial-mocks')).userDTOFor(world, id) }));
vi.mock('@/lib/prisma', async () => (await import('../access/support/commercial-mocks')).makePrismaMock(world));
vi.mock('@/lib/execucao/repository', () => ({ createProjectFromCardPlan: vi.fn(), cancelProjectByCommercialReversal: vi.fn() }));
const T0 = new Date('2027-03-01T13:00:00.000Z');
const hora = (h: number) => new Date(T0.getTime() + h * 3_600_000);
const money = (value: string) => ({ toFixed: () => value });
const fase = (id: string, name: string, order: number, stageType: string, isFinal = false) => ({ id, name, order, stageType, isFinal, pipeId: 'pipe1', fields: [] as unknown[] });
const FUNIL = [fase('reu', 'Reunião marcada', 0, 'REUNIAO_MARCADA'), fase('rd', 'Diagnóstico', 1, 'RD'), fase('rp', 'Proposta', 2, 'RP'), fase('ganho', 'Fechado/Ganho', 3, 'GANHO', true), fase('perdido', 'Perdido', 4, 'PERDIDO', true)];
const MISTO = [fase('prosp', 'Prospecção', 0, 'NAO_CLASSIFICADA'), fase('rd', 'Diagnóstico', 1, 'RD'), fase('rp', 'Proposta', 2, 'RP'), fase('contrato', 'Contrato', 3, 'NAO_CLASSIFICADA'), fase('ganho', 'Fechado/Ganho', 4, 'GANHO', true), fase('perdido', 'Perdido', 5, 'PERDIDO', true)];
const reuniaoRp = { id: 'm1', type: 'RP', scheduledAt: T0, heldAt: T0, hiddenAt: null, document: null };
const pdf = (version: number, purpose = 'PROPOSTA') => ({ id: `d${version}${purpose}`, version, purpose, fileName: `v${version}.pdf`, createdAt: T0 });
/** Aplica `where`, `orderBy` e `take` simples de um `include` às linhas, como o Prisma faria. */
function aplicar(rows: any[], arg: any) {
  if (!arg || arg === true) return rows;
  let out = rows.filter((row) => Object.entries(arg.where ?? {}).every(([key, value]) => value === undefined || row[key] === value));
  if (arg.orderBy?.version === 'desc') out = [...out].sort((a, b) => b.version - a.version);
  return arg.take ? out.slice(0, arg.take) : out;
}
const eventosPerdido = (original = '1000.00') => [
  { id: 'e1', type: 'RP_CONCLUDED', occurredAt: hora(0), valueAfter: money(original) },
  { id: 'e2', type: 'CLOSED_WON', occurredAt: hora(1), valueAfter: money(original) },
  { id: 'e3', type: 'REOPENED', occurredAt: hora(2), valueAfter: null },
  { id: 'e4', type: 'LOST', occurredAt: hora(3), valueAfter: null },
];
const mover = async (target: string, extra: Record<string, unknown> = {}) => {
  const { PATCH } = await import('@/app/api/cards/[id]/move/route');
  const r = await PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ targetPhaseId: target, ...extra }) }), { params: { id: 'c1' } });
  return { status: r.status, body: (await r.json()) as any };
};
const nomes = (r: { body: any }) => (r.body.missingFields as { name: string }[]).map((f) => f.name);
const eventos = () => world.data.filter((item) => item.event).map((item) => item.event);
beforeEach(async () => {
  vi.clearAllMocks();
  world.fake = createCommercialOrg();
  world.session = 'ass';
  world.orgDown = false;
  world.writes = [];
  world.data = [];
  world.attempted = 0;
  world.legacyReads = 0;
  world.at = 'perdido';
  world.card = {};
  world.phases = FUNIL;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
  vi.mocked(createProjectFromCardPlan).mockImplementation((async () => { world.writes.push('project'); return {}; }) as any);
  const cliente = () => new Proxy({}, { get: (_t, model: string) => new Proxy({}, { get: (_t2, method: string) => async (args: any) => { const handler = world.own[`${model}.${method}`]; return handler ? handler(args) : method === 'findMany' ? [] : null; } }) });
  world.own = {
    'card.findUnique': (args: any) => {
      const phase = world.phases.find((item) => item.id === world.at);
      const card: any = cardFixture({ phaseId: world.at, updatedAt: T0, ...world.card }, { ...phase, pipe: { unit: { code: 'NEGOCIOS' } } });
      return { ...card, meetings: aplicar(card.meetings, args?.include?.meetings), documentAttachments: aplicar(card.documentAttachments, args?.include?.documentAttachments) };
    },
    'phase.findUnique': ({ where }: any) => world.phases.find((item) => item.id === where.id) ?? null,
    'phase.findMany': () => world.phases,
    'commercialEvent.findMany': () => (world.card.commercialEvents as any[]) ?? [],
    'cardAttachment.findUnique': () => { world.legacyReads++; return { id: 'legado' }; },
    'cardMeeting.findMany': () => ((world.card.meetings as any[]) ?? []).filter((meeting) => !meeting.hiddenAt).map((meeting) => ({
      type: meeting.type, scheduledAt: meeting.scheduledAt, heldAt: meeting.heldAt,
      document: meeting.document ? { id: meeting.document.id } : null,
    })),
    'card.updateMany': ({ data }: any) => { world.writes.push('card.updateMany'); world.data.push({ cardUpdate: data }); return { count: 1 }; },
    'card.update': ({ data }: any) => { world.writes.push('card.update'); world.data.push({ cardUpdate: data }); return {}; },
    'commercialEvent.create': ({ data }: any) => { world.writes.push('commercialEvent.create'); world.data.push({ event: data }); return {}; },
    'commercialEvent.update': () => { world.writes.push('FORBIDDEN update'); return {}; },
    'commercialEvent.delete': () => { world.writes.push('FORBIDDEN delete'); return {}; },
    'cardActivity.create': ({ data }: any) => { world.writes.push('activity'); world.data.push({ activity: data }); return {}; },
    // Transação simulada: ao lançar, descarta tudo o que foi escrito (o Postgres real faz isso na tarefa 10.3).
    $transaction: async (cb: any) => {
      const w = world.writes.length;
      const d = world.data.length;
      try { return await cb(cliente()); } catch (error) { world.attempted = world.writes.length - w; world.writes.length = w; world.data.length = d; throw error; }
    },
  };
});
const prontoParaGanhar = (over: Record<string, unknown> = {}) => ({
  documentAttachments: [pdf(1)],
  projectPlan: { confirmed: true, units: [] },
  originalProposalValue: money('1000.00'),
  commercialEvents: eventosPerdido(),
  ...over,
});
describe('PERDIDO → GANHO: sucesso (decisão aprovada)', () => {
  it('grava só CLOSED_WON (sem LOST nem REOPENED), PHASE_CHANGE e Projeto, preserva o valor original e o Primeiro_Fechamento', async () => {
    world.card = prontoParaGanhar();
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(200);
    const gravados = eventos();
    expect(gravados.map((e) => e.type)).toEqual(['CLOSED_WON']);
    expect(gravados[0]).toMatchObject({ actorId: 'ass', fromPhaseId: 'perdido', toPhaseId: 'ganho', justification: null });
    expect(gravados[0].valueBefore.toFixed(2)).toBe('1000.00');
    expect(gravados[0].valueAfter.toFixed(2)).toBe('1000.00');
    expect(gravados[0].metadata).toBeUndefined();
    const atualizacao = world.data.find((item) => item.cardUpdate).cardUpdate;
    expect(atualizacao.phaseId).toBe('ganho');
    expect('originalProposalValue' in atualizacao).toBe(false);
    expect(atualizacao.finalNegotiatedValue.toFixed(2)).toBe('1000.00');
    expect(world.data.find((item) => item.activity).activity).toMatchObject({ type: 'PHASE_CHANGE', userId: 'ass' });
    expect(world.writes).toEqual(['card.updateMany', 'commercialEvent.create', 'activity', 'project']);
    expect(world.writes.some((w) => w.startsWith('FORBIDDEN'))).toBe(false);
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    expect(createProjectFromCardPlan).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createProjectFromCardPlan).mock.calls[0][3]).toEqual({ id: 'ass', name: 'Pessoa ass', capacity: 'COMMERCIAL_EDITOR', delegatedById: null });
  });
  it('Card perdido que nunca concluiu a RP: congela o original informado e grava RP_CONCLUDED (com a versão do PDF) e CLOSED_WON', async () => {
    world.card = prontoParaGanhar({ originalProposalValue: null, finalNegotiatedValue: null, commercialEvents: [{ id: 'e4', type: 'LOST', occurredAt: hora(3), valueAfter: null }], documentAttachments: [pdf(1), pdf(2)] });
    const r = await mover('ganho', { originalProposalValue: '1000.00', finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(200);
    expect(eventos().map((e) => e.type)).toEqual(['RP_CONCLUDED', 'CLOSED_WON']);
    expect(eventos()[0].metadata).toEqual({ attachmentVersion: 2 });
    expect(world.data.find((item) => item.cardUpdate).cardUpdate.originalProposalValue.toFixed(2)).toBe('1000.00');
  });
  it('valor final diferente do original com justificativa: grava a justificativa no CLOSED_WON', async () => {
    world.card = prontoParaGanhar();
    const r = await mover('ganho', { finalNegotiatedValue: '900.00', justification: 'Desconto negociado na reabertura.' });
    expect(r.status).toBe(200);
    expect(eventos()[0]).toMatchObject({ type: 'CLOSED_WON', justification: 'Desconto negociado na reabertura.' });
  });
});
describe('PERDIDO → GANHO: qualquer validação que falha deixa o Card em PERDIDO, sem nenhuma escrita', () => {
  const semEscritas = async () => {
    expect(world.writes).toEqual([]);
    expect(world.data).toEqual([]);
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    expect(createProjectFromCardPlan).not.toHaveBeenCalled();
  };
  it.each([
    ['PDF da proposta', { documentAttachments: [] }, { finalNegotiatedValue: '1000.00' }, 'proposal-pdf'],
    ['plano confirmado', { projectPlan: { confirmed: false, units: [] } }, { finalNegotiatedValue: '1000.00' }, 'confirmed-plan'],
    ['valor final', {}, {}, 'final-value'],
    ['valor original', { originalProposalValue: null, commercialEvents: [] }, { finalNegotiatedValue: '1000.00' }, 'original-value'],
  ])('falta %s → 422 PHASE_GATE_VALIDATION_FAILED com a pendência e zero escritas', async (_nome, card, corpo, pendencia) => {
    world.card = prontoParaGanhar(card);
    const simulacao = await mover('ganho', { ...corpo, dryRun: true });
    expect(simulacao.body.ready).toBe(false);
    expect(nomes(simulacao)).toContain(pendencia);
    const r = await mover('ganho', corpo);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(nomes(r)).toContain(pendencia);
    await semEscritas();
  });
  it('valor final diferente do original sem justificativa → 422 JUSTIFICATION_REQUIRED do engine, zero escritas', async () => {
    world.card = prontoParaGanhar();
    const r = await mover('ganho', { finalNegotiatedValue: '900.00' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('JUSTIFICATION_REQUIRED');
    await semEscritas();
  });
  it('justificativa de 1.001 caracteres → 422 JUSTIFICATION_REQUIRED (ou 400 do esquema), zero escritas', async () => {
    world.card = prontoParaGanhar();
    const r = await mover('ganho', { finalNegotiatedValue: '900.00', justification: 'x'.repeat(1001) });
    expect([400, 422]).toContain(r.status);
    await semEscritas();
  });
  it('quem não pode fechar → 403, zero escritas', async () => {
    world.card = prontoParaGanhar();
    world.session = 'outro';
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(403);
    await semEscritas();
  });
  it('falha do Projeto (erro qualquer): a transação lança, o que foi escrito é descartado e a resposta não é 200', async () => {
    world.card = prontoParaGanhar();
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    vi.mocked(createProjectFromCardPlan).mockImplementation((async () => { throw new Error('falha ao criar o Projeto'); }) as any);
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(500);
    // O Projeto é a última escrita: antes dele houve card, evento e atividade; todos descartados com a transação.
    expect(world.attempted).toBe(3);
    expect(world.writes).toEqual([]);
    expect(world.data).toEqual([]);
  });
  it('plano ausente na criação do Projeto (ExecucaoError NO_CONFIRMED_PLAN) → 422 com a pendência de plano e zero escritas', async () => {
    world.card = prontoParaGanhar();
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    vi.mocked(createProjectFromCardPlan).mockImplementation((async () => { throw Object.assign(new Error('sem plano'), { name: 'ExecucaoError', code: 'NO_CONFIRMED_PLAN' }); }) as any);
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(world.writes).toEqual([]);
    expect(world.data).toEqual([]);
  });
});
describe('RP_CONCLUDED.metadata.attachmentVersion (6.7, R6.7)', () => {
  it('a primeira saída da RP grava a versão ATUAL do PDF (a maior), e o CLOSED_WON não leva metadata', async () => {
    world.at = 'rp';
    world.card = { meetings: [reuniaoRp], documentAttachments: [pdf(1), pdf(3), pdf(2)], projectPlan: { confirmed: true, units: [] } };
    const r = await mover('ganho', { originalProposalValue: '1000.00', finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(200);
    const [rp, fechamento] = eventos();
    expect([rp.type, fechamento.type]).toEqual(['RP_CONCLUDED', 'CLOSED_WON']);
    expect(rp.metadata).toEqual({ attachmentVersion: 3 });
    expect(fechamento.metadata).toBeUndefined();
  });
  it('o PDF de diagnóstico (purpose DIAGNOSTICO) e o anexo legado não entram na versão gravada', async () => {
    world.at = 'rp';
    world.card = { meetings: [reuniaoRp], documentAttachments: [pdf(1), pdf(9, 'DIAGNOSTICO')], projectPlan: { confirmed: true, units: [] } };
    await mover('ganho', { originalProposalValue: '1000.00', finalNegotiatedValue: '1000.00' });
    expect(eventos()[0].metadata).toEqual({ attachmentVersion: 1 });
    expect(world.legacyReads).toBe(0);
  });
  it('RP já concluída antes (Card reaberto): nenhum novo RP_CONCLUDED nem nova versão gravada', async () => {
    world.at = 'rp';
    world.card = { meetings: [reuniaoRp], documentAttachments: [pdf(1), pdf(2)], projectPlan: { confirmed: true, units: [] }, originalProposalValue: money('1000.00'), commercialEvents: eventosPerdido().slice(0, 3) };
    await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(eventos().map((e) => e.type)).toEqual(['CLOSED_WON']);
  });
});

describe('PDF novo de proposta em etapa NAO_CLASSIFICADA (3.2, 7.13, R7.8, D-59)', () => {
  it('a versão PROPOSTA atual atende ao dryRun e à movimentação real; não lê nem depende de CardAttachment legado', async () => {
    const legado = (name: string, order: number, id: string, final = false) => fase(id, name, order, 'NAO_CLASSIFICADA', final);
    world.phases = [legado('Proposta', 0, 'proposta'), legado('Fechado/Ganho', 1, 'ganho', true)];
    world.at = 'proposta';
    world.card = { documentAttachments: [pdf(1)] };
    world.own['cardAttachment.findUnique'] = () => { world.legacyReads++; return { id: 'legado-de-teste' }; };

    const sim = await mover('ganho', { dryRun: true });
    expect(sim.status).toBe(200);
    expect(sim.body).toMatchObject({ ready: true, attachment: { required: true, present: true } });
    expect(world.legacyReads).toBe(0);
    expect(world.writes).toEqual([]);

    const real = await mover('ganho');
    expect(real.status).toBe(200);
    expect(world.legacyReads).toBe(0);
    expect(world.writes).toContain('card.update');
  });
});

describe('Fechamento transacional: validações e fatos de reunião', () => {
  it('reconfere o plano confirmado dentro da transação antes de criar o Projeto', async () => {
    world.at = 'rp';
    world.card = { meetings: [reuniaoRp], documentAttachments: [pdf(1)], projectPlan: { confirmed: true, units: [] }, originalProposalValue: money('1000.00') };
    const readCard = world.own['card.findUnique'];
    let reads = 0;
    world.own['card.findUnique'] = (args: any) => {
      const card = readCard(args) as any;
      reads += 1;
      return reads === 2 ? { ...card, projectPlan: { ...card.projectPlan, confirmed: false } } : card;
    };
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(r.body.error).toMatch(/plano do projeto/i);
    expect(world.writes).toEqual([]);
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    expect(createProjectFromCardPlan).not.toHaveBeenCalled();
  });

  it('erro conhecido de unidade do plano retorna orientação corrigível; falha inesperada permanece 500', async () => {
    world.at = 'rp';
    world.card = { meetings: [reuniaoRp], documentAttachments: [pdf(1)], projectPlan: { confirmed: true, units: [] }, originalProposalValue: money('1000.00') };
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    vi.mocked(createProjectFromCardPlan).mockImplementation((async () => { throw Object.assign(new Error('unidade ausente'), { name: 'ExecucaoError', code: 'UNIT_NOT_FOUND' }); }) as any);
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: 'PHASE_GATE_VALIDATION_FAILED' });
    expect(r.body.error).toMatch(/atualize o plano do projeto e confirme novamente/i);
    expect(JSON.stringify(r.body)).not.toMatch(/ExecucaoError|UNIT_NOT_FOUND|unidade ausente/);
    expect(world.writes).toEqual([]);
  });

  it('loadMeetingFacts lê somente reuniões visíveis e não carrega o binário do documento', async () => {
    const { loadMeetingFacts } = await import('@/lib/commercial/repository');
    const findMany = vi.fn().mockResolvedValue([{ type: 'RD', scheduledAt: T0, heldAt: T0, document: { id: 'doc1' } }]);
    const facts = await loadMeetingFacts({ cardMeeting: { findMany } } as any, 'c1');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { cardId: 'c1', hiddenAt: null },
      select: { type: true, scheduledAt: true, heldAt: true, document: { select: { id: true } } },
    }));
    expect(facts).toEqual([{ type: 'RD', scheduledAt: T0.toISOString(), heldAt: T0.toISOString(), hasDocument: true }]);
  });
});
describe('hasProposalPdf vem só de CardDocumentAttachment PROPOSTA (3.10, D-59)', () => {
  const rpPronta = (documentAttachments: unknown[]) => { world.at = 'rp'; world.card = { meetings: [reuniaoRp], documentAttachments, projectPlan: { confirmed: true, units: [] } }; };
  const corpo = { originalProposalValue: '1000.00', finalNegotiatedValue: '1000.00' };
  it('só anexo legado, só PDF de diagnóstico ou linha sem versão válida: a exigência NÃO é atendida (rota e repositório) e o legado nem é lido', async () => {
    for (const linhas of [[], [pdf(1, 'DIAGNOSTICO')], [{ ...pdf(1), version: null }], [{ ...pdf(0) }]]) {
      rpPronta(linhas);
      const simulacao = await mover('ganho', { ...corpo, dryRun: true });
      expect(simulacao.body.ready).toBe(false);
      expect(nomes(simulacao)).toContain('proposal-pdf');
      expect(simulacao.body.attachment).toEqual({ required: true, present: false });
      const real = await mover('ganho', corpo);
      expect(real.status).toBe(422);
      expect(world.writes).toEqual([]);
    }
    expect(world.legacyReads).toBe(0);
  });
  it('qualquer versão nova da proposta atende a exigência', async () => {
    rpPronta([pdf(4), pdf(2)]);
    const simulacao = await mover('ganho', { ...corpo, dryRun: true });
    expect(simulacao.body.ready).toBe(true);
    expect(simulacao.body.attachment).toEqual({ required: true, present: true });
  });
});
describe('funil comercial misto: unitCode e Etapa sem classificação → GANHO', () => {
  beforeEach(() => { world.phases = MISTO; world.at = 'contrato'; });
  it('a simulação lista plano e valor final como pendências; com tudo, o Fechamento é real (CLOSED_WON, PHASE_CHANGE e Projeto)', async () => {
    world.card = {};
    const simulacao = await mover('ganho', { dryRun: true });
    expect(simulacao.body.ready).toBe(false);
    expect(nomes(simulacao)).toEqual(expect.arrayContaining(['confirmed-plan', 'final-value']));
    const recusa = await mover('ganho');
    expect(recusa.status).toBe(422);
    expect(world.writes).toEqual([]);
    world.card = { projectPlan: { confirmed: true, units: [] } };
    const r = await mover('ganho', { finalNegotiatedValue: '1500.00' });
    expect(r.status).toBe(200);
    expect(eventos().map((e) => e.type)).toEqual(['CLOSED_WON']);
    expect(world.writes).toEqual(['card.updateMany', 'commercialEvent.create', 'activity', 'project']);
  });
  it('o unitCode do funil chega ao gate: o mesmo salto que é barrado na unidade de vendas passa na operacional', async () => {
    world.at = 'prosp';
    const vendas = await mover('ganho', { dryRun: true });
    expect(nomes(vendas)).toContain('skipped-RD');
    // Funil da unidade GENTE (operacional): o servidor lê o código da unidade do funil do Card.
    const original = world.own['card.findUnique'];
    world.own['card.findUnique'] = (args) => ({ ...(original(args) as any), phase: { ...(world.phases.find((item) => item.id === 'prosp')), pipe: { unit: { code: 'GENTE' } } } });
    world.session = 'outro';
    const operacional = await mover('ganho', { dryRun: true });
    expect(operacional.status).toBe(200);
    expect(nomes(operacional)).not.toContain('skipped-RD');
  });
});
describe('D-75 confirmada: funil comercial misto, origem NAO_CLASSIFICADA não chega a GANHO pulando RD/RP oficiais', () => {
  const MISTO_RP = [fase('prosp', 'Prospecção', 0, 'NAO_CLASSIFICADA'), fase('rd', 'Diagnóstico', 1, 'RD'), fase('analise', 'Análise interna', 2, 'NAO_CLASSIFICADA'), fase('rp', 'Proposta', 3, 'RP'), fase('ganho', 'Fechado/Ganho', 4, 'GANHO', true), fase('perdido', 'Perdido', 5, 'PERDIDO', true)];
  const pronto = { projectPlan: { confirmed: true, units: [] }, documentAttachments: [pdf(1)] };
  const corpo = { finalNegotiatedValue: '1500.00' };
  beforeEach(() => { world.phases = MISTO; world.at = 'prosp'; world.card = pronto; });
  it('(a) pula RD e RP: dryRun e movimentação real recusam com skipped-RD (422) e nada é gravado', async () => {
    const simulacao = await mover('ganho', { ...corpo, dryRun: true });
    expect(simulacao.body.ready).toBe(false);
    expect(nomes(simulacao)).toContain('skipped-RD');
    const r = await mover('ganho', corpo);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(nomes(r)).toContain('skipped-RD');
    expect(world.writes).toEqual([]);
    expect(world.data).toEqual([]);
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    expect(createProjectFromCardPlan).not.toHaveBeenCalled();
  });
  it('(a) pula só a RP (origem legada entre RD e RP): skipped-RP no dryRun e no 422, sem escrita', async () => {
    world.phases = MISTO_RP;
    world.at = 'analise';
    const simulacao = await mover('ganho', { ...corpo, dryRun: true });
    expect(nomes(simulacao)).toContain('skipped-RP');
    expect(nomes(simulacao)).not.toContain('skipped-RD');
    const r = await mover('ganho', corpo);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('PHASE_GATE_VALIDATION_FAILED');
    expect(nomes(r)).toContain('skipped-RP');
    expect(world.writes).toEqual([]);
    expect(world.data).toEqual([]);
  });
  it('(b) etapa seguinte que não pula (a própria RD) continua permitida, no dryRun e na movimentação real', async () => {
    const simulacao = await mover('rd', { dryRun: true });
    expect(simulacao.status).toBe(200);
    expect(nomes(simulacao)).not.toContain('skipped-RD');
    const r = await mover('rd');
    expect(r.status).toBe(200);
    expect(world.writes.length).toBeGreaterThan(0);
    expect(eventos().map((e) => e.type)).not.toContain('CLOSED_WON');
  });
  it('(c) createdDirectlyInRp isenta só a RD: prosp → ganho ainda é barrado pela RP', async () => {
    world.card = { ...pronto, createdDirectlyInRp: true };
    const simulacao = await mover('ganho', { ...corpo, dryRun: true });
    expect(nomes(simulacao)).not.toContain('skipped-RD');
    expect(nomes(simulacao)).toContain('skipped-RP');
    const r = await mover('ganho', corpo);
    expect(r.status).toBe(422);
    expect(nomes(r)).toContain('skipped-RP');
    expect(world.writes).toEqual([]);
  });
  it('(e) PERDIDO → GANHO direto no funil misto continua permitido com as validações de Fechamento', async () => {
    world.at = 'perdido';
    world.card = prontoParaGanhar();
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(200);
    expect(eventos().map((e) => e.type)).toEqual(['CLOSED_WON']);
    const { createProjectFromCardPlan } = await import('@/lib/execucao/repository');
    expect(createProjectFromCardPlan).toHaveBeenCalledTimes(1);
  });
  it('(e) PERDIDO → GANHO que falha uma validação no funil misto não grava nada', async () => {
    world.at = 'perdido';
    world.card = prontoParaGanhar({ projectPlan: { confirmed: false, units: [] } });
    const r = await mover('ganho', { finalNegotiatedValue: '1000.00' });
    expect(r.status).toBe(422);
    expect(nomes(r)).toContain('confirmed-plan');
    expect(world.writes).toEqual([]);
    expect(world.data).toEqual([]);
  });
});
