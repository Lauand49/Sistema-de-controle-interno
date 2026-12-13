/**
 * ORÁCULO do comportamento anterior do gate de movimentação (tarefa 1.2, Spec fluxo-comercial-funil-dashboard).
 *
 * Cópia AUTÔNOMA, sem nenhuma importação de código de produção (não importa `lib/funnel-gate.ts` nem
 * `lib/validations.ts`), da versão ANTERIOR à reescrita por Tipo_de_Etapa:
 *
 * - `lib/funnel-gate.ts` em `a42c144` ("[kiro] Etapas do funil: campos padrao por etapa, janela de movimentacao com
 *   simulacao no servidor, conclusao (Ganho/Perdido), PDF obrigatorio para fechar", 2026-11-11). É o último estado
 *   do arquivo antes de `FlowPhase` ganhar `stageType` (a reescrita entrou no commit `f5fea76`). Obtido com
 *   `git show a42c144:lib/funnel-gate.ts`.
 * - `normalizePhaseName`, `evaluateDiagnosticGate` e os tipos de diagnóstico de `lib/validations.ts` em `a42c144`
 *   (o arquivo não mudou depois; `git diff a42c144 HEAD -- lib/validations.ts` é vazio).
 *
 * Serve só de oráculo da Property 1 (compatibilidade de NAO_CLASSIFICADA) e dos testes de compatibilidade.
 * NÃO é importado por código de produção e NÃO deve ser "corrigido" para acompanhar `lib/funnel-gate.ts`:
 * se o comportamento legado precisar mudar, a mudança deve ser uma decisão explícita, não um efeito colateral.
 */

// ───────────────────────── de lib/validations.ts (a42c144) ─────────────────────────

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
 * Regra do Diagnóstico: um card só avança além do Diagnóstico se houver ao menos UM campo do Diagnóstico
 * preenchido. Vale também para quem pula a fase; não vale para "Perdido" nem para movimentos para trás.
 * Sem campos configurados no Diagnóstico: recusa com a razão `NO_FIELDS`.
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

// ───────────────────────── de lib/funnel-gate.ts (a42c144) ─────────────────────────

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
