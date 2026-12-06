import { z } from 'zod';

export const fieldTypeEnum = z.enum([
  'TEXT',
  'NUMBER',
  'CURRENCY',
  'DATE',
  'SELECT',
  'TEXTAREA',
]);

export const createCardSchema = z.object({
  title: z.string().min(1, 'O título do card é obrigatório.'),
  description: z.string().optional(),
  phaseId: z.string().min(1, 'A fase inicial é obrigatória.'),
  assigneeId: z.string().optional().nullable(),
  fieldValues: z.record(z.string(), z.any()).optional(),
});

export const updateCardSchema = z.object({
  title: z.string().min(1, 'O título é obrigatório.').optional(),
  description: z.string().optional().nullable(),
  assigneeId: z.string().optional().nullable(),
  fieldValues: z.record(z.string(), z.any()).optional(),
});

export const moveCardSchema = z.object({
  targetPhaseId: z.string().min(1, 'A fase destino é obrigatória.'),
  newOrder: z.number().int().optional(),
  fieldValues: z.record(z.string(), z.any()).optional(),
  /** Só simula: devolve os requisitos da movimentação sem gravar. */
  dryRun: z.boolean().optional(),
  /** Ignorado: o autor da movimentação vem sempre da sessão. */
  userId: z.string().optional(),
});

export const createFieldSchema = z.object({
  name: z.string().min(1, 'O identificador do campo é obrigatório.'),
  label: z.string().min(1, 'O rótulo do campo é obrigatório.'),
  type: fieldTypeEnum,
  options: z.union([z.string(), z.array(z.string())]).optional(),
  required: z.boolean().default(false),
  phaseId: z.string().min(1, 'A fase é obrigatória.'),
  order: z.number().int().optional(),
});

/**
 * Validates if a card satisfies Phase Gate requirements for moving to targetPhase.
 * Returns missing required fields if any are empty or missing.
 */
export function validatePhaseGate(
  requiredFields: Array<{
    id: string;
    name: string;
    label: string;
    type: string;
    options?: string | null;
    required: boolean;
  }>,
  providedValues: Map<string, string | null | undefined> | Record<string, any>
) {
  const missingFields: Array<{
    id: string;
    name: string;
    label: string;
    type: string;
    options?: string | null;
  }> = [];

  const getFieldValue = (fieldId: string) => {
    if (providedValues instanceof Map) {
      return providedValues.get(fieldId);
    }
    return providedValues[fieldId];
  };

  for (const field of requiredFields) {
    if (!field.required) continue;

    const val = getFieldValue(field.id);
    const isMissing =
      val === undefined ||
      val === null ||
      (typeof val === 'string' && val.trim() === '');

    if (isMissing) {
      missingFields.push({
        id: field.id,
        name: field.name,
        label: field.label,
        type: field.type,
        options: field.options,
      });
    }
  }

  return {
    isValid: missingFields.length === 0,
    missingFields,
  };
}

// ─────────────────────────────── Gate do Diagnóstico ───────────────────────────────

/** Minúsculas e sem acentos, para comparar nomes de fase ("Diagnóstico" = "diagnostico"). */
export function normalizePhaseName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export interface GatePhaseField {
  id: string;
  name: string;
  label: string;
  type: string;
  options?: string | null;
  required: boolean;
}

export interface GatePhase {
  id: string;
  name: string;
  order: number;
  fields: GatePhaseField[];
}

export type DiagnosticProgressReason = 'NO_FIELDS' | 'NONE_FILLED';

export interface DiagnosticGateResult {
  /** A regra vale para esta movimentação? */
  applies: boolean;
  phase: { id: string; name: string } | null;
  /** Campos obrigatórios do Diagnóstico (somam-se aos da fase de origem). */
  requiredFields: GatePhaseField[];
  /** Todos os campos do Diagnóstico, para a interface mostrar onde registrar o progresso. */
  progressFields: GatePhaseField[];
  /** Há ao menos um campo do Diagnóstico preenchido? */
  satisfied: boolean;
  reason: DiagnosticProgressReason | null;
}

/**
 * Regra do Diagnóstico: um card só avança além do Diagnóstico (Proposta, Fechado/Ganho...) se houver
 * progresso registrado nele, isto é, ao menos UM campo do Diagnóstico preenchido (além de todos os campos
 * obrigatórios do Diagnóstico). Vale também para quem pula a fase (ex.: Reunião → Proposta) e não vale para
 * "Perdido" nem para movimentos para trás. Sem campos configurados no Diagnóstico não há onde registrar
 * progresso: a movimentação é recusada com a razão `NO_FIELDS`.
 *
 * Função pura: a mesma regra serve à API (decisão real) e à interface (aviso).
 */
export function evaluateDiagnosticGate(input: {
  phases: GatePhase[];
  source: { order: number };
  target: { name: string; order: number };
  values: Map<string, string | null | undefined> | Record<string, unknown>;
}): DiagnosticGateResult {
  const none: DiagnosticGateResult = {
    applies: false,
    phase: null,
    requiredFields: [],
    progressFields: [],
    satisfied: true,
    reason: null,
  };
  const diag = input.phases.find((p) => normalizePhaseName(p.name).includes('diagnostico'));
  if (!diag) return none;
  if (normalizePhaseName(input.target.name).includes('perdido')) return none;
  if (!(input.target.order > diag.order && input.source.order <= diag.order)) return none;

  const get = (id: string): unknown => (input.values instanceof Map ? input.values.get(id) : input.values[id]);
  const filled = diag.fields.some((f) => {
    const v = get(f.id);
    return v !== undefined && v !== null && String(v).trim() !== '';
  });
  const reason: DiagnosticProgressReason | null = filled ? null : diag.fields.length === 0 ? 'NO_FIELDS' : 'NONE_FILLED';
  return {
    applies: true,
    phase: { id: diag.id, name: diag.name },
    requiredFields: diag.fields.filter((f) => f.required),
    progressFields: diag.fields,
    satisfied: filled,
    reason,
  };
}
