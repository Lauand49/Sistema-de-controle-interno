'use client';
import React from 'react';
import { BarChart3, Filter, Percent, Rows3, UserRound, Workflow } from 'lucide-react';
import { BarChart } from '@/components/charts/BarChart';
import { GroupedColumns, type GroupedSelection } from '@/components/charts/GroupedColumns';
import { DashboardSection } from '@/components/dashboards/DashboardSection';
import { formatDayKey } from '@/lib/dashboards/format';
import { filterChips } from '@/lib/paineis/filter-chips';
import { SERIE_LABEL, SERIES, type NegociosListItem } from '@/lib/paineis/negocios-aggregate';
import { serializePanelQuery, type PanelQuery, type Serie } from '@/lib/paineis/params';
import {
  clearAllFilters,
  hasNegociosSelection,
  withAgrupar,
  withFilter,
  withNegociosSelection,
  type FilterKey,
} from '@/lib/paineis/query-edit';
import { SCOPE_LABEL, type NegociosDTO } from '@/lib/paineis/types';
import { ActiveFilters } from './ActiveFilters';
import { DrillDownPanel } from './DrillDownPanel';
import { FilterSelect } from './FilterSelect';
import { IndicatorGrid } from './IndicatorGrid';
import { GanhoNote, SegmentedToggle, periodText } from './shared';
import { usePanelQuery } from './usePanelQuery';
type CardItem = Omit<NegociosListItem, 'phaseId'> & { href: string };
const SERIES_DEFS = [
  { key: 'propostas', label: SERIE_LABEL.propostas, tone: 5 },
  { key: 'ganhos', label: SERIE_LABEL.ganhos, tone: 'success' },
  { key: 'perdas', label: SERIE_LABEL.perdas, tone: 'danger' },
] as const;
const AGRUPAR_OPTIONS = [
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mês' },
] as const;
function bucketText(data: NegociosDTO, start: string): string {
  const b = data.groupedSeries.buckets.find((x) => x.start === start);
  return b ? `${formatDayKey(b.start)} a ${formatDayKey(b.end)}` : formatDayKey(start);
}
/**
 * Visão Negócios. Acima da dobra: indicadores comerciais e os dois gráficos principais (colunas agrupadas "No período" e
 * pipeline atual "Situação atual"); a lista do recorte clicado abre logo abaixo. Seleção, filtros, agrupamento e período
 * ficam na URL (`serie`, `bucket`, `fase`, `resp`, `etapa`, `origem`, `agrupar`, `periodo`...).
 */
export function NegociosView({ data, query }: { data: NegociosDTO; query: PanelQuery }) {
  const nav = usePanelQuery('negocios');
  if (query.view !== 'negocios') return null;
  const filters = query.filters;
  const periodLabel = periodText(data.period);
  const options = data.filterOptions;
  const chips = filterChips(query, { negocios: options });
  const edit = (key: FilterKey, value: string | undefined) => nav.navigate(withFilter(query, key, value));
  const sameSelection = (sel: { serie?: Serie; bucket?: string; fase?: string }) =>
    filters.serie === sel.serie && filters.bucket === sel.bucket && filters.fase === sel.fase;
  const select = (sel: { serie?: Serie; bucket?: string; fase?: string }) =>
    nav.navigate(withNegociosSelection(query, sameSelection(sel) ? null : sel), { mode: 'push' });
  const closeDrill = () => nav.navigate(withNegociosSelection(query, null), { mode: 'push' });
  const drillOpen = hasNegociosSelection(filters);
  let drillTitle = '';
  let drillScope: 'ATUAL' | 'PERIODO' = 'PERIODO';
  let noun: [string, string] = ['card', 'cards'];
  if (filters.fase !== undefined) {
    drillTitle = `Etapa: ${data.pipelineByPhase.phases.find((p) => p.id === filters.fase)?.name ?? filters.fase}`;
    drillScope = 'ATUAL';
  } else if (drillOpen) {
    const when = filters.bucket ? bucketText(data, filters.bucket) : periodLabel;
    drillTitle = `${filters.serie ? SERIE_LABEL[filters.serie] : 'Propostas, ganhos e perdas'}, ${when}`;
    if (!filters.serie) noun = ['registro', 'registros'];
  }
  const drillUrl = `/api/paineis/negocios/cards?${serializePanelQuery(query).toString()}`;
  const selected: GroupedSelection | null =
    filters.bucket !== undefined ? { serie: filters.serie, bucket: filters.bucket } : null;
  const group = data.groupedSeries;
  const pipeline = data.pipelineByPhase;
  return (
    <div className="space-y-6">
      <section aria-label="Filtros" className="space-y-3 rounded-card border border-border bg-surface-raised p-3 sm:p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-fg-muted">
          <Filter className="h-3.5 w-3.5 text-primary-soft" aria-hidden="true" />
          Filtros
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
          <FilterSelect
            label="Responsável"
            value={filters.resp}
            options={options.responsaveis.map((r) => ({ value: r.id, label: r.name }))}
            onChange={(v) => edit('resp', v)}
          />
          <FilterSelect
            label="Etapa"
            value={filters.etapa}
            options={options.etapas.map((e) => ({ value: e.id, label: e.name }))}
            onChange={(v) => edit('etapa', v)}
          />
          {options.origens.length > 0 || filters.origem !== undefined ? (
            <FilterSelect
              label="Origem do lead"
              value={filters.origem}
              options={options.origens.map((o) => ({ value: o.key, label: o.label }))}
              onChange={(v) => edit('origem', v)}
            />
          ) : null}
        </div>
        <ActiveFilters chips={chips} onRemove={(key) => edit(key, undefined)} onClear={() => nav.navigate(clearAllFilters(query))} />
      </section>
      <div className="space-y-3">
        <IndicatorGrid indicators={data.indicators.map(({ note: _note, ...i }) => i)} />
        <GanhoNote note={data.note} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <DashboardSection
          title="Propostas, ganhos e perdas"
          icon={BarChart3}
          description={`${SCOPE_LABEL.PERIODO}: ${periodLabel}`}
          className="min-w-0 lg:col-span-2"
          actions={
            <SegmentedToggle
              label="Agrupar por"
              value={filters.agrupar}
              options={AGRUPAR_OPTIONS}
              onChange={(v) => nav.navigate(withAgrupar(query, v))}
            />
          }
        >
          <GroupedColumns
            title="Propostas, ganhos e perdas"
            hideTitle
            scope="PERIODO"
            periodLabel={periodLabel}
            buckets={group.buckets.map((b) => ({
              key: b.start,
              label: b.label,
              values: { propostas: b.propostas, ganhos: b.ganhos, perdas: b.perdas },
            }))}
            series={SERIES_DEFS}
            selected={selected}
            onSelect={(s) => select({ serie: s.serie as Serie | undefined, bucket: s.bucket })}
            bucketHeader={filters.agrupar === 'mes' ? 'Mês' : 'Semana'}
            emptyMessage="Nenhum evento no período."
          />
          <p className="mt-3 text-xs text-fg-muted" data-testid="series-totals">
            Total no período: {SERIES.map((s) => `${group.totals[s]} ${SERIE_LABEL[s].toLowerCase()}`).join(' · ')}
          </p>
        </DashboardSection>
        <DashboardSection
          title="Pipeline por etapa"
          icon={Workflow}
          description={`${SCOPE_LABEL.ATUAL}: cards abertos agora (${pipeline.total})`}
          className="min-w-0"
        >
          <BarChart
            title="Pipeline por etapa"
            hideTitle
            ordered
            scope="ATUAL"
            items={pipeline.phases.map((p) => ({ key: p.id, label: p.name, value: p.count }))}
            itemHeader="Etapa"
            valueHeader="Cards"
            selectedKey={filters.fase ?? null}
            onSelect={(fase) => select({ fase })}
            emptyMessage="Nenhuma etapa no funil."
          />
        </DashboardSection>
      </div>
      {drillOpen ? (
        <DrillDownPanel<CardItem>
          title={drillTitle}
          scope={drillScope}
          periodLabel={drillScope === 'PERIODO' ? periodLabel : undefined}
          url={drillUrl}
          noun={noun}
          onClose={closeDrill}
          toRow={(item) => ({
            key: `${item.id}-${item.serie ?? ''}`,
            title: item.title,
            detail: `${item.phaseName || 'Sem etapa'} · ${item.assigneeName ?? 'Sem responsável'}`,
            badge: item.serie && !filters.serie ? SERIE_LABEL[item.serie] : undefined,
            href: item.href,
          })}
        />
      ) : null}
      <div className="grid gap-6 lg:grid-cols-3">
        <DashboardSection
          title="Taxa de conversão"
          icon={Percent}
          description={`${SCOPE_LABEL.PERIODO}: coorte de cards criados em ${periodLabel}`}
          className="min-w-0"
        >
          {data.conversion ? (
            <div>
              <p className="text-3xl font-semibold tabular-nums text-fg">{Math.round(data.conversion.rate * 100)}%</p>
              <p className="mt-1 text-sm text-fg">
                {data.conversion.numerator} de {data.conversion.denominator} cards da coorte viraram ganho comercial
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                Coorte: {data.conversion.cohort.toLowerCase()} ({formatDayKey(data.conversion.de)} a {formatDayKey(data.conversion.ate)}). Denominador:{' '}
                {data.conversion.denominator}.
              </p>
            </div>
          ) : (
            <p className="text-sm text-fg-muted">{data.unavailable.conversion ?? 'Indisponível.'}</p>
          )}
        </DashboardSection>
        <DashboardSection title="Leads por origem" icon={Rows3} description={`${SCOPE_LABEL.PERIODO}: leads criados em ${periodLabel}`} className="min-w-0">
          {data.leadsByOrigin ? (
            <BarChart
              title="Leads por origem"
              hideTitle
              scope="PERIODO"
              periodLabel={periodLabel}
              items={data.leadsByOrigin.items.map((i) => ({ key: i.key, label: i.label, value: i.count }))}
              itemHeader="Origem"
              valueHeader="Leads"
              emptyMessage="Nenhum lead no período."
            />
          ) : (
            <p className="text-sm text-fg-muted">{data.unavailable.leadsByOrigin ?? 'Indisponível.'}</p>
          )}
        </DashboardSection>
        <DashboardSection title="Leads por responsável" icon={UserRound} description={`${SCOPE_LABEL.PERIODO}: leads criados em ${periodLabel}`} className="min-w-0">
          <BarChart
            title="Leads por responsável"
            hideTitle
            scope="PERIODO"
            periodLabel={periodLabel}
            items={data.leadsByAssignee.items.map((i) => ({ key: i.key || 'sem', label: i.label, value: i.count }))}
            itemHeader="Responsável"
            valueHeader="Leads"
            emptyMessage="Nenhum lead no período."
          />
        </DashboardSection>
      </div>
    </div>
  );
}
