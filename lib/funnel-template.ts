/**
 * Campos padrão do funil de vendas de Negócios (por etapa). Puro e isomórfico: a interface usa para criar o funil
 * já completo; a API usa para completar funis existentes sem duplicar campos.
 *
 * Tipos suportados hoje: TEXT, NUMBER, CURRENCY, DATE, SELECT, TEXTAREA. Não há tipo "data e hora": a reunião usa
 * `meeting_date` (DATE, nome histórico usado na conversão de leads) + `meeting_time` (TEXT, HH:MM).
 * `required` = obrigatório para concluir a etapa (a movimentação exige).
 * `aliases` = nomes de campos já existentes (seed, funis antigos) que equivalem ao campo: se existir, não duplica.
 */
import { phaseKind, type PhaseKind } from './funnel-gate';
import type { StageType } from '@/lib/stage-type';

export type TemplateFieldType = 'TEXT' | 'NUMBER' | 'CURRENCY' | 'DATE' | 'SELECT' | 'TEXTAREA';

export interface TemplateField {
  name: string;
  label: string;
  type: TemplateFieldType;
  required: boolean;
  aliases?: string[];
}

export interface TemplatePhase {
  name: string;
  stageType: StageType;
  kind: PhaseKind;
  color: string;
  isFinal: boolean;
  fields: TemplateField[];
}

export const SALES_TEMPLATE: TemplatePhase[] = [
  {
    name: 'Reunião marcada',
    stageType: 'REUNIAO_MARCADA',
    kind: 'reuniao',
    color: '#4a7bc8',
    isFinal: false,
    fields: [
      { name: 'company_name', label: 'Nome da Empresa / Cliente', type: 'TEXT', required: false },
      { name: 'meeting_date', label: 'Data da reunião', type: 'DATE', required: true },
      { name: 'meeting_time', label: 'Horário da reunião (HH:MM)', type: 'TEXT', required: true },
      { name: 'meeting_participants', label: 'Participantes', type: 'TEXTAREA', required: true },
      { name: 'meeting_objective', label: 'Objetivo da conversa', type: 'TEXTAREA', required: true },
      { name: 'meeting_result', label: 'Resultado ou resumo da reunião', type: 'TEXTAREA', required: true },
    ],
  },
  {
    name: 'Diagnóstico',
    stageType: 'RD',
    kind: 'diagnostico',
    color: '#6670c9',
    isFinal: false,
    fields: [
      { name: 'client_need', label: 'Necessidade do cliente', type: 'TEXTAREA', required: true },
      { name: 'identified_problem', label: 'Problema ou oportunidade identificada', type: 'TEXTAREA', required: true, aliases: ['main_pain'] },
      { name: 'preliminary_scope', label: 'Escopo preliminar', type: 'TEXTAREA', required: true },
      { name: 'recommended_solution', label: 'Solução recomendada', type: 'TEXTAREA', required: true },
      { name: 'diagnostic_conclusions', label: 'Conclusão do diagnóstico', type: 'TEXTAREA', required: true },
    ],
  },
  {
    name: 'Proposta',
    stageType: 'RP',
    kind: 'proposta',
    color: '#b0609c',
    isFinal: false,
    fields: [
      { name: 'proposal_value', label: 'Valor proposto (R$)', type: 'CURRENCY', required: true },
      { name: 'proposal_scope', label: 'Escopo da proposta', type: 'TEXTAREA', required: true },
      { name: 'proposal_validity', label: 'Validade da proposta', type: 'DATE', required: true },
      { name: 'proposal_sent_date', label: 'Data de envio', type: 'DATE', required: true, aliases: ['presentation_date'] },
      { name: 'proposal_notes', label: 'Observações', type: 'TEXTAREA', required: false },
    ],
  },
  {
    name: 'Fechado/Ganho',
    stageType: 'GANHO',
    kind: 'ganho',
    color: '#2f9e6e',
    isFinal: true,
    fields: [
      { name: 'final_value', label: 'Valor final fechado (R$)', type: 'CURRENCY', required: true },
      { name: 'closing_date', label: 'Data do fechamento', type: 'DATE', required: true, aliases: ['contract_signed_date'] },
      { name: 'decision_maker', label: 'Responsável pela decisão', type: 'TEXT', required: true },
      { name: 'closing_notes', label: 'Observações de encerramento', type: 'TEXTAREA', required: false },
    ],
  },
  {
    name: 'Perdido',
    stageType: 'PERDIDO',
    kind: 'perdido',
    color: '#c4505a',
    isFinal: true,
    fields: [
      { name: 'loss_reason', label: 'Motivo da perda', type: 'TEXTAREA', required: true },
      { name: 'chosen_competitor', label: 'Concorrente escolhido', type: 'TEXT', required: false },
      { name: 'loss_notes', label: 'Observações', type: 'TEXTAREA', required: false },
    ],
  },
];

/**
 * Campos do modelo que faltam num funil existente (por fase, casando pelo tipo de etapa).
 * `existing` = fases do funil com os nomes dos campos já configurados.
 */
export function missingTemplateFields(
  existing: Array<{ id: string; name: string; stageType?: StageType; fields: Array<{ name: string }> }>,
): Array<{ phaseId: string; field: TemplateField }> {
  const out: Array<{ phaseId: string; field: TemplateField }> = [];
  for (const phase of existing) {
    const kind = !phase.stageType || phase.stageType === 'NAO_CLASSIFICADA'
      ? phaseKind(phase.name)
      : phase.stageType === 'REUNIAO_MARCADA' ? 'reuniao'
        : phase.stageType === 'RD' ? 'diagnostico'
          : phase.stageType === 'RP' ? 'proposta'
            : phase.stageType === 'GANHO' ? 'ganho'
              : phase.stageType === 'PERDIDO' ? 'perdido' : 'other';
    const tpl = SALES_TEMPLATE.find((t) => t.kind === kind);
    if (!tpl || kind === 'other') continue;
    const names = new Set(phase.fields.map((f) => f.name));
    for (const field of tpl.fields) {
      if (names.has(field.name) || (field.aliases ?? []).some((a) => names.has(a))) continue;
      out.push({ phaseId: phase.id, field });
    }
  }
  return out;
}
