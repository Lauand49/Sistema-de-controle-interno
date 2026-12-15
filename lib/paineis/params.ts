/**
 * Parâmetros de URL da área de análise (/paineis; Etapa 12), puro e isomórfico.
 *
 * `parsePanelQuery` transforma `URLSearchParams` em um objeto tipado ou devolve uma mensagem em português (as rotas
 * respondem 400). `serializePanelQuery` faz o caminho inverso: para qualquer consulta válida,
 * `parse(serialize(q))` devolve `q` (Property 5). Valores padrão não vão para a URL.
 *
 * Parâmetros desconhecidos são ignorados; os conhecidos são validados só nas visões a que pertencem.
 * Texto livre (`resp`, `etapa`, `origem`, `fase`) é só um identificador: as consultas ao banco o usam como valor
 * parametrizado e a permissão é decidida no servidor, nunca por estes parâmetros.
 */
import {
  ANALYSIS_PERIODS,
  DEFAULT_ANALYSIS_PERIOD,
  customRangeError,
  isValidDayKey,
  type AnalysisPeriodKey,
} from '@/lib/dashboards/period';
import type { StatusGeral } from '@/lib/execucao/status';

export type PanelView = 'geral' | 'negocios' | 'projetos';

export const AGRUPAR_VALUES = ['semana', 'mes'] as const;
export const SERIE_VALUES = ['propostas', 'ganhos', 'perdas'] as const;
export const SITUACAO_VALUES = ['aguardando_alocacao', 'em_andamento', 'atrasado', 'concluido', 'cancelado'] as const satisfies readonly StatusGeral[];
export const PRAZO_VALUES = ['atrasado', 'hoje', '7d', '30d', 'depois'] as const;

export const ETAPAS_VALUES = ['no_prazo', 'atrasada'] as const;
export type Agrupar = (typeof AGRUPAR_VALUES)[number];
export type Serie = (typeof SERIE_VALUES)[number];
export type Situacao = (typeof SITUACAO_VALUES)[number];
export type Prazo = (typeof PRAZO_VALUES)[number];
export type EtapasSituacao = (typeof ETAPAS_VALUES)[number];

export interface RangeParams {
  periodo: AnalysisPeriodKey;
  /** Só com `periodo: 'custom'` (AAAA-MM-DD, America/Sao_Paulo). */
  de?: string;
  ate?: string;
  comparar: boolean;
}

export interface NegociosFilters {
  /** userId do responsável. */
  resp?: string;
  /** id da etapa (fase) do funil. */
  etapa?: string;
  /** Origem do lead. */
  origem?: string;
  agrupar: Agrupar;
  /** Seleção feita ao clicar num gráfico. */
  serie?: Serie;
  /** Início do bucket selecionado (AAAA-MM-DD). */
  bucket?: string;
  /** Etapa selecionada no gráfico do funil. */
  fase?: string;
}

export interface ProjetosFilters {
  /** Código da unidade executora da etapa. */
  setor?: string;
  situacao?: Situacao;
  prazo?: Prazo;
  /** Situação da ETAPA ativa (no prazo ou atrasada), vinda do gráfico de barras empilhadas por setor. */
  etapas?: EtapasSituacao;
  /** Pessoa na equipe (ProjectStageMember) de alguma etapa do projeto. Único vínculo confiável com "responsável". */
  resp?: string;
}

export type PanelQuery =
  | { view: 'geral'; range: RangeParams }
  | { view: 'negocios'; range: RangeParams; filters: NegociosFilters }
  | { view: 'projetos'; range: RangeParams; filters: ProjetosFilters };

export type ParseResult = { ok: true; query: PanelQuery } | { ok: false; message: string };

const MAX_TEXT = 100;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SETOR_RE = /^[A-Z][A-Z0-9_]{0,39}$/;

class ParamError extends Error {}

function fail(message: string): never {
  throw new ParamError(message);
}

/** Valor único do parâmetro; vazio conta como ausente; repetido é erro. */
function single(sp: URLSearchParams, name: string): string | undefined {
  const all = sp.getAll(name);
  if (all.length > 1) fail(`O parâmetro "${name}" foi informado mais de uma vez.`);
  return all[0] === undefined || all[0] === '' ? undefined : all[0];
}

function oneOf<T extends string>(raw: string | undefined, values: readonly T[], label: string): T | undefined {
  if (raw === undefined) return undefined;
  if (!(values as readonly string[]).includes(raw)) fail(`${label} inválido. Use ${values.join(', ')}.`);
  return raw as T;
}

function text(raw: string | undefined, label: string): string | undefined {
  if (raw === undefined) return undefined;
  if (raw !== raw.trim() || raw.length > MAX_TEXT || CONTROL_CHARS.test(raw)) {
    fail(`${label} inválido.`);
  }
  return raw;
}

function parseRange(sp: URLSearchParams): RangeParams {
  const periodo = oneOf(single(sp, 'periodo'), ANALYSIS_PERIODS, 'Período') ?? DEFAULT_ANALYSIS_PERIOD;
  const de = single(sp, 'de');
  const ate = single(sp, 'ate');
  const comparRaw = single(sp, 'comparar');
  if (comparRaw !== undefined && comparRaw !== '1' && comparRaw !== '0') fail('Comparação inválida. Use comparar=1.');
  const range: RangeParams = { periodo, comparar: comparRaw === '1' };
  if (periodo === 'custom') {
    const error = customRangeError(de, ate);
    if (error) fail(error);
    range.de = de;
    range.ate = ate;
  } else if (de !== undefined || ate !== undefined) {
    fail('As datas "de" e "ate" só valem com periodo=custom.');
  }
  return range;
}

function parseNegocios(sp: URLSearchParams): NegociosFilters {
  const bucket = single(sp, 'bucket');
  if (bucket !== undefined && !isValidDayKey(bucket)) fail('Bucket inválido. Use o formato AAAA-MM-DD.');
  const filters: NegociosFilters = {
    agrupar: oneOf(single(sp, 'agrupar'), AGRUPAR_VALUES, 'Agrupamento') ?? 'semana',
  };
  const resp = text(single(sp, 'resp'), 'Responsável');
  const etapa = text(single(sp, 'etapa'), 'Etapa');
  const origem = text(single(sp, 'origem'), 'Origem');
  const fase = text(single(sp, 'fase'), 'Fase');
  const serie = oneOf(single(sp, 'serie'), SERIE_VALUES, 'Série');
  if (resp !== undefined) filters.resp = resp;
  if (etapa !== undefined) filters.etapa = etapa;
  if (origem !== undefined) filters.origem = origem;
  if (serie !== undefined) filters.serie = serie;
  if (bucket !== undefined) filters.bucket = bucket;
  if (fase !== undefined) filters.fase = fase;
  return filters;
}

function parseProjetos(sp: URLSearchParams): ProjetosFilters {
  const filters: ProjetosFilters = {};
  const setor = single(sp, 'setor');
  if (setor !== undefined) {
    if (!SETOR_RE.test(setor)) fail('Setor inválido.');
    filters.setor = setor;
  }
  const situacao = oneOf(single(sp, 'situacao'), SITUACAO_VALUES, 'Situação');
  if (situacao !== undefined) filters.situacao = situacao;
  const prazo = oneOf(single(sp, 'prazo'), PRAZO_VALUES, 'Prazo');
  if (prazo !== undefined) filters.prazo = prazo;
  const etapas = oneOf(single(sp, 'etapas'), ETAPAS_VALUES, 'Situação da etapa');
  if (etapas !== undefined) filters.etapas = etapas;
  const resp = text(single(sp, 'resp'), 'Responsável');
  if (resp !== undefined) filters.resp = resp;
  return filters;
}

export function parsePanelQuery(view: PanelView, sp: URLSearchParams): ParseResult {
  try {
    const range = parseRange(sp);
    if (view === 'geral') return { ok: true, query: { view, range } };
    if (view === 'negocios') return { ok: true, query: { view, range, filters: parseNegocios(sp) } };
    return { ok: true, query: { view, range, filters: parseProjetos(sp) } };
  } catch (error) {
    if (error instanceof ParamError) return { ok: false, message: error.message };
    throw error;
  }
}

/** Query string canônica (sem valores padrão), na mesma ordem sempre. */
export function serializePanelQuery(query: PanelQuery): URLSearchParams {
  const sp = new URLSearchParams();
  const { range } = query;
  if (range.periodo !== DEFAULT_ANALYSIS_PERIOD) sp.set('periodo', range.periodo);
  if (range.periodo === 'custom') {
    if (range.de) sp.set('de', range.de);
    if (range.ate) sp.set('ate', range.ate);
  }
  if (range.comparar) sp.set('comparar', '1');
  if (query.view === 'negocios') {
    const f = query.filters;
    if (f.resp !== undefined) sp.set('resp', f.resp);
    if (f.etapa !== undefined) sp.set('etapa', f.etapa);
    if (f.origem !== undefined) sp.set('origem', f.origem);
    if (f.agrupar !== 'semana') sp.set('agrupar', f.agrupar);
    if (f.serie !== undefined) sp.set('serie', f.serie);
    if (f.bucket !== undefined) sp.set('bucket', f.bucket);
    if (f.fase !== undefined) sp.set('fase', f.fase);
  } else if (query.view === 'projetos') {
    const f = query.filters;
    if (f.setor !== undefined) sp.set('setor', f.setor);
    if (f.situacao !== undefined) sp.set('situacao', f.situacao);
    if (f.prazo !== undefined) sp.set('prazo', f.prazo);
    if (f.etapas !== undefined) sp.set('etapas', f.etapas);
    if (f.resp !== undefined) sp.set('resp', f.resp);
  }
  return sp;
}

/** Nomes dos filtros (fora do período) com valor, para os chips de "filtros ativos". */
export function activeFilterKeys(query: PanelQuery): string[] {
  if (query.view === 'geral') return [];
  const filters = query.filters as unknown as Record<string, unknown>;
  const defaults: Record<string, unknown> = { agrupar: 'semana' };
  return Object.keys(filters).filter((k) => filters[k] !== undefined && filters[k] !== defaults[k]);
}
