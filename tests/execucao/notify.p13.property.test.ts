import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  recordNotifications,
  flushPendingEmails,
  type EmailSender,
  type EmailStatus,
  type NotifyDb,
  type NotificationInput,
} from '@/lib/execucao/notify';

// Feature: execucao-projetos, Property 13: Notificação não derruba a ação
// **Validates: Requirements 9.5, 9.6**

interface Row {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string | null;
  projectId: string | null;
  emailStatus: EmailStatus;
  emailAttempts: number;
  emailLastError: string | null;
}

interface World {
  project: { id: string; name: string; stage: number };
  rows: Row[];
  db: NotifyDb;
}

const EMAILS = ['a@scitecjr.com', 'b@scitecjr.com', null] as const;

function makeWorld(emailByUser: Record<string, string | null>): World {
  const rows: Row[] = [];
  const project = { id: 'p1', name: 'Projeto X', stage: 0 };
  const db: NotifyDb = {
    notification: {
      async createMany({ data }) {
        for (const d of data) {
          rows.push({
            id: `n${rows.length + 1}`,
            ...d,
            emailStatus: 'PENDENTE',
            emailAttempts: 0,
            emailLastError: null,
          });
        }
        return { count: data.length };
      },
      async findMany({ where, take }) {
        return rows
          .filter((r) => where.emailStatus.in.includes(r.emailStatus) && r.emailAttempts < where.emailAttempts.lt)
          .slice(0, take)
          .map((r) => ({
            id: r.id,
            title: r.title,
            emailAttempts: r.emailAttempts,
            user: { email: emailByUser[r.userId] ?? null },
            project: r.projectId ? { id: project.id, name: project.name } : null,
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
  return { project, rows, db };
}

type Behavior = 'ok' | 'fail' | 'failSecret' | 'slow' | 'hang';

function senderFor(behaviors: Behavior[]): EmailSender {
  let i = 0;
  return {
    async send() {
      const b = behaviors[i++ % behaviors.length];
      if (b === 'ok') return;
      if (b === 'fail') throw new Error('smtp down');
      if (b === 'failSecret') throw new Error('auth failed password=hunter2');
      if (b === 'slow') {
        await new Promise((r) => setTimeout(r, 3));
        return;
      }
      await new Promise((r) => setTimeout(r, 40)); // 'hang': estoura o timeout
    },
  };
}

/** Ação de negócio: muda o projeto e grava notificações na mesma "transação". */
async function businessAction(w: World, inputs: NotificationInput[]) {
  w.project.stage += 1;
  await recordNotifications(w.db, inputs);
}

const inputsArb = fc.array(
  fc.record({
    userId: fc.constantFrom('u1', 'u2', 'u3'),
    type: fc.constantFrom('PROJECT_CREATED', 'STAGE_RELEASED', 'STAGE_COMPLETED'),
    title: fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim().length > 0),
    body: fc.option(fc.string({ maxLength: 20 }), { nil: undefined }),
    projectId: fc.option(fc.constant('p1'), { nil: undefined }),
  }),
  { minLength: 0, maxLength: 6 },
);

const behaviorArb = fc.array(fc.constantFrom<Behavior>('ok', 'fail', 'failSecret', 'slow', 'hang'), {
  minLength: 1,
  maxLength: 6,
});

describe('Property 13: Notificação não derruba a ação', () => {
  it('falha/atraso do EmailSender nunca altera o estado de negócio nem lança', async () => {
    await fc.assert(
      fc.asyncProperty(
        inputsArb,
        behaviorArb,
        fc.constantFrom(...EMAILS),
        fc.constantFrom(...EMAILS),
        fc.constantFrom(...EMAILS),
        async (inputs, behaviors, e1, e2, e3) => {
          const emails = { u1: e1, u2: e2, u3: e3 };
          const ref = makeWorld(emails);
          const sut = makeWorld(emails);

          await businessAction(ref, inputs);
          await businessAction(sut, inputs);

          await flushPendingEmails(senderFor(['ok']), 50, { db: ref.db, sendTimeoutMs: 10 });
          const result = await flushPendingEmails(senderFor(behaviors), 50, { db: sut.db, sendTimeoutMs: 10 });

          // Nunca lançou e a ação de negócio terminou com sucesso.
          expect(result.sent + result.failed).toBeLessThanOrEqual(inputs.length);
          // Estado de negócio idêntico.
          expect(sut.project).toEqual(ref.project);
          // Notificações idênticas, exceto o estado da fila de e-mail.
          const strip = ({ emailStatus, emailAttempts, emailLastError, ...rest }: Row) => rest;
          expect(sut.rows.map(strip)).toEqual(ref.rows.map(strip));
          // Nenhum erro guardado vaza detalhe do provedor.
          for (const r of sut.rows) {
            expect(r.emailLastError ?? '').not.toMatch(/hunter2|password|smtp down/);
            expect(['PENDENTE', 'ENVIADO', 'FALHOU']).toContain(r.emailStatus);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('banco que falha no flush também não lança', async () => {
    const w = makeWorld({ u1: 'a@scitecjr.com' });
    await businessAction(w, [{ userId: 'u1', type: 'X', title: 't', projectId: 'p1' }]);
    const broken = {
      notification: {
        ...w.db.notification,
        findMany: async () => {
          throw new Error('db down');
        },
      },
    } as NotifyDb;
    await expect(flushPendingEmails(senderFor(['ok']), 10, { db: broken })).resolves.toEqual({ sent: 0, failed: 0 });
    expect(w.project.stage).toBe(1);
  });
});
