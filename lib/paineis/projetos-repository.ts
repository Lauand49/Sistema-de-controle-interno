/**
 * Leitura dos projetos da área de análise (servidor). Entrega as linhas puras que `projetos-aggregate.ts` consome.
 *
 * - Abertos: a mesma leitura e a mesma regra de visibilidade do painel de execução (`loadOpenProjectsForPanels`).
 * - Encerrados (CONCLUIDO/CANCELADO): só as colunas necessárias (id, status, `completedAt`, nome, unidade e equipe das
 *   etapas). A visibilidade deles (`canViewProjectDetail`) só é calculada quando pedida (`closedVisibility`): o filtro
 *   `resp` e a lista precisam dela; as contagens agregadas não.
 * - Hierarquia indisponível: `OrgUnavailableError` sobe (503 para todos, inclusive Presidência e Vice).
 */
import 'server-only';
import { loadOpenProjectsForPanels, type DashboardDb } from '@/lib/execucao/dashboard';
import { loadActorOrgForUnits } from '@/lib/org/load';
import { canViewProjectDetail, isGlobal, type Person } from '@/lib/permissions';
import { openProjectRow, type ProjetoRow } from './projetos-aggregate';
import type { OpenProjects } from './projetos';

type Actor = Person & { id: string; status: string; globalRole: string | null };

export interface ProjetosLoaded {
  rows: ProjetoRow[];
  open: OpenProjects;
}

export async function loadProjetoRows(
  db: DashboardDb,
  actor: Actor,
  now: Date,
  opts: { closedVisibility: boolean },
): Promise<ProjetosLoaded> {
  const open = await loadOpenProjectsForPanels(db, actor, now);
  const visibleIds = new Set(open.visible.map((e) => e.row.id));
  const openRows = open.all.map((e) => openProjectRow(e, visibleIds.has(e.row.id)));

  const closed = await db.project.findMany({
    where: { status: { in: ['CONCLUIDO', 'CANCELADO'] } },
    select: {
      id: true,
      status: true,
      completedAt: true,
      card: { select: { title: true } },
      stages: {
        orderBy: { order: 'asc' },
        select: { order: true, status: true, unit: { select: { code: true, name: true } }, team: { select: { userId: true } } },
      },
    },
  });

  let canSee: (c: (typeof closed)[number]) => boolean = () => false;
  if (opts.closedVisibility && closed.length > 0) {
    if (isGlobal(actor)) {
      canSee = () => true;
    } else {
      const codes = Array.from(new Set(closed.flatMap((c) => c.stages.map((s) => s.unit.code))));
      const scoped = (await loadActorOrgForUnits(db, actor, codes, { projectAuthority: true })) as unknown as Person;
      canSee = (c) =>
        canViewProjectDetail(scoped, {
          participatingUnitCodes: c.stages.map((s) => s.unit.code),
          activeTeamMemberIds: c.stages.flatMap((s) => s.team.map((m) => m.userId)),
        });
    }
  }

  const closedRows: ProjetoRow[] = closed.map((c) => ({
    id: c.id,
    name: c.card.title,
    statusGeral: c.status === 'CONCLUIDO' ? 'concluido' : 'cancelado',
    completedAt: c.completedAt,
    generalEffective: null,
    visible: canSee(c),
    stages: c.stages.map((s) => ({
      order: s.order,
      status: s.status,
      unitCode: s.unit.code,
      unitName: s.unit.name,
      effective: null,
      late: false,
      teamUserIds: s.team.map((m) => m.userId),
    })),
  }));
  return { rows: [...openRows, ...closedRows], open };
}
