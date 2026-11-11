/**
 * Regras de movimentação de cards entre fases (puro; usado pela API, que decide, e pela interface, que só avisa).
 *
 * Avançar exige completar a fase de origem e as fases puladas; entrar numa fase final (Fechado/Ganho) exige
 * ainda os campos de conclusão dela; "Perdido" exige só os campos de perda. Mover para trás ou reordenar na
 * mesma fase não exige nada. Fechar o negócio (Ganho) exige o PDF da proposta quando o card passa pela Proposta.
 */
import { evaluateDiagnosticGate, normalizePhaseName, type DiagnosticGateResult, type GatePhaseField } from './validations';

export type PhaseKind = 'reuniao' | 'diagnostico' | 'proposta' | 'ganho' | 'perdido' | 'other';

export function phaseKind(name: string): PhaseKind {
  const n = normalizePhaseName(name);
  if (n.includes('perdido')) return 'perdido';
  if (n.includes('ganho') || n.includes('fechado')) return 'ganho';
  if (n.includes('diagnostico')) return 'diagnostico';
  if (n.includes('proposta')) return 'proposta';
  if (n.includes('reuniao')) return 'reuniao';
  return 'other';
}

export interface FlowPhase {
  id: string;
  name: string;
  order: number;
  isFinal?: boolean;
  fields: GatePhaseField[];
}

export interface TransitionRequirements {
  direction: 'forward' | 'backward' | 'same';
  /** Fase de destino encerra o funil (Fechado/Ganho ou Perdido): a interface abre a janela de conclusão. */
  isConclusion: boolean;
  targetKind: PhaseKind;
  /** Todos os campos a exibir (obrigatórios e opcionais), sem repetição. */
  fields: GatePhaseField[];
  requiredFields: GatePhaseField[];
  optionalFields: GatePhaseField[];
  /** Obrigatórios ainda vazios. */
  missingFields: GatePhaseField[];
  diagnostic: DiagnosticGateResult;
  attachment: { required: boolean; present: boolean };
  ready: boolean;
}

const isEmpty = (v: unknown) => v === undefined || v === null || String(v).trim() === '';

export function computeTransition(input: {
  phases: FlowPhase[];
  source: FlowPhase;
  target: FlowPhase;
  values: Map<string, string | null | undefined> | Record<string, unknown>;
  hasAttachment: boolean;
}): TransitionRequirements {
  const { phases, source, target, hasAttachment } = input;
  const get = (id: string): unknown => (input.values instanceof Map ? input.values.get(id) : input.values[id]);
  const targetKind = phaseKind(target.name);
  const direction = target.id === source.id ? 'same' : target.order > source.order ? 'forward' : 'backward';

  let fields: GatePhaseField[] = [];
  if (direction === 'forward') {
    if (targetKind === 'perdido') {
      fields = target.fields;
    } else {
      fields = phases.filter((p) => p.order >= source.order && p.order < target.order).flatMap((p) => p.fields);
      if (target.isFinal) fields = [...fields, ...target.fields];
    }
  }
  const seen = new Set<string>();
  fields = fields.filter((f) => (seen.has(f.id) ? false : (seen.add(f.id), true)));

  const requiredFields = fields.filter((f) => f.required);
  const optionalFields = fields.filter((f) => !f.required);
  const missingFields = requiredFields.filter((f) => isEmpty(get(f.id)));

  const diagnostic =
    direction === 'forward'
      ? evaluateDiagnosticGate({ phases, source, target, values: input.values })
      : evaluateDiagnosticGate({ phases: [], source, target, values: input.values });

  const proposta = phases.find((p) => phaseKind(p.name) === 'proposta');
  const attachmentRequired =
    direction === 'forward' && targetKind === 'ganho' && !!proposta && source.order <= proposta.order && proposta.order < target.order;

  const ready =
    missingFields.length === 0 && (!diagnostic.applies || diagnostic.satisfied) && (!attachmentRequired || hasAttachment);

  return {
    direction,
    isConclusion: direction !== 'same' && !!target.isFinal,
    targetKind,
    fields,
    requiredFields,
    optionalFields,
    missingFields,
    diagnostic,
    attachment: { required: attachmentRequired, present: hasAttachment },
    ready,
  };
}

/** Mensagem específica do que falta (a primeira pendência relevante). */
export function transitionMessage(t: TransitionRequirements, targetName: string): string {
  if (t.missingFields.length > 0) {
    const labels = t.missingFields.map((f) => f.label).join(', ');
    return `Para avançar para "${targetName}", preencha: ${labels}.`;
  }
  if (t.diagnostic.applies && !t.diagnostic.satisfied) {
    const d = t.diagnostic.phase?.name ?? 'Diagnóstico';
    return t.diagnostic.reason === 'NO_FIELDS'
      ? `A fase "${d}" não tem campos configurados. Adicione ao menos um campo e registre o progresso para avançar para "${targetName}".`
      : `Registre ao menos uma conclusão em "${d}" (preencha pelo menos um dos campos) para avançar para "${targetName}".`;
  }
  if (t.attachment.required && !t.attachment.present) {
    return 'Anexe o PDF da proposta para fechar o negócio (na fase Proposta).';
  }
  return 'Requisitos atendidos.';
}
