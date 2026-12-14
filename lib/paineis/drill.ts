/**
 * Seleção de gráfico (drill-down) da Visão Projetos, guardada na URL em `ver` (puro e isomórfico).
 *
 * Formatos: `etapas:SETOR`, `etapas:SETOR:atrasada|no_prazo`, `prazo:7d`, `status:atrasado`, `entregas:AAAA-MM-DD`.
 * A seleção NÃO é um filtro: os gráficos continuam mostrando o recorte dos filtros e a lista aplica a seleção por cima
 * (`drillFilters`), o que mantém a contagem da lista igual à do elemento clicado. Valor inválido vira `null` (sem drill).
 * Na Visão Negócios a seleção usa os parâmetros `serie`, `bucket` e `fase` do parser.
 */
import { isValidDayKey } from '@/lib/dashboards/period';
import { ETAPAS_VALUES, PRAZO_VALUES, SITUACAO_VALUES, type EtapasSituacao, type Prazo, type ProjetosFilters, type Situacao } from './params';
import { PRAZO_LABEL } from './types';
export type ProjetosDrill =
  | { alvo: 'etapas'; setor: string; etapas?: EtapasSituacao }
  | { alvo: 'prazo'; prazo: Prazo }
  | { alvo: 'status'; situacao: Situacao }
  | { alvo: 'entregas'; bucket: string };
const SETOR_RE = /^[A-Z][A-Z0-9_]{0,39}$/;
export function parseDrill(raw: string | null | undefined): ProjetosDrill | null {
  if (!raw) return null;
  const [alvo, a, b, ...rest] = raw.split(':');
  if (rest.length > 0 || a === undefined || a === '') return null;
  if (alvo === 'etapas') {
    if (!SETOR_RE.test(a)) return null;
    if (b === undefined) return { alvo, setor: a };
    return (ETAPAS_VALUES as readonly string[]).includes(b) ? { alvo, setor: a, etapas: b as EtapasSituacao } : null;
  }
  if (b !== undefined) return null;
  if (alvo === 'prazo') return (PRAZO_VALUES as readonly string[]).includes(a) ? { alvo, prazo: a as Prazo } : null;
  if (alvo === 'status') return (SITUACAO_VALUES as readonly string[]).includes(a) ? { alvo, situacao: a as Situacao } : null;
  if (alvo === 'entregas') return isValidDayKey(a) ? { alvo, bucket: a } : null;
  return null;
}
export function serializeDrill(d: ProjetosDrill): string {
  switch (d.alvo) {
    case 'etapas':
      return d.etapas ? `etapas:${d.setor}:${d.etapas}` : `etapas:${d.setor}`;
    case 'prazo':
      return `prazo:${d.prazo}`;
    case 'status':
      return `status:${d.situacao}`;
    case 'entregas':
      return `entregas:${d.bucket}`;
  }
}
/** Filtros da lista: os da URL com a seleção por cima (só a dimensão clicada é substituída). */
export function drillFilters(base: ProjetosFilters, d: ProjetosDrill): ProjetosFilters {
  const out: ProjetosFilters = { ...base };
  if (d.alvo === 'etapas') {
    out.setor = d.setor;
    if (d.etapas) out.etapas = d.etapas;
    else delete out.etapas;
  } else if (d.alvo === 'prazo') out.prazo = d.prazo;
  else if (d.alvo === 'status') out.situacao = d.situacao;
  return out;
}
const STATUS_TEXT: Record<Situacao, string> = {
  aguardando_alocacao: 'Aguardando alocação',
  em_andamento: 'Em andamento',
  atrasado: 'Atrasados',
  concluido: 'Concluídos',
  cancelado: 'Cancelados',
};
export function drillLabel(d: ProjetosDrill, names: { setor?: (code: string) => string; bucket?: (start: string) => string } = {}): string {
  switch (d.alvo) {
    case 'etapas': {
      const setor = names.setor?.(d.setor) ?? d.setor;
      if (d.etapas === 'atrasada') return `Etapas atrasadas, ${setor}`;
      if (d.etapas === 'no_prazo') return `Etapas no prazo, ${setor}`;
      return `Etapas ativas, ${setor}`;
    }
    case 'prazo':
      return `Prazo: ${PRAZO_LABEL[d.prazo]}`;
    case 'status':
      return `Situação: ${STATUS_TEXT[d.situacao]}`;
    case 'entregas':
      return `Entregas, ${names.bucket?.(d.bucket) ?? d.bucket}`;
  }
}
/** Escopo do recorte: entregas são do período; o resto é a situação de agora. */
export function drillScope(d: ProjetosDrill): 'ATUAL' | 'PERIODO' {
  return d.alvo === 'entregas' ? 'PERIODO' : 'ATUAL';
}
