/**
 * Armazenamento em memória e manipuladores do Prisma simulado para as propriedades de anexos (P8, P16, P19, P20), usados
 * com `makePrismaMock` de `tests/access/support/commercial-mocks.ts`. Sem `vi`: o `vi.mock` fica em cada arquivo de teste.
 */
export interface StoredAttachment {
  id: string;
  cardId: string;
  purpose: 'PROPOSTA' | 'DIAGNOSTICO';
  meetingId: string | null;
  version: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  data: Buffer;
  createdAt: Date;
}

export interface AttachmentStore {
  rows: StoredAttachment[];
  /** Escritas que NUNCA devem ocorrer ao anexar (Card, eventos comerciais) ou ao excluir (qualquer exclusão). */
  forbidden: string[];
  /** Leituras da tabela do anexo legado (`CardAttachment`), que o fluxo novo nunca consulta (D-59). */
  legacyReads: string[];
  activities: number;
}

export const newStore = (): AttachmentStore => ({ rows: [], forbidden: [], legacyReads: [], activities: 0 });

const T0 = new Date('2027-03-01T13:00:00Z');

/** Aplica `where` simples (`cardId`, `purpose`, `version`, `meetingId`) às linhas guardadas. */
function matching(store: AttachmentStore, where: Record<string, unknown> = {}) {
  return store.rows.filter((row) => (['cardId', 'purpose', 'version', 'meetingId'] as const).every((key) => where[key] === undefined || (row as any)[key] === where[key]));
}

export function attachmentHandlers(store: AttachmentStore): Record<string, (args: any) => unknown> {
  const forbid = (name: string) => () => { store.forbidden.push(name); return name.endsWith('updateMany') ? { count: 0 } : {}; };
  let sequence = 0;
  return {
    'cardDocumentAttachment.count': ({ where }: any) => matching(store, where).length,
    'cardDocumentAttachment.findFirst': ({ where, orderBy }: any) => {
      const rows = matching(store, where).sort((a, b) => (orderBy?.version === 'desc' ? b.version - a.version : a.version - b.version));
      return rows[0] ?? null;
    },
    'cardDocumentAttachment.findMany': ({ where }: any) => matching(store, where).sort((a, b) => b.version - a.version),
    'cardDocumentAttachment.findUnique': ({ where }: any) => matching(store, where)[0] ?? null,
    'cardDocumentAttachment.deleteMany': ({ where }: any) => {
      const gone = matching(store, where);
      store.rows = store.rows.filter((row) => !gone.includes(row));
      return { count: gone.length };
    },
    'cardDocumentAttachment.create': ({ data }: any) => {
      const row: StoredAttachment = { id: `a${++sequence}`, createdAt: T0, meetingId: null, ...data };
      store.rows.push(row);
      return row;
    },
    'cardActivity.create': () => { store.activities++; return {}; },
    // Exclusões: o PDF da proposta nunca é excluído.
    'cardDocumentAttachment.delete': forbid('cardDocumentAttachment.delete'),
    'cardAttachment.delete': forbid('cardAttachment.delete'),
    'cardAttachment.deleteMany': forbid('cardAttachment.deleteMany'),
    // Anexar nunca mexe em valores nem em eventos comerciais do Card.
    'card.update': forbid('card.update'),
    'card.updateMany': forbid('card.updateMany'),
    'commercialEvent.create': forbid('commercialEvent.create'),
    'commercialEvent.update': forbid('commercialEvent.update'),
    'commercialEvent.delete': forbid('commercialEvent.delete'),
    // O anexo legado nunca é lido nem contado pelo fluxo novo.
    'cardAttachment.findUnique': () => { store.legacyReads.push('findUnique'); return { id: 'legado' }; },
    'cardAttachment.findFirst': () => { store.legacyReads.push('findFirst'); return { id: 'legado' }; },
    'cardAttachment.count': () => { store.legacyReads.push('count'); return 1; },
  };
}

/** PDF pequeno e distinto por `seed`, para provar que cada versão guarda o próprio conteúdo. */
export const pdfBytes = (seed: number[]): Uint8Array => new Uint8Array([...new TextEncoder().encode('%PDF-1.7\n'), ...seed]);

export function formWith(bytes: Uint8Array, name = 'arquivo.pdf', type = 'application/pdf'): Request {
  const form = new FormData();
  form.set('file', new File([bytes], name, { type }));
  return new Request('http://x', { method: 'POST', body: form });
}
