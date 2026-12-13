/**
 * Contrato das portas reais da execução (tarefas 6.5 e 6.11; R9.2, R10.12, R6.10, D-47, D-59), com banco simulado em
 * memória que aplica `where`, `orderBy` e `include` como o Prisma. Sem fallback para o `CardAttachment` legado.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardValueReader, ConfirmedCardPlan, PlanReader, ProposalPdfReader, ProposalPdfRef } from '@/lib/execucao/ports';
const db = vi.hoisted(() => ({ plan: null as any, card: null as any, docs: [] as any[], projects: [] as any[], legacyReads: 0 }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    cardProjectPlan: {
      findUnique: async ({ where, include }: any) => {
        if (!db.plan || db.plan.cardId !== where.cardId) return null;
        const order = include?.units?.orderBy?.order;
        const units = [...db.plan.units].sort((a, b) => (order === 'desc' ? b.order - a.order : a.order - b.order));
        return { ...db.plan, units };
      },
    },
    card: { findUnique: async ({ where }: any) => (db.card && db.card.id === where.id ? db.card : null) },
    cardDocumentAttachment: {
      findFirst: async ({ where, orderBy }: any) => {
        const rows = db.docs.filter((d) => d.cardId === where.cardId && d.purpose === where.purpose);
        const sorted = orderBy?.version === 'desc' ? [...rows].sort((a, b) => b.version - a.version) : rows;
        return sorted[0] ?? null;
      },
    },
    project: { findFirst: async ({ where }: any) => [...db.projects].filter((p) => p.cardId === where.cardId).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null },
    cardAttachment: { findUnique: async () => { db.legacyReads++; return { fileName: 'legado.pdf' }; }, findFirst: async () => { db.legacyReads++; return { fileName: 'legado.pdf' }; } },
  },
}));
const D = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const unidade = (code: string, order: number, over: Record<string, unknown> = {}) => ({ order, plannedSize: order + 1, dueDate: D(`2027-0${order + 4}-10`), unit: { code }, ...over });
beforeEach(() => {
  db.plan = null; db.card = null; db.docs = []; db.projects = []; db.legacyReads = 0;
});
describe('commercialPlanReader.readConfirmedPlan', () => {
  it('null sem plano, com plano em rascunho, sem prazo geral ou sem unidades', async () => {
    const { commercialPlanReader } = await import('@/lib/commercial/execucao-ports');
    expect(await commercialPlanReader.readConfirmedPlan('c1')).toBeNull();
    db.plan = { cardId: 'c1', confirmed: false, generalDueDate: D('2027-09-01'), units: [unidade('DESIGN', 1)] };
    expect(await commercialPlanReader.readConfirmedPlan('c1')).toBeNull();
    db.plan = { cardId: 'c1', confirmed: true, generalDueDate: null, units: [unidade('DESIGN', 1)] };
    expect(await commercialPlanReader.readConfirmedPlan('c1')).toBeNull();
    db.plan = { cardId: 'c1', confirmed: true, generalDueDate: D('2027-09-01'), units: [] };
    expect(await commercialPlanReader.readConfirmedPlan('c1')).toBeNull();
  });
  it('null se alguma unidade confirmada não tem tamanho de equipe ou prazo (nunca completa com valor padrão)', async () => {
    const { commercialPlanReader } = await import('@/lib/commercial/execucao-ports');
    db.plan = { cardId: 'c1', confirmed: true, generalDueDate: D('2027-09-01'), units: [unidade('DESIGN', 1), unidade('DADOS', 2, { plannedSize: null })] };
    expect(await commercialPlanReader.readConfirmedPlan('c1')).toBeNull();
    db.plan.units = [unidade('DESIGN', 1, { dueDate: null })];
    expect(await commercialPlanReader.readConfirmedPlan('c1')).toBeNull();
  });
  it('plano confirmado: unidades na ordem, com unitCode, plannedSize, dueDate e o prazo geral', async () => {
    const { commercialPlanReader } = await import('@/lib/commercial/execucao-ports');
    db.plan = { cardId: 'c1', confirmed: true, generalDueDate: D('2027-09-01'), units: [unidade('DADOS', 2), unidade('DESIGN', 1)] };
    const plan = (await commercialPlanReader.readConfirmedPlan('c1')) as ConfirmedCardPlan;
    expect(plan.cardId).toBe('c1');
    expect(plan.generalDueDate).toEqual(D('2027-09-01'));
    expect(plan.units.map((u) => [u.unitCode, u.plannedSize, u.dueDate])).toEqual([['DESIGN', 2, D('2027-05-10')], ['DADOS', 3, D('2027-06-10')]]);
    expect(await commercialPlanReader.readConfirmedPlan('outro')).toBeNull();
  });
});
describe('commercialCardValueReader.readFinalNegotiatedValue', () => {
  it('texto decimal com ponto e duas casas; null sem valor ou sem Card', async () => {
    const { commercialCardValueReader } = await import('@/lib/commercial/execucao-ports');
    const decimal = (n: number) => ({ toFixed: (d: number) => n.toFixed(d) });
    db.card = { id: 'c1', finalNegotiatedValue: decimal(1500) };
    expect(await commercialCardValueReader.readFinalNegotiatedValue('c1')).toBe('1500.00');
    db.card.finalNegotiatedValue = decimal(0.5);
    expect(await commercialCardValueReader.readFinalNegotiatedValue('c1')).toBe('0.50');
    db.card.finalNegotiatedValue = null;
    expect(await commercialCardValueReader.readFinalNegotiatedValue('c1')).toBeNull();
    expect(await commercialCardValueReader.readFinalNegotiatedValue('inexistente')).toBeNull();
  });
});
describe('commercialProposalPdfReader.readCurrentProposalPdf', () => {
  const doc = (version: number, purpose = 'PROPOSTA', cardId = 'c1') => ({ cardId, purpose, version, fileName: `v${version}-${purpose}.pdf` });
  beforeEach(() => { db.projects = [{ id: 'p1', cardId: 'c1', createdAt: 1 }, { id: 'p2', cardId: 'c1', createdAt: 2 }]; });
  it('escolhe a versão mais recente da PROPOSTA (ignora outros propósitos e outros Cards) e liga ao projeto mais recente', async () => {
    const { commercialProposalPdfReader } = await import('@/lib/commercial/execucao-ports');
    db.docs = [doc(1), doc(3), doc(2), doc(9, 'DIAGNOSTICO'), doc(7, 'PROPOSTA', 'c2')];
    expect(await commercialProposalPdfReader.readCurrentProposalPdf('c1')).toEqual({ href: '/api/projects/p2/proposal', fileName: 'v3-PROPOSTA.pdf' });
  });
  it('sem versão nova devolve null e NÃO cai no CardAttachment legado (D-47, D-59)', async () => {
    const { commercialProposalPdfReader } = await import('@/lib/commercial/execucao-ports');
    db.docs = [doc(9, 'DIAGNOSTICO')];
    expect(await commercialProposalPdfReader.readCurrentProposalPdf('c1')).toBeNull();
    expect(db.legacyReads).toBe(0);
  });
  it('a função de bytes também usa só a versão mais recente e devolve null sem versão', async () => {
    const { readCurrentProposalPdfFile } = await import('@/lib/commercial/execucao-ports');
    db.docs = [{ ...doc(1), sizeBytes: 3, data: Buffer.from('a') }, { ...doc(2), sizeBytes: 5, data: Buffer.from('novo!') }];
    const file = await readCurrentProposalPdfFile('c1');
    expect(file).toMatchObject({ fileName: 'v2-PROPOSTA.pdf', sizeBytes: 5 });
    expect(Buffer.from(file!.data).toString()).toBe('novo!');
    db.docs = [];
    expect(await readCurrentProposalPdfFile('c1')).toBeNull();
    expect(db.legacyReads).toBe(0);
  });
});
describe('forma das portas (tipos de lib/execucao/ports.ts)', () => {
  it('commercialExecucaoPorts satisfaz ExecucaoPorts e cada resultado tem a forma do contrato', async () => {
    const { commercialExecucaoPorts } = await import('@/lib/commercial/execucao-ports');
    const plans: PlanReader = commercialExecucaoPorts.plans;
    const values: CardValueReader = commercialExecucaoPorts.values;
    const pdfs: ProposalPdfReader = commercialExecucaoPorts.proposalPdfs;
    db.plan = { cardId: 'c1', confirmed: true, generalDueDate: D('2027-09-01'), units: [unidade('DESIGN', 1)] };
    db.card = { id: 'c1', finalNegotiatedValue: { toFixed: () => '10.00' } };
    db.docs = [{ cardId: 'c1', purpose: 'PROPOSTA', version: 1, fileName: 'a.pdf' }];
    db.projects = [{ id: 'p1', cardId: 'c1', createdAt: 1 }];
    const plan = (await plans.readConfirmedPlan('c1')) as ConfirmedCardPlan;
    expect(plan.units[0]).toEqual({ unitCode: 'DESIGN', plannedSize: 2, dueDate: expect.any(Date), deliverable: null });
    expect(await values.readFinalNegotiatedValue('c1')).toMatch(/^\d+\.\d{2}$/);
    const ref = (await pdfs.readCurrentProposalPdf('c1')) as ProposalPdfRef;
    expect(Object.keys(ref).sort()).toEqual(['fileName', 'href']);
  });
});
