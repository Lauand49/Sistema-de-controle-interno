/**
 * Caixa de notificações: leitura e marcação como lida, sempre restritas à própria pessoa.
 * O `userId` vem da sessão (nunca do cliente). Campos de e-mail não saem da API.
 */
import 'server-only';
import { prisma } from '@/lib/prisma';

export interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string | null;
  projectId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface InboxDTO {
  notifications: NotificationDTO[];
  unreadCount: number;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export function parseInboxLimit(raw: string | null): number {
  const n = raw === null ? NaN : Number(raw);
  if (!Number.isInteger(n) || n < 1) return DEFAULT_LIMIT;
  return Math.min(n, MAX_LIMIT);
}

export async function listInbox(
  userId: string,
  opts: { unreadOnly?: boolean; limit?: number } = {},
): Promise<InboxDTO> {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId, ...(opts.unreadOnly ? { readAt: null } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: opts.limit ?? DEFAULT_LIMIT,
      select: { id: true, type: true, title: true, body: true, projectId: true, readAt: true, createdAt: true },
    }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  return {
    notifications: rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      projectId: r.projectId,
      readAt: r.readAt ? r.readAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    })),
    unreadCount,
  };
}

/**
 * Marca como lida. Devolve `false` se a notificação não existe ou é de outra pessoa
 * (a rota responde 404 nos dois casos, sem revelar a existência). Idempotente.
 */
export async function markNotificationRead(userId: string, id: string): Promise<boolean> {
  const own = await prisma.notification.findFirst({ where: { id, userId }, select: { id: true } });
  if (!own) return false;
  await prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
  return true;
}
