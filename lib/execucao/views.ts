/**
 * Visões puras do Projeto (sem Prisma, sem server-only).
 *
 * `buildProjectViews(raw, canDetail)` devolve sempre o resumo e o detalhe só quando permitido.
 * Os DTOs são montados campo a campo (nunca por espalhamento do `raw`), então campos extras do `raw`,
 * como o valor original da proposta ou e-mails, jamais chegam à saída. Requisitos 8.2, 8.3, 8.5, 8.6, 8.11.
 */

import { dueDayKey, saoPauloDayKey } from '@/lib/dashboards/period';
import { effectiveDayKey, isLate, pausesAffecting, type PauseInterval } from '@/lib/execucao/deadlines';
import { computeStatusGeral, type ProjectStatus } from '@/lib/execucao/status';
import type {
  AuthorityPersonDTO,
  ClientPendencyDTO,
  PersonBriefDTO,
  ProjectDetailDTO,
  ProjectEventDTO,
  ProjectStageDTO,
  ProjectSummaryDTO,
  ProjectViews,
  StageAuthorityDTO,
  StageStatusDTO,
} from '@/lib/execucao/types';
import { ACTING_BY_COVERAGE_LABEL, ACTING_BY_DELEGATION_LABEL, actingLabel } from '@/lib/org/labels';
import type { UnitAuthority } from '@/lib/org/types';

export interface RawStage {
  id: string;
  unit: { code: string; name: string };
  order: number;
  status: StageStatusDTO;
  plannedSize: number;
  actualSize: number | null;
  dueDateOriginal: Date;
  dueDateCurrent: Date;
  deliverable: string | null;
  /** Equipe_Ativa (pode vir preenchida; a visão a oculta com o Projeto encerrado). */
  team: PersonBriefDTO[];
  authority: UnitAuthority;
}

export interface RawPendency {
  id: string;
  stageId: string;
  reason: string;
  startedAt: Date;
  startedBy: PersonBriefDTO;
  endedAt: Date | null;
  endedBy: PersonBriefDTO | null;
}

export interface RawEvent {
  id: string;
  type: string;
  description: string;
  createdAt: Date;
  actorNameSnapshot: string;
  metadata?: unknown;
}

export interface RawProject {
  id: string;
  name: string;
  shortDescription: string;
  status: ProjectStatus;
  /** Valor_Final_Negociado vigente, formatado. */
  predictedValue: string | null;
  proposalPdfHref: string | null;
  generalDueDateOriginal: Date;
  generalDueDateCurrent: Date;
  responsibleRole: { code: string; name: string } | null;
  stages: RawStage[];
  pendencies: RawPendency[];
  events: RawEvent[];
  /** Nomes de pessoas por id, só para rótulos de autoridade. */
  peopleNames: Record<string, string>;
  /**
   * Cargo oficial por id de pessoa (ex.: "Assessor", "Vice-presidente"), só para quem aparece em
   * `authority`. Opcional: sem ele, `officialTitle` sai null. O repository deve preenchê-lo.
   */
  officialTitles?: Record<string, string>;
  now: Date;
}

const CAPACITIES = ['OFFICIAL', 'COVERAGE', 'DELEGATION', 'COMMERCIAL_EDITOR'] as const;

function capacityOf(metadata: unknown): ProjectEventDTO['capacity'] {
  if (metadata && typeof metadata === 'object') {
    const c = (metadata as Record<string, unknown>).capacity;
    if ((CAPACITIES as readonly unknown[]).includes(c)) return c as ProjectEventDTO['capacity'];
  }
  return null;
}

function names(ids: readonly string[], people: Record<string, string>): string {
  return ids.map((id) => people[id] ?? 'Pessoa').join(', ');
}

function authorityDTO(
  a: UnitAuthority,
  people: Record<string, string>,
  titles: Record<string, string>,
): StageAuthorityDTO {
  const make = (ids: readonly string[], acting: string | null): AuthorityPersonDTO[] =>
    ids.map((id) => ({
      id,
      name: people[id] ?? 'Pessoa',
      officialTitle: titles[id] ?? null,
      actingLabel: acting,
    }));

  if (a.status === 'MANAGED') {
    return {
      status: 'MANAGED',
      label: `Gerente: ${names([a.managerId], people)}`,
      actingLabel: null,
      people: make([a.managerId], null),
    };
  }
  if (a.status === 'VACANT') {
    if (a.delegateIds.length > 0) {
      const acting = actingLabel('DELEGATION');
      return {
        status: 'DELEGATED',
        label: `${ACTING_BY_DELEGATION_LABEL}: ${names(a.delegateIds, people)}`,
        actingLabel: acting,
        people: make(a.delegateIds, acting),
      };
    }
    if (a.responsibleIds.length > 0) {
      const acting = actingLabel('COVERAGE');
      return {
        status: 'COVERED',
        label: `${ACTING_BY_COVERAGE_LABEL}: ${names(a.responsibleIds, people)}`,
        actingLabel: acting,
        people: make(a.responsibleIds, acting),
      };
    }
  }
  return { status: 'UNMANAGED', label: 'Sem gerente', actingLabel: null, people: [] };
}

const person = (p: PersonBriefDTO): PersonBriefDTO => ({ id: p.id, name: p.name });

export function buildProjectViews(raw: RawProject, canDetail: boolean): ProjectViews {
  const closed = raw.status === 'CONCLUIDO' || raw.status === 'CANCELADO';
  const todayKey = saoPauloDayKey(raw.now);

  const orderOf = new Map(raw.stages.map((s) => [s.id, s.order]));
  const pauses: PauseInterval[] = raw.pendencies
    .filter((p) => orderOf.has(p.stageId))
    .map((p) => ({ startedAt: p.startedAt, endedAt: p.endedAt, stageOrder: orderOf.get(p.stageId)! }));

  const deadline = (original: Date, current: Date, target: Parameters<typeof pausesAffecting>[0]) => {
    const affecting = pausesAffecting(target, pauses);
    const effective = effectiveDayKey(current, affecting, raw.now);
    const hasOpen = affecting.some((p) => p.endedAt === null);
    return {
      original: dueDayKey(original),
      current: dueDayKey(current),
      effective,
      isLate: !closed && isLate(effective, hasOpen, todayKey),
    };
  };

  const general = deadline(raw.generalDueDateOriginal, raw.generalDueDateCurrent, { kind: 'GENERAL' });

  const stages: ProjectStageDTO[] = [...raw.stages]
    .sort((a, b) => a.order - b.order)
    .map((s) => ({
      id: s.id,
      unit: { code: s.unit.code, name: s.unit.name },
      order: s.order,
      status: s.status,
      plannedSize: s.plannedSize,
      actualSize: s.actualSize,
      dueDate: deadline(s.dueDateOriginal, s.dueDateCurrent, {
        kind: 'STAGE',
        order: s.order,
        completed: s.status === 'CONCLUIDA',
      }),
      deliverable: s.deliverable,
      team: closed ? null : s.team.map(person),
      authority: authorityDTO(s.authority, raw.peopleNames, raw.officialTitles ?? {}),
    }));

  const activeLate = stages.some(
    (s) => (s.status === 'LIBERADA' || s.status === 'INICIADA') && s.dueDate.isLate,
  );

  const summary: ProjectSummaryDTO = {
    id: raw.id,
    name: raw.name,
    shortDescription: raw.shortDescription,
    predictedValue: raw.predictedValue,
    proposalPdf: raw.proposalPdfHref ? { href: raw.proposalPdfHref } : null,
    status: computeStatusGeral({ status: raw.status, isLateOverall: general.isLate || activeLate }),
  };

  if (!canDetail) return { summary, detail: null };

  const pendencies: ClientPendencyDTO[] = raw.pendencies.map((p) => ({
    id: p.id,
    stageId: p.stageId,
    reason: p.reason,
    startedAt: p.startedAt.toISOString(),
    startedBy: person(p.startedBy),
    endedAt: p.endedAt ? p.endedAt.toISOString() : null,
    endedBy: p.endedBy ? person(p.endedBy) : null,
  }));

  const events: ProjectEventDTO[] = [...raw.events]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((e) => ({
      id: e.id,
      type: e.type,
      description: e.description,
      createdAt: e.createdAt.toISOString(),
      actorName: e.actorNameSnapshot,
      capacity: capacityOf(e.metadata),
    }));

  const detail: ProjectDetailDTO = {
    ...summary,
    stages,
    generalDueDate: general,
    responsibleRole: raw.responsibleRole
      ? { code: raw.responsibleRole.code, name: raw.responsibleRole.name }
      : null,
    pendencies,
    events,
  };
  return { summary, detail };
}
