/**
 * DTOs das APIs da área de análise (/paineis; Etapa 12). Isomórfico: só tipos e rótulos.
 *
 * Todo indicador traz `scope`: `ATUAL` (situação de agora, não muda com as datas) ou `PERIODO` (eventos com data
 * dentro do período). A interface mostra "Situação atual" / "No período" a partir dele.
 */
import type { NegociosFilters, Prazo, ProjetosFilters } from './params';
import type { DeliveriesSeriesDTO, ProjetosAnalysis, StatusDistributionDTO } from './projetos-aggregate';
import type {
  ConversionDTO,
  GroupedSeriesDTO,
  NegociosFilterOptions,
  PipelineDTO,
  VolumeDTO,
} from './negocios-aggregate';
import type { AnalysisPeriodKey } from '@/lib/dashboards/period';

export type IndicatorScope = 'ATUAL' | 'PERIODO';

export const SCOPE_LABEL: Record<IndicatorScope, string> = { ATUAL: 'Situação atual', PERIODO: 'No período' };

export interface PanelRangeDTO {
  de: string;
  ate: string;
  days: number;
  /** ISO 8601 (início do dia `de` em São Paulo). */
  from: string;
  /** ISO 8601 (último milissegundo do dia `ate` em São Paulo). */
  to: string;
}

export interface PanelPeriodDTO extends PanelRangeDTO {
  key: AnalysisPeriodKey;
  /** Periodo_Anterior; `null` sem `comparar=1`. */
  previous: PanelRangeDTO | null;
}

export interface IndicatorDTO {
  key: string;
  label: string;
  value: number;
  scope: IndicatorScope;
  /** Valor do Periodo_Anterior (só indicadores `PERIODO`, só com `comparar=1`). */
  previous?: number;
  /** Texto de apoio (ex.: "não é faturamento"). */
  note?: string;
}

export const PRAZO_LABEL: Record<Prazo, string> = {
  atrasado: 'Atrasados',
  hoje: 'Vencem hoje',
  // "Próximos 7 dias" começa amanhã (hoje é a faixa `hoje`); o indicador "Vencem em até 7 dias" soma as duas.
  '7d': 'Próximos 7 dias',
  '30d': 'De 8 a 30 dias',
  depois: 'Depois de 30 dias',
};

export interface DeadlineGroupDTO {
  key: Prazo;
  label: string;
  count: number;
}

export type AttentionKind = 'ETAPA_ATRASADA' | 'PENDENCIA_CLIENTE' | 'TAREFA_ATRASADA' | 'PROPOSTA_PENDENTE' | 'REUNIAO_PROXIMA';

export interface AttentionItemDTO {
  kind: AttentionKind;
  title: string;
  /** Complemento curto (etapa, data). */
  detail?: string;
  href: string;
}

/** Resumo comercial da Visão Geral: só existe (a chave) para quem pode abrir a Visão Negócios. */
export interface GeralCommercialDTO {
  indicators: IndicatorDTO[];
  /** Diferencia o Ganho_Comercial de faturamento. */
  note: string;
  href: string;
}

export interface GeralDTO {
  view: 'geral';
  period: PanelPeriodDTO;
  indicators: IndicatorDTO[];
  deadlines: { scope: 'ATUAL'; groups: DeadlineGroupDTO[] };
  attention: { items: AttentionItemDTO[] };
  /** Gráficos de projetos (mesmo agregador da Visão Projetos, sem filtros). Agregados: valem para todo membro ativo. */
  charts: { deliveriesSeries: DeliveriesSeriesDTO; statusDistribution: StatusDistributionDTO };
  /** Ausente para quem não pode ver a Visão Negócios. */
  commercial?: GeralCommercialDTO;
}

export interface NegociosDTO {
  view: 'negocios';
  period: PanelPeriodDTO;
  indicators: IndicatorDTO[];
  note: string;
  filters: NegociosFilters;
  /** Filtros (`resp`, `etapa`, `origem`) que alteraram os números; seleção de gráfico e agrupamento não entram. */
  appliedFilters: string[];
  groupedSeries: GroupedSeriesDTO;
  pipelineByPhase: PipelineDTO;
  /** `null` = indisponível (nenhum lead tem origem registrada); veja `unavailable.leadsByOrigin`. */
  leadsByOrigin: VolumeDTO | null;
  leadsByAssignee: VolumeDTO;
  /** `null` quando a coorte (cards criados no período) está vazia; veja `unavailable.conversion`. */
  conversion: ConversionDTO | null;
  /** Motivo, em português, de cada gráfico/indicador devolvido como `null`. */
  unavailable: { leadsByOrigin?: string; conversion?: string };
  filterOptions: NegociosFilterOptions;
}

export interface ProjetosDetailDTO {
  scope: 'ATUAL';
  /** Etapas ativas atrasadas dos projetos que a pessoa pode ver em detalhe. */
  lateStages: number;
  /** Pendências do cliente abertas dos projetos que a pessoa pode ver em detalhe. */
  openClientPendencies: number;
  completedValue: { label: string; note: string; total: string; projects: number; scope: 'PERIODO'; previousTotal?: string };
}

export interface ProjetosDTO {
  view: 'projetos';
  period: PanelPeriodDTO;
  indicators: IndicatorDTO[];
  deadlines: { scope: 'ATUAL'; groups: DeadlineGroupDTO[] };
  statusCounts: { scope: 'ATUAL'; aguardando_alocacao: number; em_andamento: number; atrasado: number; concluido: number; cancelado: number };
  /** `null` para quem não vê o detalhe de nenhum projeto (campos ausentes, não zerados). */
  detail: ProjetosDetailDTO | null;
  /** Gráficos novos (mesmo agregador dos totais e da lista); respeitam os filtros. */
  charts: ProjetosAnalysis;
  filterOptions: { setores: { code: string; name: string }[] };
  filters: ProjetosFilters;
  /** Filtros que alteraram os gráficos e os indicadores do topo (`statusCounts` e `detail` não são filtrados). */
  appliedFilters: string[];
}

export const GANHO_NOTE =
  'Ganho comercial é a contagem de negócios fechados no funil de Negócios. Não é faturamento nem pagamento recebido.';
