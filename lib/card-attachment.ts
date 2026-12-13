/** Regras puras de formato, finalidade e compatibilidade dos anexos de Cards. */

import { STAGE_NOT_CLASSIFIED_RP, type StageType } from '@/lib/stage-type';

/** Limite do arquivo. Fica no banco (BYTEA), então mantemos modesto. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export type AttachmentPurpose = 'PROPOSTA' | 'DIAGNOSTICO';
export interface DetectedAttachmentType {
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  extension: '.pdf' | '.jpg' | '.png' | '.webp';
}

/** Detects supported file types from bytes, never trusting a browser-provided extension or MIME type. */
export function detectAttachmentType(bytes: Uint8Array): DetectedAttachmentType | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return { mimeType: 'application/pdf', extension: '.pdf' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: '.jpg' };
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { mimeType: 'image/png', extension: '.png' };
  }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return { mimeType: 'image/webp', extension: '.webp' };
  }
  return null;
}

export function attachmentTypeAllowed(purpose: AttachmentPurpose, bytes: Uint8Array): boolean {
  const detected = detectAttachmentType(bytes);
  return !!detected && (purpose === 'DIAGNOSTICO' || detected.mimeType === 'application/pdf');
}

export function attachmentSizeAllowed(bytes: Uint8Array): boolean {
  return bytes.byteLength > 0 && bytes.byteLength <= MAX_ATTACHMENT_BYTES;
}

export function canAttachProposal(stageType: StageType | undefined, phaseName: string, gainCurrent = false): boolean {
  if (gainCurrent) return true;
  if (!stageType || stageType === 'NAO_CLASSIFICADA') return isProposalPhaseName(phaseName);
  return stageType === 'RP';
}

export type ProposalExtractionDecision =
  | { ok: true }
  | { ok: false; code: typeof STAGE_NOT_CLASSIFIED_RP; status: 422 }
  | { ok: false; code: 'STAGE_NOT_RP'; status: 400 };

/**
 * D-70 (R8.2, R8.15): a leitura do PDF por IA só vale em Etapa classificada como RP. Decide só pelo tipo, nunca pelo nome.
 * Etapa sem classificação (`NAO_CLASSIFICADA`, `null` ou `undefined`), mesmo chamada "Proposta", recebe 422
 * `STAGE_NOT_CLASSIFIED_RP`; outra Etapa classificada recebe 400. A rota aplica esta decisão antes de reservar cota e de
 * gravar atividade. É exceção explícita a R1.3 e R7.8 (o anexo, ao contrário, segue `canAttachProposal`).
 */
export function canExtractProposal(stageType: string | null | undefined): ProposalExtractionDecision {
  if (stageType === 'RP') return { ok: true };
  if (!stageType || stageType === 'NAO_CLASSIFICADA') return { ok: false, code: STAGE_NOT_CLASSIFIED_RP, status: 422 };
  return { ok: false, code: 'STAGE_NOT_RP', status: 400 };
}

export function canAttachDiagnosticDocument(input: {
  meetingType: 'RD' | 'RP';
  meetingHidden: boolean;
  stageType: StageType;
  createdDirectlyInRp: boolean;
}): boolean {
  if (input.meetingType !== 'RD' || input.meetingHidden) return false;
  return input.stageType === 'REUNIAO_MARCADA' || input.stageType === 'RD' ||
    (input.stageType === 'RP' && input.createdDirectlyInRp);
}

/** O PDF começa com "%PDF-" (a especificação admite até 1024 bytes de lixo antes do cabeçalho). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const start = Math.min(bytes.length, 1024);
  for (let offset = 0; offset <= start - 5; offset += 1) {
    if (bytes[offset] === 0x25 && bytes[offset + 1] === 0x50 && bytes[offset + 2] === 0x44 && bytes[offset + 3] === 0x46 && bytes[offset + 4] === 0x2d) return true;
  }
  return false;
}

/** Nome seguro para guardar/exibir: sem caminho, sem controle, com extensão .pdf, até 120 caracteres. */
export function sanitizePdfFileName(raw: string | null | undefined): string {
  const base = String(raw ?? '')
    .replace(/[\\/]+/g, '/')
    .split('/')
    .pop()!
    .replace(/[\u0000-\u001f\u007f"<>:|?*]/g, '')
    .trim();
  const stem = base.replace(/\.pdf$/i, '').trim().slice(0, 110) || 'proposta';
  return `${stem}.pdf`;
}

/** Cabeçalho Content-Disposition (RFC 6266/5987) com nome ASCII de reserva e nome UTF-8. */
export function contentDisposition(fileName: string, download: boolean): string {
  const ascii = fileName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** O anexo só é aceito enquanto o card está na fase Proposta. */
export function isProposalPhaseName(name: string): boolean {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('proposta');
}
