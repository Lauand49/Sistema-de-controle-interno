import type { StageType } from '@/lib/stage-type';

export type MeetingType = 'RD' | 'RP';
export type CommercialEventType =
  | 'RP_CONCLUDED'
  | 'PLAN_CONFIRMED'
  | 'CLOSED_WON'
  | 'LOST'
  | 'VALUE_ADJUSTED'
  | 'REOPENED'
  | 'CANCELLED'
  | 'MEETING_HIDDEN';

export interface HiddenMeetingSnapshotDTO {
  meetingId: string;
  type: MeetingType;
  scheduledAt: string | null;
  heldAt: string | null;
  hadDocument: boolean;
}

export interface CommercialEventDTO {
  id: string;
  type: CommercialEventType;
  occurredAt: string;
  actorName: string;
  fromPhase: string | null;
  toPhase: string | null;
  valueBefore: string | null;
  valueAfter: string | null;
  justification: string | null;
  meeting?: HiddenMeetingSnapshotDTO | null;
}

export interface ValueHistoryDTO {
  original: {
    value: string;
    confirmedAt: string;
    confirmedBy: string;
    fromAttachmentVersion: number | null;
  } | null;
  current: string | null;
  entries: CommercialEventDTO[];
}

export interface ProjectPlanDTO {
  confirmed: boolean;
  confirmedAt: string | null;
  generalDueDate: string | null;
  units: {
    unitCode: string;
    unitName: string;
    order: number;
    plannedSize: number | null;
    dueDate: string | null;
    source: 'MANUAL' | 'IA_SUGERIDO';
  }[];
}

export interface MeetingDTO {
  id: string;
  /** D-71: reunião de uma negociação já encerrada (antes do último Fechamento ou Reabertura); só pode ser ocultada. */
  roundEnded?: boolean;
  type: MeetingType;
  scheduledAt: string | null;
  heldAt: string | null;
  notes: string | null;
  createdByName: string;
  document: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    uploadedAt: string;
  } | null;
}

export interface CardCommercialDTO {
  events: CommercialEventDTO[];
  valueHistory: ValueHistoryDTO;
  plan: ProjectPlanDTO | null;
  cancelled: boolean;
  legacyWon: boolean;
  /** Ganho vigente (CLOSED_WON, não cancelado, ainda em Etapa de ganho); calculado no servidor. */
  wonActive: boolean;
  proposalVersions: { version: number; fileName: string; uploadedAt: string }[];
  /** `finalPrice` (2 casas) da precificação vinculada ao Card; null se não houver (R8.10, só informativo). */
  pricingFinalPrice: string | null;
}

export interface PlanDraftSuggestionDTO {
  units: { unitCode: string; unitName: string; order: number; evidence: string }[];
}

export interface CardGateMeetingFact {
  type: MeetingType;
  scheduledAt: string | null;
  heldAt: string | null;
  hasDocument: boolean;
}

/** Banco-independent facts consumed by the commercial transition engine. */
export interface CardGateFacts {
  fieldValues: Record<string, unknown>;
  hasProposalPdf: boolean;
  confirmedPlan: boolean;
  originalProposalValue: string | null;
  finalNegotiatedValue: string | null;
  createdDirectlyInRp: boolean;
  meetings: CardGateMeetingFact[];
  gainCurrent: boolean;
  legacyWon: boolean;
}

export interface CommercialPhaseFacts {
  id: string;
  name: string;
  order: number;
  isFinal: boolean;
  stageType: StageType;
  fields: { id: string; name: string; label: string; type: string; required: boolean }[];
}

export interface CommercialEventMetadata {
  justification?: string;
  attachmentVersion?: number;
  meeting?: HiddenMeetingSnapshotDTO;
  [key: string]: unknown;
}

export function serializeEventMetadata(metadata: CommercialEventMetadata | null | undefined): Record<string, unknown> | null {
  if (!metadata || Object.keys(metadata).length === 0) return null;
  return JSON.parse(JSON.stringify(metadata)) as Record<string, unknown>;
}

export function parseEventMetadata(value: unknown): CommercialEventMetadata | null {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value as CommercialEventMetadata;
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as CommercialEventMetadata)
      : null;
  } catch {
    return null;
  }
}
