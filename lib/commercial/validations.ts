import { z } from 'zod';
import { STAGE_TYPES } from '@/lib/stage-type';
import { isPositiveMoney, parseCanonicalMoney } from '@/lib/commercial/money';
import { isValidCalendarDate, isValidTime } from '@/lib/commercial/validators';

const nonBlank = (message: string) => z.string().trim().min(1, message);
const calendarDate = z.string().refine(isValidCalendarDate, 'Informe uma data válida no formato AAAA-MM-DD.');
const clockTime = z.string().refine(isValidTime, 'Informe um horário válido no formato HH:MM.');
const positiveMoney = z.string().refine(isPositiveMoney, 'Informe um valor maior que zero com duas casas decimais.');
const justification = z.string().trim().min(1, 'A justificativa é obrigatória.').max(1_000, 'A justificativa deve ter no máximo 1.000 caracteres.');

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

const scheduledMeeting = z.object({ date: calendarDate, time: clockTime }).strict();
const heldMeeting = z.object({ date: calendarDate, time: clockTime }).strict();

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
  confirm: z.boolean().optional().default(false),
}).strict().superRefine((value, ctx) => {
  const unitCodes = value.units.map((unit) => unit.unitCode);
  if (new Set(unitCodes).size !== unitCodes.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Não repita uma unidade no plano.' });
  }
  const orders = value.units.map((unit) => unit.order);
  if (new Set(orders).size !== orders.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Cada unidade precisa ter uma posição única.' });
  }
  if (value.confirm && value.units.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Inclua ao menos uma unidade para confirmar o plano.' });
  }
  if (value.confirm && value.units.some((unit) => !unit.plannedSize || !unit.dueDate)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units'], message: 'Informe o tamanho da equipe e o prazo de cada unidade para confirmar o plano.' });
  }
});

export const valueAdjustmentSchema = z.object({ value: positiveMoney, justification }).strict();
export const reopenCardSchema = z.object({ justification }).strict();
export const cancelCardSchema = z.object({ justification }).strict();
export const classifyStageSchema = z.object({ stageType: z.enum(STAGE_TYPES) }).strict();

export const commercialValueSchema = z.string().refine((value) => {
  const parsed = parseCanonicalMoney(value);
  return parsed !== null;
}, 'Use o formato numérico com ponto decimal, por exemplo 1234.56.');

export type MoveCardInput = z.infer<typeof moveCardSchema>;
export type MeetingInput = z.infer<typeof meetingInputSchema>;
export type ProjectPlanInput = z.infer<typeof projectPlanSchema>;
