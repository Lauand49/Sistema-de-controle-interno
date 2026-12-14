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
import { isCommercialFlowUnit, type StageType } from '@/lib/stage-type';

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

const STAGE_TYPE_KIND: Record<Exclude<StageType, 'NAO_CLASSIFICADA'>, PhaseKind> = {
  REUNIAO_MARCADA: 'reuniao', RD: 'diagnostico', RP: 'proposta', GANHO: 'ganho', PERDIDO: 'perdido', OUTRA: 'other',
};

/**
 * Tipo efetivo de uma Etapa: o mapeamento 1:1 de `stageType` quando classificada; `phaseKind(nome)` quando
 * NAO_CLASSIFICADA ou sem tipo (regra legada). Ponto único usado pelo gate e pela Home.
 */
export function stageEffectiveKind(phase: { name: string; stageType?: StageType | null }): PhaseKind {
  if (!phase.stageType || phase.stageType === 'NAO_CLASSIFICADA') return phaseKind(phase.name);
  return STAGE_TYPE_KIND[phase.stageType] ?? 'other';
}

function effectiveKind(phase: FlowPhase): PhaseKind {
  return stageEffectiveKind(phase);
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

/**
 * L-6: em Etapa classificada a data e a hora da reunião vêm de `CardMeeting.scheduledAt`. Os campos antigos
 * `meeting_date`/`meeting_time` deixam de ser exigidos (nem exibidos) e nada os sincroniza. Etapa
 * NAO_CLASSIFICADA (funil legado) preserva o comportamento anterior.
 */
const LEGACY_MEETING_FIELDS: readonly string[] = [COMMERCIAL_CONFIG.fields.meetingDate, COMMERCIAL_CONFIG.fields.meetingTime];

function withoutLegacyMeetingFields(phase: FlowPhase): FlowPhase {
  if (!phase.stageType || phase.stageType === 'NAO_CLASSIFICADA') return phase;
  if (!phase.fields.some((field) => LEGACY_MEETING_FIELDS.includes(field.name))) return phase;
  return { ...phase, fields: phase.fields.filter((field) => !LEGACY_MEETING_FIELDS.includes(field.name)) };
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
  /**
   * Unidade do funil, quando o chamador a tem. Só restringe o bloqueio de "pular RD/RP oficial" a partir de Etapa
   * NAO_CLASSIFICADA (funil comercial misto): com `unitCode` informado e diferente da unidade de vendas, vale a regra
   * normal do funil operacional. Sem ele, vale a estrutura do funil (ao menos uma Etapa RD/RP oficial e uma sem classificação).
   */
  unitCode?: string | null;
}): TransitionRequirements {
  const phases = input.phases.map(withoutLegacyMeetingFields);
  const source = withoutLegacyMeetingFields(input.source);
  const target = withoutLegacyMeetingFields(input.target);
  const { hasAttachment } = input;
  const get = (id: string): unknown => (input.values instanceof Map ? input.values.get(id) : input.values[id]);
  const sourceKind = effectiveKind(source);
  const targetKind = effectiveKind(target);
  const direction = target.id === source.id ? 'same' : target.order > source.order ? 'forward' : 'backward';

  // Decisão aprovada (1): PERDIDO → GANHO classificado é um Fechamento, esteja GANHO antes ou depois de PERDIDO na
  // ordem das Etapas. Aplica-se só aos requisitos de fechamento; reunião realizada e diagnóstico das Etapas anteriores
  // não são reexigidos (o Card já passou por elas ou a origem é posterior). Etapa NAO_CLASSIFICADA fica de fora.
  const lostToWon = direction !== 'same' && explicitType(source, 'PERDIDO') && explicitType(target, 'GANHO');
  let fields: GatePhaseField[] = [];
  if (lostToWon) {
    fields = target.fields;
  } else if (direction === 'forward') {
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
  let missingFields = requiredFields.filter((f) => isEmpty(get(f.id)));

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
    // `evaluateDiagnosticGate` acha o Diagnóstico e o destino "perdido" pelo NOME. Só vale para Etapa de origem
    // NAO_CLASSIFICADA (R1.3, R5.9); em Etapa classificada o diagnóstico é decidido pelo tipo, no ramo acima (R1.5).
    diagnostic = direction === 'forward' && !classifiedSource
      ? evaluateDiagnosticGate({ phases, source, target, values: input.values })
      : evaluateDiagnosticGate({ phases: [], source, target, values: input.values });
  }

  // R5.1 a R5.3, D-22: o diagnóstico é "registro escrito OU documento". Quando o requisito de diagnóstico já está
  // atendido (por texto ou por documento de reunião RD não oculta), o campo "Conclusão do diagnóstico" não conta como
  // campo obrigatório pendente, mesmo configurado como `required`. Sem texto e sem documento ele continua pendente
  // (o mesmo registro vazio também barra o requisito `diagnostic`, e a interface mostra uma só pendência). Só esse
  // campo é relaxado; os demais obrigatórios continuam exigidos. Etapa NAO_CLASSIFICADA não passa por aqui (F-10).
  if (classifiedSource && diagnostic.applies && diagnostic.satisfied) {
    missingFields = missingFields.filter((field) => field.name !== COMMERCIAL_CONFIG.fields.diagnosticConclusions);
  }

  const proposalPhase = phases.find((phase) => effectiveKind(phase) === 'proposta');
  const leavingClassifiedRp = classifiedSource && sourceKind === 'proposta' && direction === 'forward' && targetKind !== 'perdido';
  const attachmentRequired = leavingClassifiedRp || lostToWon
    ? true
    : direction === 'forward' && targetKind === 'ganho' && !!proposalPhase && source.order <= proposalPhase.order && proposalPhase.order < target.order;
  let attachmentPresent = classifiedSource || lostToWon ? input.facts?.hasProposalPdf === true : hasAttachment;
  const commercialMissing: GatePhaseField[] = [];
  const skippedOfficialStage = () => (['RD', 'RP'] as const).find((type) => {
    if (type === 'RD' && input.facts?.createdDirectlyInRp) return false;
    return phases.some((phase) => explicitType(phase, type) && source.order < phase.order && phase.order < target.order);
  });
  // Decisão aprovada (2): em funil comercial misto, uma Etapa legada sem classificação avança, mas não pula a RD nem a
  // RP oficiais. Destino NAO_CLASSIFICADA e PERDIDO ficam como antes; funil 100% legado não tem RD/RP oficial.
  const mixedLegacySource = !classifiedSource && direction === 'forward' && !!target.stageType && target.stageType !== 'NAO_CLASSIFICADA'
    && targetKind !== 'perdido'
    && (input.unitCode === undefined || input.unitCode === null || isCommercialFlowUnit(input.unitCode))
    && phases.some((phase) => explicitType(phase, 'NAO_CLASSIFICADA'))
    && phases.some((phase) => explicitType(phase, 'RD') || explicitType(phase, 'RP'));
  // Entrar em GANHO classificado a partir de uma Etapa sem classificação é um Fechamento (o servidor o decide pelo
  // engine). As pendências de plano, valor final e PDF já aparecem aqui, na simulação, e não só como recusa do engine.
  const mixedClosing = mixedLegacySource && explicitType(target, 'GANHO');
  // O que o gate lê como `hasAttachment` (legado) continua valendo; a versão nova do PDF também satisfaz neste Fechamento.
  if (mixedClosing && input.facts?.hasProposalPdf === true) attachmentPresent = true;
  if (mixedLegacySource) {
    const skipped = skippedOfficialStage();
    if (skipped) commercialMissing.push(missingRequirement(`skipped-${skipped}`, `O Card precisa passar pela etapa ${skipped}`));
  }
  if (mixedClosing) {
    if (input.facts?.confirmedPlan !== true) {
      commercialMissing.push(missingRequirement('confirmed-plan', 'Plano do projeto confirmado pela Diretoria de Projetos'));
    }
    const finalValue = input.facts?.finalNegotiatedValue ?? valueFromValues(COMMERCIAL_CONFIG.fields.finalValue);
    if (typeof finalValue !== 'string' || !isPositiveMoney(finalValue)) {
      commercialMissing.push(missingRequirement('final-value', 'Informar um valor final negociado maior que zero'));
    }
  }
  // Fechamento vindo de PERDIDO: PDF da proposta atual (acima), plano confirmado, valor final e valor original.
  if (lostToWon) {
    if (input.facts?.confirmedPlan !== true) {
      commercialMissing.push(missingRequirement('confirmed-plan', 'Plano do projeto confirmado pela Diretoria de Projetos'));
    }
    const finalValue = input.facts?.finalNegotiatedValue ?? valueFromValues(COMMERCIAL_CONFIG.fields.finalValue);
    if (typeof finalValue !== 'string' || !isPositiveMoney(finalValue)) {
      commercialMissing.push(missingRequirement('final-value', 'Informar um valor final negociado maior que zero'));
    }
    if (input.facts?.originalProposalValue == null && !isPositiveMoney(input.originalProposalValue ?? '')) {
      commercialMissing.push(missingRequirement('original-value', 'Informar e confirmar o valor original da proposta'));
    }
  }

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
    // R5.10 / R4.3: Card criado direto na RP também precisa da reunião RD realizada para concluir a RP.
    if (explicitType(source, 'RP') && input.facts?.createdDirectlyInRp && !hasHeldMeeting(input.facts?.meetings ?? [], 'RD')) {
      commercialMissing.push(missingRequirement('rd-held', 'Registrar a realização da reunião de diagnóstico (RD)'));
    }

    const skipped = skippedOfficialStage();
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

  // Etapa NAO_CLASSIFICADA mantém o formato antigo (R1.3, R7.8): o PDF só aparece em `attachment` e barra o `ready`,
  // sem pendência sintética em `missingFields`.
  if ((classifiedSource || lostToWon || mixedClosing) && attachmentRequired && !attachmentPresent) commercialMissing.push(missingRequirement('proposal-pdf', 'Anexar o PDF da proposta'));
  for (const requirement of commercialMissing) {
    if (!hasMissingRequirement(missingFields, requirement.name)) missingFields.push(requirement);
  }

  const ready = missingFields.length === 0 && (!diagnostic.applies || diagnostic.satisfied) && (!attachmentRequired || attachmentPresent);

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
