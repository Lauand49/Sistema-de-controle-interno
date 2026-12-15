/**
 * Visão Geral (`GET /api/paineis/geral`).
 *
 * Escopo de cada parte (toda decisão vem de `lib/permissions.ts`; o ator já traz a hierarquia de todas as unidades):
 * - Indicadores e prazos de projetos: agregados, para todo membro ativo.
 * - "Atenção agora": etapas atrasadas e pendências do cliente só dos projetos com `canViewProjectDetail`; tarefas
 *   atrasadas só as da própria pessoa; propostas pendentes e reuniões só com `canViewPanelNegocios`.
 * - `commercial`: a CHAVE só existe com `canViewCommercialInGeral`; sem isso nenhuma consulta comercial é feita e
 *   nenhum campo comercial entra na resposta.
 */
import 'server-only';
import { buildMetricContext, saoPauloDayKey, type AnalysisWindow } from '@/lib/dashboards/period';
import { effectiveKind, isOpenPhase } from '@/lib/home/active-cards';
import { selectUpcomingMeetings, upcomingWindowEnd } from '@/lib/home/meetings';
import type { HomeRepository } from '@/lib/home/repository';
import { homeVisibleUnits, projectsNeedingAttention } from '@/lib/home/service';
import { HOME_LIST_LIMIT, homeLinks } from '@/lib/home/types';
import { canViewCommercialInGeral, canViewPanelNegocios, type Person } from '@/lib/permissions';
import { commercialIndicators } from './commercial';
import { periodDTO } from './period-dto';
import { projectTopIndicators, type OpenProjects } from './projetos';
import { deliveriesSeries, statusDistribution, type ProjetoRow } from './projetos-aggregate';
import type { DashboardDb } from '@/lib/execucao/dashboard';
import { GANHO_NOTE, type AttentionItemDTO, type GeralDTO } from './types';

export interface GeralInput {
  repo: HomeRepository;
  db: DashboardDb;
  /** Ator com `org` de todas as unidades (Presidência/Vice: sem `org`). */
  actor: Person;
  allUnitCodes: readonly string[];
  window: AnalysisWindow;
  now: Date;
  projects: OpenProjects;
  /** Todos os projetos (abertos e encerrados) para os gráficos agregados; sem filtros. */
  rows: readonly ProjetoRow[];
}

const BR_DAY = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export async function buildGeralPanel(input: GeralInput): Promise<GeralDTO> {
  const { repo, actor, window, now, projects } = input;
  const seesNegocios = canViewPanelNegocios(actor);
  const ctx = buildMetricContext(now, '30d');
  const units = homeVisibleUnits(actor, input.allUnitCodes);

  const negociosItems = async (): Promise<AttentionItemDTO[]> => {
    const phases = await repo.phases(units);
    const open = phases.filter(isOpenPhase);
    const proposalPhases = open.filter((p) => effectiveKind(p) === 'proposta');
    const phaseName = new Map(phases.map((p) => [p.id, p.name]));
    const [cards, meetings] = await Promise.all([
      repo.cards(proposalPhases.map((p) => p.id), HOME_LIST_LIMIT),
      repo.meetings(units, now, upcomingWindowEnd(now), HOME_LIST_LIMIT * 4),
    ]);
    return [
      ...cards.slice(0, HOME_LIST_LIMIT).map((c): AttentionItemDTO => ({
        kind: 'PROPOSTA_PENDENTE',
        title: c.title,
        detail: phaseName.get(c.phaseId) ?? undefined,
        href: homeLinks.card(c.id),
      })),
      ...selectUpcomingMeetings(meetings, now)
        .filter((m) => m.type === 'RD' || m.type === 'RP')
        .map((m): AttentionItemDTO => ({
          kind: 'REUNIAO_PROXIMA',
          title: m.cardTitle,
          detail: `Reunião ${m.type === 'RD' ? 'de diagnóstico' : 'de proposta'} em ${BR_DAY.format(m.scheduledAt)}`,
          href: homeLinks.card(m.cardId),
        })),
    ];
  };

  const [top, tasks, commercialRows, negocios] = await Promise.all([
    projectTopIndicators(input.db, window, projects.all, now),
    repo.overdueTasks(actor.id, ctx, HOME_LIST_LIMIT),
    canViewCommercialInGeral(actor) ? repo.commercialAggregates() : Promise.resolve(null),
    seesNegocios ? negociosItems() : Promise.resolve([] as AttentionItemDTO[]),
  ]);

  const projectItems = projects.hasDetailAccess ? projectsNeedingAttention(projects.visible) : [];
  const items: AttentionItemDTO[] = [
    ...projectItems.map((p): AttentionItemDTO => ({
      kind: p.reason,
      title: p.name,
      detail: p.reason === 'ETAPA_ATRASADA' ? 'Etapa atrasada' : 'Pendência do cliente aberta',
      href: p.href,
    })),
    ...tasks.slice(0, HOME_LIST_LIMIT).map((t): AttentionItemDTO => ({
      kind: 'TAREFA_ATRASADA',
      title: t.title,
      detail: `Prazo em ${t.dueDate.split('-').reverse().join('/')}`,
      href: homeLinks.tasks(),
    })),
    ...negocios,
  ];

  const dto: GeralDTO = {
    view: 'geral',
    period: periodDTO(window),
    indicators: top.indicators,
    deadlines: { scope: 'ATUAL', groups: top.deadlines },
    attention: { items },
    charts: {
      deliveriesSeries: deliveriesSeries(input.rows, {}, window, saoPauloDayKey(now)),
      statusDistribution: statusDistribution(input.rows, {}, saoPauloDayKey(now)),
    },
  };
  if (commercialRows) {
    dto.commercial = { indicators: commercialIndicators(commercialRows, window), note: GANHO_NOTE, href: '/paineis/negocios' };
  }
  return dto;
}
