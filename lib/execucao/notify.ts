/**
 * Notificações do módulo de execução (tarefa 8.3; R9.3-R9.6).
 *
 * - `recordNotifications` grava a Notificacao_Interna NA MESMA transação do evento de negócio.
 * - `flushPendingEmails` tenta o e-mail DEPOIS do commit, nunca lança e nunca toca no estado de negócio.
 * - O envio concreto é injetado (`EmailSender`). Sem provedor (P-1 pendente) usa-se `NoopEmailSender`:
 *   a notificação interna fica gravada e o e-mail permanece `PENDENTE`, sem contar tentativa.
 * - O e-mail leva só o nome do projeto e o link; nunca valores nem notas internas.
 *
 * Sem `server-only` e sem importar o Prisma: o banco chega por parâmetro (`NotifyDb`), o que permite
 * testar sem banco. `PrismaClient` e `Prisma.TransactionClient` são compatíveis estruturalmente.
 */

export interface NotificationInput {
  userId: string;
  /** 'PROJECT_CREATED' | 'STAGE_RELEASED' | ... (ver `NotificationEvent` em recipients.ts). */
  type: string;
  title: string;
  body?: string;
  projectId?: string;
}

export interface EmailSender {
  /** `false` = sem provedor: `flushPendingEmails` não tenta nem conta tentativa. */
  readonly configured?: boolean;
  send(to: string, subject: string, body: string): Promise<void>;
}

/** Sem provedor configurado (P-1): nunca envia. */
export const NoopEmailSender: EmailSender = {
  configured: false,
  async send() {
    throw new Error('EMAIL_NOT_CONFIGURED');
  },
};

/** Estado da fila de e-mail em `Notification.emailStatus`. */
export type EmailStatus = 'PENDENTE' | 'ENVIADO' | 'FALHOU';

/** Máximo de tentativas no TOTAL por notificação (a 1ª conta): 5 envios no máximo. Decisão confirmada (8). */
export const EMAIL_MAX_ATTEMPTS = 5;
/** Tempo máximo de CADA tentativa ao provedor (10 s). Decisão confirmada (8). */
export const EMAIL_SEND_TIMEOUT_MS = 10_000;

export interface PendingNotificationRow {
  id: string;
  title: string;
  emailAttempts: number;
  user: { email: string | null } | null;
  project: { id: string; name: string } | null;
}

/** Subconjunto de `Prisma.TransactionClient`/`PrismaClient` usado aqui. */
export interface NotifyDb {
  notification: {
    createMany(args: {
      data: Array<{
        userId: string;
        type: string;
        title: string;
        body: string | null;
        projectId: string | null;
      }>;
    }): Promise<unknown>;
    findMany(args: {
      where: { emailStatus: { in: EmailStatus[] }; emailAttempts: { lt: number } };
      orderBy: { createdAt: 'asc' };
      take: number;
      select: {
        id: true;
        title: true;
        emailAttempts: true;
        user: { select: { email: true } };
        project: { select: { id: true; name: true } };
      };
    }): Promise<PendingNotificationRow[]>;
    updateMany(args: {
      where: { id: string; emailStatus: { in: EmailStatus[] }; emailAttempts: number };
      data: { emailAttempts: number };
    }): Promise<{ count: number }>;
    update(args: {
      where: { id: string };
      data: { emailStatus: EmailStatus; emailLastError: string | null };
    }): Promise<unknown>;
  };
}

export interface FlushDeps {
  db: NotifyDb;
  /** Origem pública do sistema (ex.: https://sistema.scitecjr.com), para o link do e-mail. */
  baseUrl?: string;
  sendTimeoutMs?: number;
}

/** Grava as notificações internas na transação `tx` do evento. Não deduplica nem resolve destinatários. */
export async function recordNotifications(tx: NotifyDb, inputs: readonly NotificationInput[]): Promise<void> {
  if (inputs.length === 0) return;
  await tx.notification.createMany({
    data: inputs.map((i) => ({
      userId: i.userId,
      type: i.type,
      title: i.title,
      body: i.body ?? null,
      projectId: i.projectId ?? null,
    })),
  });
}

/** Código curto e sem detalhe sensível: nunca guarda a mensagem do provedor. */
export function sanitizeEmailError(err: unknown): string {
  if (err instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(err.name) && err.name !== 'Error') {
    return err.name;
  }
  if (err instanceof Error && err.message === 'SEND_TIMEOUT') return 'SEND_TIMEOUT';
  return 'ERRO_ENVIO';
}

/** E-mail: só nome do projeto e link (P-1). */
export function buildEmailContent(
  row: Pick<PendingNotificationRow, 'title' | 'project'>,
  baseUrl?: string,
): { subject: string; body: string } {
  const subject = row.project ? `[SciTec] ${row.title} — ${row.project.name}` : `[SciTec] ${row.title}`;
  const lines: string[] = [row.title];
  if (row.project) {
    lines.push(`Projeto: ${row.project.name}`);
    const base = (baseUrl ?? '').trim().replace(/\/+$/, '');
    if (base) lines.push(`${base}/projetos/${encodeURIComponent(row.project.id)}`);
  }
  return { subject, body: lines.join('\n') };
}

function withTimeout(p: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('SEND_TIMEOUT')), ms);
  });
  return Promise.race([p, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Tenta o e-mail das notificações `PENDENTE`/`FALHOU` com menos de `EMAIL_MAX_ATTEMPTS` tentativas.
 * Chamar depois do commit. Nunca lança.
 * @returns contagem de enviados e falhos (informativo; zeros em qualquer erro inesperado).
 */
export async function flushPendingEmails(
  sender: EmailSender,
  max: number | undefined,
  deps: FlushDeps,
): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  try {
    if (sender.configured === false) return result;
    const { db } = deps;
    const eligible: EmailStatus[] = ['PENDENTE', 'FALHOU'];
    const rows = await db.notification.findMany({
      where: { emailStatus: { in: eligible }, emailAttempts: { lt: EMAIL_MAX_ATTEMPTS } },
      orderBy: { createdAt: 'asc' },
      take: Math.max(1, max ?? 50),
      select: {
        id: true,
        title: true,
        emailAttempts: true,
        user: { select: { email: true } },
        project: { select: { id: true, name: true } },
      },
    });

    for (const row of rows) {
      try {
        // Reserva a tentativa de forma atômica: duas execuções simultâneas não enviam duas vezes.
        const claim = await db.notification.updateMany({
          where: { id: row.id, emailStatus: { in: eligible }, emailAttempts: row.emailAttempts },
          data: { emailAttempts: row.emailAttempts + 1 },
        });
        if (claim.count === 0) continue;

        const to = row.user?.email?.trim() ?? '';
        let status: EmailStatus;
        let lastError: string | null = null;
        if (!to) {
          status = 'FALHOU';
          lastError = 'SEM_EMAIL';
        } else {
          try {
            const { subject, body } = buildEmailContent(row, deps.baseUrl);
            await withTimeout(sender.send(to, subject, body), deps.sendTimeoutMs ?? EMAIL_SEND_TIMEOUT_MS);
            status = 'ENVIADO';
          } catch (err) {
            status = 'FALHOU';
            lastError = sanitizeEmailError(err);
          }
        }
        await db.notification.update({ where: { id: row.id }, data: { emailStatus: status, emailLastError: lastError } });
        if (status === 'ENVIADO') result.sent += 1;
        else result.failed += 1;
      } catch {
        // Falha ao registrar uma linha não interrompe as demais nem a ação de negócio.
      }
    }
  } catch {
    // Nunca propaga (R9.6).
  }
  return result;
}
