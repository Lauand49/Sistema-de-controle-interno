/**
 * Regras de movimentação de cards entre fases (puro; usado pela API, que decide, e pela interface, que só avisa).
 *
 * Avançar exige completar a fase de origem e as fases puladas; entrar numa fase final (Fechado/Ganho) exige
 * ainda os campos de conclusão dela; "Perdido" exige só os campos de perda. Mover para trás ou reordenar na
 * mesma fase não exige nada. Fechar o negócio (Ganho) exige o PDF da proposta quando o card passa pela Proposta.
 */
import { evaluateDiagnosticGate, normalizePhaseName, type DiagnosticGateResult, type GatePhaseField } from './validations';
import type { CardGateFacts, MeetingType } from '@/lib/commercial/types';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { hasDiagnosticDocument, hasHeldMeeting, hasScheduledMeeting } from '@/lib/commercial/meetings';
import { isPositiveMoney } from '@/lib/commercial/money';
import type { StageType } from '@/lib/stage-type';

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
  /** Ausente nos chamadores antigos; NAO_CLASSIFICADA preserva phaseKind por nome. */
  stageType?: StageType;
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

function effectiveKind(phase: FlowPhase): PhaseKind {
  if (!phase.stageType || phase.stageType === 'NAO_CLASSIFICADA') return phaseKind(phase.name);
  const kinds: Record<Exclude<StageType, 'NAO_CLASSIFICADA'>, PhaseKind> = {
    REUNIAO_MARCADA: 'reuniao', RD: 'diagnostico', RP: 'proposta', GANHO: 'ganho', PERDIDO: 'perdido', OUTRA: 'other',
  };
  return kinds[phase.stageType];
}

function explicitType(phase: FlowPhase, type: StageType): boolean {
  return phase.stageType === type;
}

function missingRequirement(id: string, label: string): GatePhaseField {
  return { id: `__commercial:${id}`, name: id, label, type: 'TEXT', required: true };
}

function hasMissingRequirement(fields: readonly GatePhaseField[], id: string): boolean {
  return fields.some((field) => field.id === `__commercial:${id}`);
}

export function computeTransition(input: {
  phases: FlowPhase[];
  source: FlowPhase;
  target: FlowPhase;
  values: Map<string, string | null | undefined> | Record<string, unknown>;
  hasAttachment: boolean;
  /** Fatos persistidos, carregados fora desta função pura. */
  facts?: CardGateFacts;
  originalProposalValue?: string | null;
}): TransitionRequirements {
  const { phases, source, target, hasAttachment } = input;
  const get = (id: string): unknown => (input.values instanceof Map ? input.values.get(id) : input.values[id]);
  const sourceKind = effectiveKind(source);
  const targetKind = effectiveKind(target);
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

  const classifiedSource = !!source.stageType && source.stageType !== 'NAO_CLASSIFICADA';
  const diagnosticPhase = phases.find((phase) => effectiveKind(phase) === 'diagnostico');
  const valueFromValues = (fieldName: string): unknown => {
    const match = phases.flatMap((phase) => phase.fields).find((field) => field.name === fieldName);
    return match ? get(match.id) : undefined;
  };
  let diagnostic: DiagnosticGateResult;
  if (classifiedSource && direction === 'forward' && targetKind !== 'perdido' &&
      (sourceKind === 'diagnostico' || (sourceKind === 'proposta' && input.facts?.createdDirectlyInRp))) {
    const conclusions = input.facts?.fieldValues[COMMERCIAL_CONFIG.fields.diagnosticConclusions]
      ?? valueFromValues(COMMERCIAL_CONFIG.fields.diagnosticConclusions);
    const satisfied = !isEmpty(conclusions) || hasDiagnosticDocument(input.facts?.meetings ?? []);
    const progressFields = diagnosticPhase?.fields ?? [];
    diagnostic = {
      applies: true,
      phase: diagnosticPhase ? { id: diagnosticPhase.id, name: diagnosticPhase.name } : { id: source.id, name: source.name },
      requiredFields: progressFields.filter((field) => field.required),
      progressFields,
      satisfied,
      reason: satisfied ? null : progressFields.length === 0 ? 'NO_FIELDS' : 'NONE_FILLED',
    };
  } else {
    diagnostic = direction === 'forward'
      ? evaluateDiagnosticGate({ phases, source, target, values: input.values })
      : evaluateDiagnosticGate({ phases: [], source, target, values: input.values });
  }

  const proposalPhase = phases.find((phase) => effectiveKind(phase) === 'proposta');
  const leavingClassifiedRp = classifiedSource && sourceKind === 'proposta' && direction === 'forward' && targetKind !== 'perdido';
  const attachmentRequired = leavingClassifiedRp
    ? true
    : direction === 'forward' && targetKind === 'ganho' && !!proposalPhase && source.order <= proposalPhase.order && proposalPhase.order < target.order;
  const attachmentPresent = classifiedSource ? input.facts?.hasProposalPdf === true : hasAttachment;
  const commercialMissing: GatePhaseField[] = [];

  if (classifiedSource && direction === 'forward' && targetKind !== 'perdido') {
    if (explicitType(source, 'REUNIAO_MARCADA') && !hasScheduledMeeting(input.facts?.meetings ?? [], 'RD')) {
      commercialMissing.push(missingRequirement('rd-scheduled', 'Agendar a reunião de diagnóstico (RD)'));
    }
    if (explicitType(source, 'RD') && !hasHeldMeeting(input.facts?.meetings ?? [], 'RD')) {
      commercialMissing.push(missingRequirement('rd-held', 'Registrar a realização da reunião de diagnóstico (RD)'));
    }
    if (explicitType(source, 'RP') && !hasHeldMeeting(input.facts?.meetings ?? [], 'RP')) {
      commercialMissing.push(missingRequirement('rp-held', 'Registrar a realização da reunião de proposta (RP)'));
    }

    const skipped = (['RD', 'RP'] as const).find((type) => {
      if (type === 'RD' && input.facts?.createdDirectlyInRp) return false;
      return phases.some((phase) => explicitType(phase, type) && source.order < phase.order && phase.order < target.order);
    });
    if (skipped) commercialMissing.push(missingRequirement(`skipped-${skipped}`, `O Card precisa passar pela etapa ${skipped}`));

    if (leavingClassifiedRp && input.facts?.originalProposalValue == null && !isPositiveMoney(input.originalProposalValue ?? '')) {
      commercialMissing.push(missingRequirement('original-value', 'Informar e confirmar o valor original da proposta'));
    }
    if (targetKind === 'ganho') {
      if (input.facts?.confirmedPlan !== true) {
        commercialMissing.push(missingRequirement('confirmed-plan', 'Plano do projeto confirmado pela Diretoria de Projetos'));
      }
      const finalValue = input.facts?.finalNegotiatedValue ?? valueFromValues(COMMERCIAL_CONFIG.fields.finalValue);
      if (typeof finalValue !== 'string' || !isPositiveMoney(finalValue)) {
        commercialMissing.push(missingRequirement('final-value', 'Informar um valor final negociado maior que zero'));
      }
    }
  }

  if (attachmentRequired && !attachmentPresent) commercialMissing.push(missingRequirement('proposal-pdf', 'Anexar o PDF da proposta'));
  for (const requirement of commercialMissing) {
    if (!hasMissingRequirement(missingFields, requirement.name)) missingFields.push(requirement);
  }

  const ready = missingFields.length === 0 && (!diagnostic.applies || diagnostic.satisfied);

  return {
    direction,
    isConclusion: direction !== 'same' && !!target.isFinal,
    targetKind,
    fields,
    requiredFields,
    optionalFields,
    missingFields,
    diagnostic,
    attachment: { required: attachmentRequired, present: attachmentPresent },
    ready,
  };
}

/** Mensagem específica do que falta (a primeira pendência relevante). */
export function transitionMessage(t: TransitionRequirements, targetName: string): string {
  if (t.missingFields.length > 0) {
    const commercialMessage = t.missingFields.find((field) => field.id.startsWith('__commercial:'));
    if (commercialMessage) return `Para avançar para "${targetName}", ${commercialMessage.label.charAt(0).toLowerCase()}${commercialMessage.label.slice(1)}.`;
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
