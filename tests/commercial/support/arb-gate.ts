/**
 * Geradores e construtores do gate de movimentação (tarefas 3.5 a 3.10, Spec fluxo-comercial-funil-dashboard).
 * Um arquivo por área, para não conflitar com `arb-commercial.ts` (motor de decisão).
 * Sem Prisma, sem rede e sem relógio: tudo é puro e determinístico por semente.
 */
import fc from 'fast-check';
import type { FlowPhase } from '@/lib/funnel-gate';
import type { CardGateFacts, CardGateMeetingFact } from '@/lib/commercial/types';
import { STAGE_TYPES, type StageType } from '@/lib/stage-type';

export const CLASSIFIED_TYPES: readonly StageType[] = STAGE_TYPES.filter((type) => type !== 'NAO_CLASSIFICADA');
export const UNIQUE_TYPES: readonly StageType[] = ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO'];

export const WHEN = '2026-12-01T13:00:00.000Z';

export type GateMeeting = CardGateMeetingFact & { hiddenAt: string | null };

export function meeting(type: 'RD' | 'RP', overrides: Partial<GateMeeting> = {}): GateMeeting {
  return { type, scheduledAt: null, heldAt: null, hasDocument: false, hiddenAt: null, ...overrides };
}

export function facts(overrides: Partial<CardGateFacts> = {}): CardGateFacts {
  return {
    fieldValues: {}, hasProposalPdf: false, confirmedPlan: false, originalProposalValue: null, finalNegotiatedValue: null,
    createdDirectlyInRp: false, meetings: [], gainCurrent: false, legacyWon: false, ...overrides,
  };
}

/** Fatos com TODO requisito comercial atendido (reuniões RD/RP realizadas, diagnóstico, PDF, valores, plano). */
export function satisfiedFacts(overrides: Partial<CardGateFacts> = {}): CardGateFacts {
  return facts({
    fieldValues: { diagnostic_conclusions: 'Diagnóstico concluído' },
    hasProposalPdf: true,
    confirmedPlan: true,
    originalProposalValue: '1000.00',
    finalNegotiatedValue: '900.00',
    meetings: [meeting('RD', { scheduledAt: WHEN, heldAt: WHEN, hasDocument: true }), meeting('RP', { scheduledAt: WHEN, heldAt: WHEN })],
    ...overrides,
  });
}

/** Etapas na ordem dada. `names` é opcional: o nome nunca deve importar para Etapa classificada. */
export function buildPhases(types: readonly StageType[], names?: readonly string[]): FlowPhase[] {
  return types.map((stageType, index) => ({
    id: `p${index}`,
    name: names?.[index] ?? `etapa-${index}`,
    order: index,
    stageType,
    isFinal: stageType === 'GANHO' || stageType === 'PERDIDO',
    fields: [],
  }));
}

// ───────────────────────────── geradores ─────────────────────────────

/** Nomes de Etapa: textos livres, vazios, em outro idioma e os nomes que o código antigo reconhecia. */
export const arbPhaseName: fc.Arbitrary<string> = fc.oneof(
  fc.string({ maxLength: 24 }),
  fc.fullUnicodeString({ maxLength: 12 }),
  fc.constant(''),
  fc.constantFrom(
    'Diagnóstico', 'diagnostico', 'Proposta', 'PROPOSTA', 'Fechado/Ganho', 'Ganho', 'Perdido', 'PERDIDO', 'Reunião marcada',
    'Meeting', 'Discovery', 'Negociação', 'Pré-diagnóstico', 'Proposta comercial',
  ),
);

export const arbMoneyText: fc.Arbitrary<string> = fc.oneof(
  fc.integer({ min: 1, max: 5_000_000 }).map((cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`),
  fc.constantFrom('0.00', '-1.00', '', '   ', 'abc', '10', '10,00', '1.234,56'),
);

export const arbMeetingFact: fc.Arbitrary<GateMeeting> = fc.record({
  type: fc.constantFrom<'RD' | 'RP'>('RD', 'RP'),
  scheduledAt: fc.constantFrom<string | null>(null, WHEN),
  heldAt: fc.constantFrom<string | null>(null, WHEN),
  hasDocument: fc.boolean(),
  hiddenAt: fc.constantFrom<string | null>(null, null, WHEN), // oculta com menos frequência
});

const arbDiagnosticText = fc.constantFrom<string | undefined>(undefined, '', '   ', '\t\n', 'Diagnóstico registrado');

export const arbFacts: fc.Arbitrary<CardGateFacts> = fc.record({
  fieldValues: arbDiagnosticText.map((text) => (text === undefined ? {} : { diagnostic_conclusions: text })),
  hasProposalPdf: fc.boolean(),
  confirmedPlan: fc.boolean(),
  originalProposalValue: fc.oneof(fc.constant(null), arbMoneyText),
  finalNegotiatedValue: fc.oneof(fc.constant(null), arbMoneyText),
  createdDirectlyInRp: fc.boolean(),
  meetings: fc.array(arbMeetingFact, { maxLength: 4 }),
  gainCurrent: fc.boolean(),
  legacyWon: fc.boolean(),
});

/** Fatos aleatórios ou todos atendidos: garante que a recusa vem da regra testada e não de algo faltando por acaso. */
export const arbFactsOrSatisfied: fc.Arbitrary<CardGateFacts> = fc.oneof(arbFacts, fc.constant(satisfiedFacts()));

/**
 * Sequência de Tipos_de_Etapa de um funil classificado: os tipos únicos aparecem no máximo uma vez
 * (como exige `validatePipeStageTypes`) e OUTRA pode se repetir. A ordem é livre.
 */
export const arbClassifiedFunnelTypes: fc.Arbitrary<StageType[]> = fc
  .array(fc.constantFrom<StageType>(...CLASSIFIED_TYPES), { minLength: 2, maxLength: 9 })
  .map((types) => {
    const seen = new Set<StageType>();
    return types.filter((type) => {
      if (type === 'OUTRA') return true;
      if (seen.has(type)) return false;
      seen.add(type);
      return true;
    });
  })
  .filter((types) => types.length >= 2);

/** Funil padrão da SciTec com OUTRA opcional depois da RP, nomes livres. */
export const arbStandardFunnel: fc.Arbitrary<FlowPhase[]> = fc
  .record({ withOutra: fc.boolean(), names: fc.array(arbPhaseName, { minLength: 6, maxLength: 6 }) })
  .map(({ withOutra, names }) => {
    const types: StageType[] = withOutra
      ? ['REUNIAO_MARCADA', 'RD', 'RP', 'OUTRA', 'GANHO', 'PERDIDO']
      : ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO'];
    return buildPhases(types, names);
  });
