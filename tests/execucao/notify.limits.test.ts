import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  flushPendingEmails,
  EMAIL_MAX_ATTEMPTS,
  EMAIL_SEND_TIMEOUT_MS,
  type EmailSender,
  type EmailStatus,
  type NotifyDb,
} from '@/lib/execucao/notify';

interface Row {
  id: string;
  emailStatus: EmailStatus;
  emailAttempts: number;
  emailLastError: string | null;
  readAt: Date | null;
}

function makeDb(rows: Row[]): NotifyDb {
  return {
    notification: {
      async createMany() {
        return {};
      },
      async findMany({ where, take }) {
        return rows
          .filter((r) => where.emailStatus.in.includes(r.emailStatus) && r.emailAttempts < where.emailAttempts.lt)
          .slice(0, take)
          .map((r) => ({
            id: r.id,
            title: 'Etapa liberada',
            emailAttempts: r.emailAttempts,
            user: { email: 'a@scitecjr.com' },
            project: { id: 'p1', name: 'Projeto X' },
          }));
      },
      async updateMany({ where, data }) {
        const r = rows.find(
          (x) => x.id === where.id && where.emailStatus.in.includes(x.emailStatus) && x.emailAttempts === where.emailAttempts,
        );
        if (!r) return { count: 0 };
        r.emailAttempts = data.emailAttempts;
        return { count: 1 };
      },
      async update({ where, data }) {
        const r = rows.find((x) => x.id === where.id)!;
        r.emailStatus = data.emailStatus;
        r.emailLastError = data.emailLastError;
        return r;
      },
    },
  };
}

const newRow = (over: Partial<Row> = {}): Row => ({
  id: 'n1',
  emailStatus: 'PENDENTE',
  emailAttempts: 0,
  emailLastError: null,
  readAt: null,
  ...over,
});

afterEach(() => vi.useRealTimers());

describe('limites de e-mail (decisão 8)', () => {
  it('constantes: 5 tentativas no total e 10 s por tentativa', () => {
    expect(EMAIL_MAX_ATTEMPTS).toBe(5);
    expect(EMAIL_SEND_TIMEOUT_MS).toBe(10_000);
  });

  it('remetente sempre falhando: exatamente 5 envios, a 6ª não ocorre', async () => {
    const rows = [newRow()];
    const send = vi.fn().mockRejectedValue(new Error('smtp down'));
    const sender: EmailSender = { send };
    const db = makeDb(rows);

    for (let i = 0; i < 5; i++) {
      await flushPendingEmails(sender, 50, { db });
      expect(send).toHaveBeenCalledTimes(i + 1);
      expect(rows[0].emailAttempts).toBe(i + 1);
    }
    expect(rows[0].emailStatus).toBe('FALHOU');

    for (let i = 0; i < 3; i++) await flushPendingEmails(sender, 50, { db });
    expect(send).toHaveBeenCalledTimes(5);
    expect(rows[0].emailAttempts).toBe(5);
  });

  it('execuções simultâneas não ultrapassam 5 envios (reserva atômica)', async () => {
    const rows = [newRow()];
    const send = vi.fn().mockRejectedValue(new Error('x'));
    const db = makeDb(rows);
    for (let i = 0; i < 4; i++) {
      await Promise.all([1, 2, 3].map(() => flushPendingEmails({ send }, 50, { db })));
    }
    expect(send.mock.calls.length).toBeLessThanOrEqual(5);
    expect(rows[0].emailAttempts).toBeLessThanOrEqual(5);
    expect(rows[0].emailAttempts).toBe(send.mock.calls.length);
  });

  it('ENVIADO nunca é reenviado em várias execuções, mesmo sem readAt', async () => {
    const rows = [newRow()];
    const send = vi.fn().mockResolvedValue(undefined);
    const db = makeDb(rows);
    for (let i = 0; i < 10; i++) await flushPendingEmails({ send }, 50, { db });
    expect(send).toHaveBeenCalledTimes(1);
    expect(rows[0].emailStatus).toBe('ENVIADO');
    expect(rows[0].readAt).toBeNull();
  });

  it('notificações não lidas já ENVIADO não geram novo e-mail; só PENDENTE/FALHOU são selecionadas', async () => {
    const rows = [
      newRow({ id: 'a', emailStatus: 'ENVIADO', emailAttempts: 1 }),
      newRow({ id: 'b', emailStatus: 'ENVIADO', emailAttempts: 1 }),
      newRow({ id: 'c', emailStatus: 'FALHOU', emailAttempts: 5 }),
    ];
    const send = vi.fn().mockResolvedValue(undefined);
    const db = makeDb(rows);
    const findMany = vi.spyOn(db.notification, 'findMany');
    const result = await flushPendingEmails({ send }, 50, { db });
    expect(send).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, failed: 0 });
    const where = findMany.mock.calls[0][0].where;
    expect([...where.emailStatus.in].sort()).toEqual(['FALHOU', 'PENDENTE']);
    expect(where.emailAttempts.lt).toBe(EMAIL_MAX_ATTEMPTS);
  });

  it('timeout de 10 s por tentativa (fake timers) e cada tentativa tem o seu', async () => {
    vi.useFakeTimers();
    const rows = [newRow()];
    const send = vi.fn(() => new Promise<void>(() => {})); // nunca resolve
    const db = makeDb(rows);

    const p = flushPendingEmails({ send }, 50, { db });
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS - 1);
    expect(rows[0].emailStatus).toBe('PENDENTE'); // ainda dentro do prazo
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toEqual({ sent: 0, failed: 1 });
    expect(rows[0].emailStatus).toBe('FALHOU');
    expect(rows[0].emailLastError).toBe('SEND_TIMEOUT');
    expect(rows[0].emailAttempts).toBe(1);

    const p2 = flushPendingEmails({ send }, 50, { db });
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS);
    await expect(p2).resolves.toEqual({ sent: 0, failed: 1 });
    expect(rows[0].emailAttempts).toBe(2);
  });
});
