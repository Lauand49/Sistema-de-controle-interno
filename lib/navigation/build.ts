/**
 * Monta a árvore da navegação lateral a partir do perfil, das unidades e da configuração.
 * Puro (sem React/rede): testável e reutilizável. Só decide o que **mostrar**; as rotas e APIs
 * continuam verificando permissão no servidor (`lib/permissions.ts`).
 */
import type { LucideIcon } from 'lucide-react';
import { canViewUnit, type Person } from '@/lib/permissions';
import { DEFAULT_NAV_CONFIG, NAV_ICONS, type NavConfig, type NavUnit } from './config';

export interface NavNode {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Sem `href` e com filhos: a linha só expande/recolhe. */
  href?: string;
  /** Prefixos de rota que marcam o item como ativo (o mais longo vence). */
  match: string[];
  badge?: number;
  /** Unidade principal da pessoa. */
  primary?: boolean;
  children?: NavNode[];
}

/**
 * Unidades que a pessoa pode abrir, tiradas só de `units` (`/api/units`): a principal (o seu
 * departamento) primeiro e depois as demais, com as unidades das quais participa antes das que só
 * acessa por cargo global. Nenhuma unidade é criada a partir do perfil nem de listas fixas.
 */
export function accessibleUnits(
  profile: Person | null | undefined,
  units: NavUnit[],
): NavUnit[] {
  if (!profile || profile.status !== 'ATIVO') return [];
  const byCode = new Map<string, NavUnit>();
  for (const u of units) byCode.set(u.code, u);
  const visible = Array.from(byCode.values()).filter((u) => canViewUnit(profile, u.code));
  const isOwn = (u: NavUnit) =>
    u.code === profile.departmentCode || profile.sectors.some((s) => s.code === u.code);
  const typeRank = (u: NavUnit) => (u.type === 'DEPARTAMENTO' ? 0 : 1);
  const rank = (u: NavUnit) => (u.code === profile.departmentCode ? 0 : isOwn(u) ? 1 : 2);
  return visible
    .map((u, i) => ({ u, i }))
    .sort((a, b) => rank(a.u) - rank(b.u) || typeRank(a.u) - typeRank(b.u) || a.i - b.i)
    .map(({ u }) => u);
}

export function buildNavigation(opts: {
  profile: Person | null | undefined;
  units: NavUnit[];
  pendingRequests?: number;
  config?: NavConfig;
}): NavNode[] {
  const { profile, units, pendingRequests = 0, config = DEFAULT_NAV_CONFIG } = opts;
  const { labels } = config;
  if (!profile || profile.status !== 'ATIVO') return [];

  const visibleUnits = accessibleUnits(profile, units);
  const unitNodes: NavNode[] = visibleUnits.map((u) => {
    const href = config.unitHref(u) ?? undefined;
    return {
      id: `unit:${u.code}`,
      label: u.name,
      icon: config.unitIconsByCode[u.code] ?? config.unitIconsByType[u.type],
      href,
      match: href ? [href, ...(config.unitRouteAliases[u.code] ?? [])] : [],
      primary: u.code === profile.departmentCode,
    };
  });

  const tools: NavNode[] = config.tools
    .filter((t) => t.allowed(profile))
    .map((t) => ({ id: `tool:${t.id}`, label: t.label, icon: t.icon, href: t.href, match: [t.href] }));

  // Com ferramentas liberadas, a linha vira grupo (só abre/fecha) e o hub /tools passa a ser o primeiro filho.
  const toolsNode: NavNode =
    tools.length > 0
      ? {
          id: 'tools',
          label: labels.tools,
          icon: NAV_ICONS.tools,
          match: [],
          children: [
            { id: 'tools:hub', label: labels.toolsOverview, icon: NAV_ICONS.toolsOverview, href: '/tools', match: ['/tools'] },
            ...tools,
          ],
        }
      : { id: 'tools', label: labels.tools, icon: NAV_ICONS.tools, href: '/tools', match: ['/tools'] };

  const nodes: NavNode[] = [
    { id: 'home', label: labels.home, icon: NAV_ICONS.home, href: '/', match: ['/'] },
    { id: 'panels', label: labels.panels, icon: NAV_ICONS.panels, href: '/paineis', match: ['/paineis'] },
    { id: 'projects', label: labels.projects, icon: NAV_ICONS.projects, href: '/projetos', match: ['/projetos'] },
  ];
  const departmentCodes = new Set(visibleUnits.filter((u) => u.type === 'DEPARTAMENTO').map((u) => u.code));
  const departmentNodes = unitNodes.filter((n) => departmentCodes.has(n.id.slice('unit:'.length)));
  const sectorNodes = unitNodes.filter((n) => !departmentCodes.has(n.id.slice('unit:'.length)));
  if (departmentNodes.length > 0) nodes.push({ id: 'departments', label: labels.departments, icon: NAV_ICONS.departments, match: [], children: departmentNodes });
  if (sectorNodes.length > 0) nodes.push({ id: 'sectors', label: labels.sectors, icon: NAV_ICONS.sectors, match: [], children: sectorNodes });
  nodes.push(
    { id: 'tasks', label: labels.tasks, icon: NAV_ICONS.tasks, href: '/tasks', match: ['/tasks'] },
    {
      id: 'requests',
      label: labels.requests,
      icon: NAV_ICONS.requests,
      href: '/requests',
      match: ['/requests'],
      badge: pendingRequests > 0 ? pendingRequests : undefined,
    },
    toolsNode,
    { id: 'team', label: labels.team, icon: NAV_ICONS.team, href: '/team', match: ['/team'] },
  );
  return nodes;
}

function matchLength(pathname: string, prefix: string): number {
  if (prefix === '/') return pathname === '/' ? 1 : 0;
  return pathname === prefix || pathname.startsWith(`${prefix}/`) ? prefix.length : 0;
}

/** Id do item mais específico que corresponde à rota (o prefixo mais longo vence). */
export function resolveActiveId(nodes: NavNode[], pathname: string): string | null {
  let best: { id: string; len: number } | null = null;
  const visit = (list: NavNode[]) => {
    for (const n of list) {
      for (const p of n.match) {
        const len = matchLength(pathname, p);
        if (len > 0 && (!best || len > best.len)) best = { id: n.id, len };
      }
      if (n.children) visit(n.children);
    }
  };
  visit(nodes);
  return (best as { id: string } | null)?.id ?? null;
}

/** O nó ou algum descendente é o ativo. */
export function containsActive(node: NavNode, activeId: string | null): boolean {
  if (!activeId) return false;
  return node.id === activeId || !!node.children?.some((c) => containsActive(c, activeId));
}
