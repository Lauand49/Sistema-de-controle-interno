/** Regras do anexo em PDF da proposta de um card (puro; usado pela API e pelos testes). */

/** Limite do arquivo. Fica no banco (BYTEA), então mantemos modesto. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** O PDF começa com "%PDF-" (a especificação admite até 1024 bytes de lixo antes do cabeçalho). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  return head.includes('%PDF-');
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
