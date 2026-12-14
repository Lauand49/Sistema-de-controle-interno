/**
 * Monta a Home (`GET /api/home`) para a pessoa da sessão (Req. 1, 2).
 *
 * Toda permissão vem de `lib/permissions.ts`, com o ator já enriquecido com a hierarquia de TODAS as unidades
 * (Presidência/Vice dispensam). Escopo de cada seção:
 * - Cards ativos, reuniões e propostas: só Cards de unidades com `canViewUnit`.
 * - Indicadores comerciais: `calculateCommercialMetrics` sobre `loadCommercialAggregates`, com o mesmo período e
 *   a mesma unidade de vendas do painel de Negócios, só com `canViewUnitDashboard` dessa unidade.
 * - Leads: só com `canUseNegociosTools`. Solicitações: a visibilidade de `/api/requests`.
 * - Tarefas atrasadas: só as da própria pessoa, pela regra dos painéis.
 * - Projetos: só os com `canViewProjectDetail` (lib/execucao). Se a hierarquia dos projetos não carregar, só
 *   essa seção fica indisponível.
 */
import 'server-only';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { buildMetricContext, type Periodo } from '@/lib/dashboards/period';
import { hasLateActiveStage, type EvaluatedOpenProject } from '@/lib/execucao/dashboard';
import { OrgUnavailableError } from '@/lib/org/errors';
import { canUseNegociosTools, canViewUnit, canViewUnitDashboard, isGlobal, type Person } from '@/lib/permissions';
import { requestVisibility } from '@/lib/request-visibility';
import { effectiveKind, isOpenPhase } from './active-cards';
import { homeCommercial } from './commercial';
import { selectUpcomingMeetings, upcomingWindowEnd } from './meetings';
import type { HomeRepository } from './repository';
import { HOME_LIST_LIMIT, homeLinks, type HomeDTO, type HomeProjectDTO } from './types';

export type LoadVisibleProjects = (now: Date) => Promise<{ visible: EvaluatedOpenProject[]; hasDetailAccess: boolean }>;

export interface HomeInput {
  repo: HomeRepository;
  /** Ator com `org` de todas as unidades (Presidência/Vice: sem `org`). */
  actor: Person;
  /** Códigos de todas as unidades; ignorado para Presidência/Vice. */
  allUnitCodes: readonly string[];
  periodo: Periodo;
  now: Date;
  loadProjects: LoadVisibleProjects;
}

/** Unidades cujos Cards a pessoa vê (`null` = todas). */
export function homeVisibleUnits(actor: Person, allUnitCodes: readonly string[]): string[] | null {
  if (isGlobal(actor)) return null;
  return allUnitCodes.filter((code) => canViewUnit(actor, code));
}

export function projectsNeedingAttention(visible: readonly EvaluatedOpenProject[], limit = HOME_LIST_LIMIT): HomeProjectDTO[] {
  const items: { dto: HomeProjectDTO; rank: number; key: string }[] = [];
  for (const e of visible) {
    if (hasLateActiveStage(e)) {
      const earliest = e.stages.filter((s) => s.late && (s.status === 'LIBERADA' || s.status === 'INICIADA')).map((s) => s.effective).sort()[0];
      items.push({ dto: toProject(e, 'ETAPA_ATRASADA'), rank: 0, key: earliest });
      continue;
    }
    const open = e.row.pendencies.filter((p) => p.endedAt === null).map((p) => p.startedAt.toISOString()).sort();
    if (open.length > 0) items.push({ dto: toProject(e, 'PENDENCIA_CLIENTE'), rank: 1, key: open[0] });
  }
  return items
    .sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key) || a.dto.projectId.localeCompare(b.dto.projectId))
    .slice(0, limit)
    .map((i) => i.dto);
}

function toProject(e: EvaluatedOpenProject, reason: HomeProjectDTO['reason']): HomeProjectDTO {
  return { projectId: e.row.id, name: e.row.card.title, reason, href: homeLinks.project(e.row.id) };
}

async function projectsSection(load: LoadVisibleProjects, now: Date): Promise<Pick<HomeDTO, 'projectsNeedingAttention' | 'projectsUnavailable'>> {
  try {
    const { visible, hasDetailAccess } = await load(now);
    return { projectsNeedingAttention: hasDetailAccess ? projectsNeedingAttention(visible) : null, projectsUnavailable: false };
  } catch (error) {
    if (error instanceof OrgUnavailableError) return { projectsNeedingAttention: null, projectsUnavailable: true };
    throw error;
  }
}

export async function getHome(input: HomeInput): Promise<HomeDTO> {
  const { repo, actor, periodo, now } = input;
  const ctx = buildMetricContext(now, periodo);
  const units = homeVisibleUnits(actor, input.allUnitCodes);
  const seesCommercial = canViewUnitDashboard(actor, COMMERCIAL_CONFIG.salesUnitCode);
  const seesLeads = canUseNegociosTools(actor);

  const phases = await repo.phases(units);
  const open = phases.filter(isOpenPhase);
  const openIds = open.map((p) => p.id);
  const proposalPhases = open.filter((p) => effectiveKind(p) === 'proposta');
  const phaseName = new Map(phases.map((p) => [p.id, p.name]));

  const [activeCards, proposalCards, meetings, tasks, pendingLeads, pendingRequests, commercialRows, projects] = await Promise.all([
    repo.countCards(openIds),
    repo.cards(proposalPhases.map((p) => p.id), HOME_LIST_LIMIT),
    repo.meetings(units, now, upcomingWindowEnd(now), HOME_LIST_LIMIT * 4),
    repo.overdueTasks(actor.id, ctx, HOME_LIST_LIMIT),
    seesLeads ? repo.pendingLeads() : Promise.resolve(null),
    repo.pendingRequests(requestVisibility(actor)),
    seesCommercial ? repo.commercialAggregates() : Promise.resolve(null),
    projectsSection(input.loadProjects, now),
  ]);

  return {
    period: {
      key: ctx.window.key,
      from: ctx.window.from === null ? null : ctx.window.from.toISOString(),
      to: ctx.window.to.toISOString(),
    },
    activeCards,
    commercial: commercialRows ? homeCommercial(commercialRows, ctx.window) : null,
    pendingLeads,
    pendingRequests,
    upcomingMeetings: selectUpcomingMeetings(meetings, now)
      .filter((m) => m.type === 'RD' || m.type === 'RP')
      .map((m) => ({
        cardId: m.cardId,
        cardTitle: m.cardTitle,
        type: m.type as 'RD' | 'RP',
        scheduledAt: m.scheduledAt.toISOString(),
        href: homeLinks.card(m.cardId),
      })),
    pendingProposals: proposalCards.slice(0, HOME_LIST_LIMIT).map((c) => ({
      cardId: c.id,
      cardTitle: c.title,
      phaseName: phaseName.get(c.phaseId) ?? '',
      href: homeLinks.card(c.id),
    })),
    overdueTasks: tasks.slice(0, HOME_LIST_LIMIT).map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate, href: homeLinks.tasks() })),
    ...projects,
  };
}
