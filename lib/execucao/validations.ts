/**
 * Esquemas de entrada das rotas de execução de projetos (zod). Isomórfico: sem Prisma nem Node.
 * Compartilhado pelas tarefas 7.2 (etapas), 7.3 (plano, prazos, pendências) e 7.4 (projeto).
 *
 * Regras: textos obrigatórios não podem ser vazios nem só espaços e têm até 1.000 caracteres; ids são
 * strings curtas. Nenhum esquema aceita id de autor, papel ou capacidade: o autor é sempre o da sessão.
 * Textos em português, sem detalhe técnico.
 */
import { z } from 'zod';
import { ApiError } from '@/lib/api-error';

export const MAX_TEXT_LENGTH = 1000;
export const MAX_LINK_LENGTH = 2000;
export const MAX_TEAM_SIZE = 200;

const BLANK = 'BLANK_REQUIRED_TEXT';

/** Id de registro (cuid/uuid): texto curto e não vazio. */
export const idSchema = z
  .string({ required_error: 'Identificador inválido.', invalid_type_error: 'Identificador inválido.' })
  .trim()
  .min(1, 'Identificador inválido.')
  .max(100, 'Identificador inválido.');

/** Texto obrigatório: sem só espaços, até 1.000 caracteres (contados após o `trim`). */
export function requiredText(label: string) {
  return z
    .string({ required_error: `Preencha ${label}.`, invalid_type_error: `Preencha ${label}.` })
    .superRefine((value, ctx) => {
      const length = value.trim().length;
      if (length === 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Preencha ${label}.`, params: { code: BLANK } });
      } else if (length > MAX_TEXT_LENGTH) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label.charAt(0).toUpperCase()}${label.slice(1)} deve ter no máximo 1.000 caracteres.`,
        });
      }
    })
    .transform((value) => value.trim());
}

/** Link opcional: vazio vira `null`; precisa ser http(s) e ter até 2.000 caracteres. */
export const optionalLink = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value, ctx) => {
    const text = (value ?? '').trim();
    if (!text) return null;
    if (text.length > MAX_LINK_LENGTH) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'O link é longo demais.' });
      return z.NEVER;
    }
    let ok = false;
    try {
      const protocol = new URL(text).protocol;
      ok = protocol === 'http:' || protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Informe um link válido, começando por http:// ou https://.' });
      return z.NEVER;
    }
    return text;
  });

// ── Etapas (7.2) ───────────────────────────────────────────────────────────────────────────────

/** Parâmetros de rota `[id]` (projeto) e `[stageId]`. */
export const stageParamsSchema = z.object({ id: idSchema, stageId: idSchema });

/** `POST .../team`: pessoas da equipe ativa (a validação de membro ativo é do repositório). */
export const confirmTeamSchema = z
  .object({
    userIds: z
      .array(idSchema, {
        required_error: 'Informe as pessoas da equipe.',
        invalid_type_error: 'Informe as pessoas da equipe.',
      })
      .max(MAX_TEAM_SIZE, 'A equipe tem pessoas demais.'),
  })
  .strict()
  .transform(({ userIds }) => ({ userIds: [...new Set(userIds)] }));

/** `POST .../complete`: nota de conclusão obrigatória; link opcional. */
export const completeStageSchema = z
  .object({ note: requiredText('a nota de conclusão da etapa'), link: optionalLink })
  .strict();

/** `POST .../reopen`: justificativa obrigatória. */
export const reopenStageSchema = z
  .object({ justification: requiredText('a justificativa da reabertura') })
  .strict();

// ── Plano, sugestões de prazo e pendências (7.3) ───────────────────────────────────────────────

export const MAX_PLAN_STAGES = 50;
export const MAX_PLANNED_SIZE = 200;

/** Parâmetro de rota `[id]` (projeto). */
export const projectParamsSchema = z.object({ id: idSchema });

/** `[id]` + `[sid]` (sugestão) e `[stageId]` quando a rota é por etapa. */
export const suggestionParamsSchema = z.object({ id: idSchema, sid: idSchema, stageId: idSchema.optional() });

/** `[id]` + `[stageId]` + `[pid]` (pendência). */
export const pendencyParamsSchema = z.object({ id: idSchema, stageId: idSchema, pid: idSchema });

/** Data de calendário `AAAA-MM-DD` (existente de verdade) → `Date` à meia-noite UTC, como os demais prazos. */
function dateOnly(label: string) {
  const msg = `Informe ${label} no formato AAAA-MM-DD.`;
  return z
    .string({ required_error: msg, invalid_type_error: msg })
    .trim()
    .transform((value, ctx) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
      const date = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
      const real =
        date !== null &&
        date.getUTCFullYear() === +m![1] &&
        date.getUTCMonth() === +m![2] - 1 &&
        date.getUTCDate() === +m![3];
      if (!real) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg });
        return z.NEVER;
      }
      return date;
    });
}

/** Texto opcional (entrega esperada): vazio vira `null`; até 1.000 caracteres. */
function optionalText(label: string) {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((value, ctx) => {
      const text = (value ?? '').trim();
      if (!text) return null;
      if (text.length > MAX_TEXT_LENGTH) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} deve ter no máximo 1.000 caracteres.` });
        return z.NEVER;
      }
      return text;
    });
}

const optionalDate = (label: string) =>
  z
    .union([dateOnly(label), z.null()])
    .optional()
    .transform((v) => v ?? null);

/**
 * `PATCH /plan`: etapas futuras na ordem desejada. `stageId` ausente = etapa nova (exige `dueDate`, regra do motor).
 * `deliverable` ausente mantém a entrega atual; enviado vazio limpa. Nunca aceita autor nem papel.
 */
const planStageSchema = z
  .object({
    stageId: idSchema.optional(),
    unitId: idSchema,
    plannedSize: z
      .number({ required_error: 'Informe o tamanho planejado da equipe.', invalid_type_error: 'Informe o tamanho planejado da equipe.' })
      .int('O tamanho planejado da equipe deve ser um número inteiro.')
      .min(1, 'O tamanho planejado da equipe deve ser de pelo menos 1 pessoa.')
      .max(MAX_PLANNED_SIZE, 'O tamanho planejado da equipe é grande demais.'),
    dueDate: dateOnly('o prazo da etapa').optional(),
    deliverable: optionalText('A entrega esperada').optional(),
  })
  .strict()
  .transform(({ deliverable, dueDate, stageId, ...rest }) => ({
    ...rest,
    ...(stageId !== undefined ? { stageId } : {}),
    ...(dueDate !== undefined ? { dueDate } : {}),
    // `optional()` externo preserva "ausente" (mantém a entrega); `optionalText` já normaliza o enviado.
    ...(deliverable !== undefined ? { deliverable } : {}),
  }));

export const changePlanSchema = z
  .object({
    stages: z
      .array(planStageSchema, {
        required_error: 'Informe as etapas do plano.',
        invalid_type_error: 'Informe as etapas do plano.',
      })
      .max(MAX_PLAN_STAGES, 'O plano tem etapas demais.'),
  })
  .strict();

/** `POST` de sugestão de prazo de uma etapa: novo prazo e/ou nova entrega, e o motivo. */
export const stageDeadlineSuggestionSchema = z
  .object({
    proposedDueDate: optionalDate('o novo prazo'),
    proposedDeliverable: optionalText('A nova entrega'),
    reason: requiredText('o motivo da sugestão'),
  })
  .strict();

/** `POST` de sugestão do prazo geral: só o novo prazo e o motivo. */
export const generalDeadlineSuggestionSchema = z
  .object({
    proposedDueDate: dateOnly('o novo prazo geral'),
    reason: requiredText('o motivo da sugestão'),
  })
  .strict();

/** `PATCH` de decisão: aprovar (motivo opcional) ou recusar (motivo obrigatório). */
export const decideSuggestionSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT'], {
      errorMap: () => ({ message: 'Informe se a sugestão é aprovada ou recusada.' }),
    }),
    reason: optionalText('O motivo'),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision === 'REJECT' && value.reason === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Preencha o motivo da recusa.',
        path: ['reason'],
        params: { code: BLANK },
      });
    }
  });

/** `POST .../pendencies`: motivo obrigatório. */
export const openPendencySchema = z.object({ reason: requiredText('o motivo da pendência') }).strict();

/** `PATCH .../pendencies/[pid]/end`: sem campos (autor e hora vêm da sessão e do servidor). */
export const endPendencySchema = z.object({}).strict();

// ── Projeto: conclusão e cancelamento (7.4) ────────────────────────────────────────────────────

/** Nota opcional da entrega final: vazia vira `null`; até 1.000 caracteres. */
const optionalCompletionNote = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value, ctx) => {
    const text = (value ?? '').trim();
    if (text.length > MAX_TEXT_LENGTH) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A nota da entrega final deve ter no máximo 1.000 caracteres.' });
      return z.NEVER;
    }
    return text || null;
  });

/**
 * `POST /api/projects/[id]/complete`: nota ou link da entrega final (ao menos um). O valor final NÃO vem do
 * corpo: o servidor o lê do Card e o congela. Qualquer campo extra (valor, autor) é recusado.
 */
export const completeProjectSchema = z
  .object({ note: optionalCompletionNote, link: optionalLink })
  .strict()
  .superRefine((value, ctx) => {
    if (value.note === null && value.link === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Preencha a nota ou o link da entrega final.',
        params: { code: BLANK },
      });
    }
  });

/** `POST /api/projects/[id]/cancel`: justificativa obrigatória. */
export const cancelProjectSchema = z
  .object({ reason: requiredText('a justificativa do cancelamento') })
  .strict();

// ── Leitura de entrada ─────────────────────────────────────────────────────────────────────────

/**
 * Valida `input` e devolve o resultado tipado. Em caso de erro lança `ApiError` 400 com corpo só
 * `{ error, code }` (sem a lista de detalhes do zod). Textos em branco usam `BLANK_REQUIRED_TEXT`.
 */
export function parseInput<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const params = (issue as { params?: { code?: string } } | undefined)?.params;
  throw new ApiError(400, issue?.message || 'Dados inválidos.', { code: params?.code ?? 'INVALID_INPUT' });
}
