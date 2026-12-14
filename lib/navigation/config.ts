/**
 * Configuração padrão da navegação lateral.
 *
 * O componente da barra lateral e `build.ts` não conhecem nenhuma unidade específica: tudo que é
 * "nome de EJ" (rótulos, ícone por unidade, apelidos de rota, ferramentas) vem daqui ou dos dados
 * (`/api/units`, perfil). Este arquivo só define apresentação (rótulos, ícones, rotas); **quais unidades existem** vem
 * sempre de `/api/units`, sem lista fixa. Para adaptar a outra EJ, troque este objeto (hoje o padrão cobre a SciTec jr.);
 * quando houver configuração por organização, ela poderá fornecer um `NavConfig` sem mexer no componente.
 */
import {
  Building2,
  Calculator,
  FileSpreadsheet,
  Filter,
  FolderKanban,
  Home,
  LayoutGrid,
  Layers,
  LayoutDashboard,
  Palette,
  Pickaxe,
  Scale,
  Send,
  Users,
  UserRound,
  CheckSquare,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { canUseNegociosTools, type Person } from '@/lib/permissions';

/** Tipo da unidade como devolvido por `/api/units`. */
export type NavUnitType = 'DEPARTAMENTO' | 'SETOR';

export interface NavUnit {
  code: string;
  name: string;
  type: NavUnitType;
}

export interface NavToolConfig {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** Permissão de exibição (a API continua verificando no servidor). */
  allowed: (p: Person | null | undefined) => boolean;
}

export interface NavConfig {
  labels: {
    home: string;
    panels: string;
    projects: string;
    departments: string;
    sectors: string;
    tasks: string;
    requests: string;
    tools: string;
    /** Primeiro item do grupo de ferramentas (página /tools). */
    toolsOverview: string;
    team: string;
    /** Marca no item da unidade principal da pessoa. */
    primaryUnit: string;
  };
  /** Ícone padrão por tipo de unidade. */
  unitIconsByType: Record<NavUnitType, LucideIcon>;
  /** Ícones específicos por código de unidade (opcional). */
  unitIconsByCode: Record<string, LucideIcon>;
  /** Rota da página da unidade; `null` = a unidade não tem página própria. */
  unitHref: (unit: NavUnit) => string | null;
  /** Rotas extras que destacam a unidade (ex.: funil que pertence a uma unidade). */
  unitRouteAliases: Record<string, string[]>;
  tools: NavToolConfig[];
}

export const DEFAULT_NAV_CONFIG: NavConfig = {
  labels: {
    home: 'Início',
    panels: 'Painéis',
    projects: 'Projetos',
    departments: 'Departamentos',
    sectors: 'Setores',
    tasks: 'Tarefas',
    requests: 'Solicitações',
    tools: 'Ferramentas',
    toolsOverview: 'Visão geral',
    team: 'Equipe',
    primaryUnit: 'Principal',
  },
  unitIconsByType: { DEPARTAMENTO: Building2, SETOR: Layers },
  unitIconsByCode: { NEGOCIOS: Building2, ADMJURFIN: Scale, GENTE: Users, MIDIAS: Palette },
  // Departamentos têm página própria em /setores/[dept]; setores só têm o painel da unidade.
  unitHref: (u) => (u.type === 'DEPARTAMENTO' ? `/setores/${u.code.toLowerCase()}` : `/paineis/unidades/${u.code}`),
  unitRouteAliases: { NEGOCIOS: ['/pipe'] },
  tools: [
    { id: 'lead-miner', label: 'Minerador de Leads', href: '/tools/lead-miner', icon: Pickaxe, allowed: canUseNegociosTools },
    { id: 'lead-filter', label: 'Triagem de Leads', href: '/tools/lead-filter', icon: Filter, allowed: canUseNegociosTools },
    { id: 'lead-sheet', label: 'Planilha de Leads', href: '/tools/lead-sheet', icon: FileSpreadsheet, allowed: canUseNegociosTools },
    { id: 'pricing', label: 'Precificação', href: '/tools/pricing', icon: Calculator, allowed: canUseNegociosTools },
  ],
};

/**
 * Unidades cujo painel exibe a seção "Execução de projetos" (as que vendem e entregam os projetos).
 * Na SciTec jr. é Negócios; outra EJ troca este valor sem mexer nos componentes.
 */
export const EXECUTION_DASHBOARD_UNIT_CODES: readonly string[] = ['NEGOCIOS'];

/** Ícones dos destinos principais (separados dos rótulos para que a configuração só troque texto). */
export const NAV_ICONS = {
  home: Home,
  panels: LayoutDashboard,
  projects: FolderKanban,
  departments: Building2,
  sectors: Layers,
  tasks: CheckSquare,
  requests: Send,
  tools: Wrench,
  toolsOverview: LayoutGrid,
  team: UserRound,
} satisfies Record<string, LucideIcon>;
