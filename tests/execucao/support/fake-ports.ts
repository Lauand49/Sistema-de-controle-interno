/** Dublês em memória das portas do módulo de execução (tarefa 6.1). */
import type {
  CardValueReader,
  ConfirmedCardPlan,
  ExecucaoPorts,
  PlanReader,
  ProposalPdfReader,
  ProposalPdfRef,
} from '@/lib/execucao/ports';

export class FakePlanReader implements PlanReader {
  readonly calls: string[] = [];
  constructor(private plans: Record<string, ConfirmedCardPlan | null> = {}) {}

  set(cardId: string, plan: ConfirmedCardPlan | null): void {
    this.plans[cardId] = plan;
  }

  async readConfirmedPlan(cardId: string): Promise<ConfirmedCardPlan | null> {
    this.calls.push(cardId);
    return this.plans[cardId] ?? null;
  }
}

export class FakeCardValueReader implements CardValueReader {
  constructor(private values: Record<string, string | null> = {}) {}

  set(cardId: string, value: string | null): void {
    this.values[cardId] = value;
  }

  async readFinalNegotiatedValue(cardId: string): Promise<string | null> {
    return this.values[cardId] ?? null;
  }
}

export class FakeProposalPdfReader implements ProposalPdfReader {
  constructor(private pdfs: Record<string, ProposalPdfRef | null> = {}) {}

  set(cardId: string, ref: ProposalPdfRef | null): void {
    this.pdfs[cardId] = ref;
  }

  async readCurrentProposalPdf(cardId: string): Promise<ProposalPdfRef | null> {
    return this.pdfs[cardId] ?? null;
  }
}

export function makeFakePorts(overrides: Partial<ExecucaoPorts> = {}): ExecucaoPorts & {
  plans: FakePlanReader;
  values: FakeCardValueReader;
  proposalPdfs: FakeProposalPdfReader;
} {
  return {
    plans: new FakePlanReader(),
    values: new FakeCardValueReader(),
    proposalPdfs: new FakeProposalPdfReader(),
    ...overrides,
  } as ReturnType<typeof makeFakePorts>;
}
