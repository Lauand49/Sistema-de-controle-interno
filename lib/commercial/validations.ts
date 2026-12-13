import { z } from 'zod';
import { STAGE_TYPES } from '@/lib/stage-type';
import { isPositiveMoney, parseCanonicalMoney } from '@/lib/commercial/money';
import { isValidCalendarDate, isValidTime } from '@/lib/commercial/validators';

const nonBlank = (message: string) => z.string().trim().min(1, message);
const calendarDate = z.string().refine(isValidCalendarDate, 'Informe uma data válida no formato AAAA-MM-DD.');
/** Data e horário de reunião: a recusa carrega o código estável `INVALID_MEETING_DATETIME` (`errorResponse` o repassa). */
const meetingDate = z.string().refine(isValidCalendarDate, { message: 'Informe uma data válida no formato AAAA-MM-DD.', params: { code: 'INVALID_MEETING_DATETIME' } });
const meetingTime = z.string().refine(isValidTime, { message: 'Informe um horário válido no formato HH:MM.', params: { code: 'INVALID_MEETING_DATETIME' } });
const positiveMoney = z.string().refine(isPositiveMoney, 'Informe um valor maior que zero com duas casas decimais.');
/** Justificativa obrigatória: vazia ou só de espaços → 400 `BLANK_REQUIRED_TEXT`; acima de 1.000 caracteres → 400 de tamanho (sem código). */
export const justification = z.string({ required_error: 'A justificativa é obrigatória.', invalid_type_error: 'A justificativa deve ser um texto.' }).trim().superRefine((value, ctx) => {
  if (value.length === 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A justificativa é obrigatória.', params: { code: 'BLANK_REQUIRED_TEXT' } });
  else if (value.length > 1_000) ctx.addIssue({ code: z.ZodIssueCode.too_big, type: 'string', maximum: 1_000, inclusive: true, message: 'A justificativa deve ter no máximo 1.000 caracteres.' });
});
const INVALID_PLAN = { code: 'INVALID_PROJECT_PLAN' };

export const moveCardSchema = z.object({
  targetPhaseId: nonBlank('Informe a etapa de destino.'),
  dryRun: z.boolean().optional(),
  fieldValues: z.record(z.unknown()).optional(),
  newOrder: z.number().int().optional(),
  lossReason: z.string().trim().optional(),
  originalProposalValue: positiveMoney.optional(),
  finalNegotiatedValue: positiveMoney.optional(),
  justification: z.string().trim().max(1_000).optional(),
}).strict();

export const proposalAttachmentSchema = z.object({ purpose: z.literal('PROPOSTA') }).strict();

const scheduledMeeting = z.object({ date: meetingDate, time: meetingTime }).strict();
const heldMeeting = z.object({ date: meetingDate, time: meetingTime }).strict();

export const meetingInputSchema = z.object({
  type: z.enum(['RD', 'RP']),
  scheduled: scheduledMeeting.nullable().optional(),
  held: heldMeeting.nullable().optional(),
  notes: z.string().trim().max(10_000, 'As anotações devem ter no máximo 10.000 caracteres.').optional(),
}).strict().superRefine((value, ctx) => {
  if (!value.scheduled && !value.held) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['scheduled'], message: 'Informe o agendamento ou a realização da reunião.' });
  }
});

export const hideMeetingSchema = z.object({ justification }).strict();

const planUnitSchema = z.object({
  unitCode: nonBlank('Informe a unidade.'),
  order: z.number().int().positive('A ordem deve ser um número positivo.'),
  plannedSize: z.number().int().positive().optional(),
  dueDate: calendarDate.optional(),
  source: z.enum(['MANUAL', 'IA_SUGERIDO']).optional(),
  deliverable: z.string().trim().max(10_000).optional(),
}).strict();

export const projectPlanSchema = z.object({
  generalDueDate: calendarDate.nullable().optional(),
  units: z.array(planUnitSchema).max(100, 'O plano não pode ter mais de 100 unidades.'),
  /** D-72: identificador da extração por IA do próprio Card que comprova as unidades `IA_SUGERIDO`; sem prova viram `MANUAL`. */
  suggestionRef: z.string().trim().min(1).max(100).nullable().optional(),
  confirm: z.boolean().optional().default(false),
}).strict().superRefine((value, ctx) => {
  const unitCodes = value.units.map((unit) => unit.unitCode);
  if (new Set(unitCodes).size !== unitCodes.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Não repita uma unidade no plano.', params: INVALID_PLAN });
  }
  const orders = value.units.map((unit) => unit.order);
  if (new Set(orders).size !== orders.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Cada unidade precisa ter uma posição única.', params: INVALID_PLAN });
  }
  if (value.confirm && value.units.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Inclua ao menos uma unidade para confirmar o plano.', params: INVALID_PLAN });
  }
  if (value.confirm && value.units.some((unit) => !unit.plannedSize || !unit.dueDate)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Informe o tamanho da equipe e o prazo de cada unidade para confirmar o plano.', params: INVALID_PLAN });
  }
});

export const valueAdjustmentSchema = z.object({ value: positiveMoney, justification }).strict();
export const reopenCardSchema = z.object({ justification }).strict();
export const cancelCardSchema = z.object({ justification }).strict();
/** R16.3: a classificação só grava com a confirmação explícita da pessoa autorizada (`confirmed: true`), exigida no servidor. */
export const STAGE_CONFIRMATION_MESSAGE = 'Confirme a classificação da etapa antes de gravar.';
export const classifyStageSchema = z.object({
  stageType: z.enum(STAGE_TYPES),
  confirmed: z.any().refine((value) => value === true, { message: STAGE_CONFIRMATION_MESSAGE, params: { code: 'CONFIRMATION_REQUIRED' } }),
}).strict();

export const commercialValueSchema = z.string().refine((value) => {
  const parsed = parseCanonicalMoney(value);
  return parsed !== null;
}, 'Use o formato numérico com ponto decimal, por exemplo 1234.56.');

export type MoveCardInput = z.infer<typeof moveCardSchema>;
export type MeetingInput = z.infer<typeof meetingInputSchema>;
export type ProjectPlanInput = z.infer<typeof projectPlanSchema>;
