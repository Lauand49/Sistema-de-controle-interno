import type { StageType } from '@/lib/stage-type';

export const COMMERCIAL_CONFIG = {
  salesUnitCode: 'NEGOCIOS',
  stageLabels: {
    REUNIAO_MARCADA: 'Reunião marcada',
    RD: 'Reunião de diagnóstico',
    RP: 'Reunião de proposta',
    GANHO: 'Fechado / ganho',
    PERDIDO: 'Perdido',
    OUTRA: 'Outra etapa',
    NAO_CLASSIFICADA: 'Não classificada',
  } satisfies Record<StageType, string>,
  meetingTypes: ['RD', 'RP'] as const,
  meetingLabels: {
    scheduled: 'Marcada',
    held: 'Realizada',
    hide: 'Ocultar reunião',
  },
  fields: {
    meetingDate: 'meeting_date',
    meetingTime: 'meeting_time',
    diagnosticConclusions: 'diagnostic_conclusions',
    proposalValue: 'proposal_value',
    finalValue: 'final_value',
    closingDate: 'closing_date',
    /** Apelido do funil antigo para a data de fechamento (ver lib/funnel-template.ts). */
    legacyClosingDate: 'contract_signed_date',
    proposalValidity: 'proposal_validity',
    proposalSentDate: 'proposal_sent_date',
  },
  attachments: {
    proposalPurpose: 'PROPOSTA',
    diagnosticPurpose: 'DIAGNOSTICO',
    maxProposalVersions: 20,
    maxFileBytes: 10 * 1024 * 1024,
    diagnosticMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const,
    proposalMimeTypes: ['application/pdf'] as const,
  },
  maxJustificationLength: 1_000,
  defaultSalesStages: [
    { stageType: 'REUNIAO_MARCADA', name: 'Reunião marcada', isFinal: false },
    { stageType: 'RD', name: 'Diagnóstico', isFinal: false },
    { stageType: 'RP', name: 'Proposta', isFinal: false },
    { stageType: 'GANHO', name: 'Fechado/Ganho', isFinal: true },
    { stageType: 'PERDIDO', name: 'Perdido', isFinal: true },
  ] satisfies readonly { stageType: StageType; name: string; isFinal: boolean }[],
} as const;

/** Nomes dos campos de fechamento (valor final e data de fechamento, incluindo o apelido antigo). */
export const CLOSING_FIELD_NAMES: readonly string[] = [
  COMMERCIAL_CONFIG.fields.finalValue,
  COMMERCIAL_CONFIG.fields.closingDate,
  COMMERCIAL_CONFIG.fields.legacyClosingDate,
];
