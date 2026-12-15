'use client';
import React from 'react';
import { Filter, Percent, Rows3 } from 'lucide-react';
import { ChartFrame } from '@/components/charts/ChartFrame';
import { HorizontalBars } from '@/components/charts/HorizontalBars';
import { GroupedColumns, type GroupedSelection } from '@/components/charts/GroupedColumns';
import { DashboardSection } from '@/components/dashboards/DashboardSection';
import { formatDayKey } from '@/lib/dashboards/format';
import { filterChips } from '@/lib/paineis/filter-chips';
import { SERIE_LABEL, SERIES, type NegociosListItem, type VolumeDTO } from '@/lib/paineis/negocios-aggregate';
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
  { key: 'propostas', label: SERIE_LABEL.propostas, tone: 'info' },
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
  const isOutcome = (stageType: string) => stageType === 'GANHO' || stageType === 'PERDIDO';
  const openPhases = pipeline.phases.filter((p) => !isOutcome(p.stageType));
  const outcomePhases = pipeline.phases.filter((p) => isOutcome(p.stageType));
  /** "Cards em andamento": só etapas abertas; Ganho e Perdido ficam de fora. */
  const openTotal = openPhases.reduce((a, p) => a + p.count, 0);
  const barMax = Math.max(1, ...pipeline.phases.map((p) => p.count));
  const previous = data.period.previous;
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
        {previous ? (
          <p className="text-xs text-fg-muted" data-testid="compare-ranges">
            Comparando {periodLabel} com o período anterior, {formatDayKey(previous.de)} a {formatDayKey(previous.ate)}.
          </p>
        ) : null}
        <GanhoNote note={data.note} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <ChartFrame
            title="Propostas, ganhos e perdas"
            scope="PERIODO"
            periodLabel={periodLabel}
            total={SERIES.map((s) => ({ value: group.totals[s], label: SERIE_LABEL[s] }))}
            dataTable={{
              headers: [filters.agrupar === 'mes' ? 'Mês' : 'Semana', ...SERIES.map((s) => SERIE_LABEL[s])],
              rows: group.buckets.map((b) => ({
                key: b.start,
                cells: [`${b.label} (${formatDayKey(b.start)} a ${formatDayKey(b.end)})`, b.propostas, b.ganhos, b.perdas],
              })),
            }}
          >
            <div className="mb-3">
              <SegmentedToggle
                label="Agrupar por"
                value={filters.agrupar}
                options={AGRUPAR_OPTIONS}
                onChange={(v) => nav.navigate(withAgrupar(query, v))}
              />
            </div>
            <GroupedColumns
              ariaLabel="Propostas, ganhos e perdas"
              buckets={group.buckets.map((b) => ({
                key: b.start,
                label: b.label,
                context: `${formatDayKey(b.start)} a ${formatDayKey(b.end)}`,
                values: { propostas: b.propostas, ganhos: b.ganhos, perdas: b.perdas },
              }))}
              series={SERIES_DEFS}
              selected={selected}
              onSelect={(s) => select({ serie: s.serie as Serie | undefined, bucket: s.bucket })}
              emptyMessage="Nenhum evento no período."
            />
          </ChartFrame>
        </div>
        <div className="min-w-0">
          <ChartFrame
            title="Cards por etapa"
            scope="ATUAL"
            total={{ value: openTotal, label: 'Cards em andamento' }}
            dataTable={{
              headers: ['Etapa', 'Cards'],
              rows: pipeline.phases.map((p) => ({ key: p.id, cells: [p.name, p.count] })),
            }}
          >
            {pipeline.phases.length === 0 ? (
              <p className="text-sm text-fg-muted">Nenhuma etapa no funil.</p>
            ) : (
              <div className="space-y-5">
                <HorizontalBars
                  ariaLabel="Cards em andamento por etapa, na ordem do funil"
                  items={openPhases.map((p) => ({ key: p.id, label: p.name, value: p.count, onSelect: () => select({ fase: p.id }), selected: filters.fase === p.id }))}
                  max={barMax}
                />
                <div>
                  <h4 className="mb-1.5 border-t border-border pt-3 text-sm font-semibold text-fg">Desfechos</h4>
                  {outcomePhases.length === 0 ? (
                    <p className="text-sm text-fg-muted">Nenhuma etapa de desfecho no funil.</p>
                  ) : (
                    <>
                      <HorizontalBars
                        ariaLabel="Desfechos: ganho"
                        tone="success"
                        items={outcomePhases.filter((p) => p.stageType === 'GANHO').map((p) => ({ key: p.id, label: p.name, value: p.count, onSelect: () => select({ fase: p.id }), selected: filters.fase === p.id }))}
                        max={barMax}
                      />
                      <HorizontalBars
                        ariaLabel="Desfechos: perdido"
                        tone="danger"
                        items={outcomePhases.filter((p) => p.stageType !== 'GANHO').map((p) => ({ key: p.id, label: p.name, value: p.count, onSelect: () => select({ fase: p.id }), selected: filters.fase === p.id }))}
                        max={barMax}
                      />
                    </>
                  )}
                </div>
              </div>
            )}
          </ChartFrame>
        </div>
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
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <DashboardSection
          title="Taxa de conversão"
          icon={Percent}
          description={`${SCOPE_LABEL.PERIODO}: coorte de cards criados em ${periodLabel}`}
          className="min-w-0"
        >
          {data.conversion ? (
            <div>
              <p className="text-3xl font-semibold tabular-nums text-fg" data-testid="conversion-value">
                {Math.round(data.conversion.rate * 100)}% · {data.conversion.numerator} de {data.conversion.denominator} cards
              </p>
              <p className="mt-1 text-sm text-fg-muted">
                Cards criados de {formatDayKey(data.conversion.de)} a {formatDayKey(data.conversion.ate)} que hoje são ganho comercial.
              </p>
            </div>
          ) : (
            <p className="text-sm text-fg-muted">{data.unavailable.conversion ?? 'Indisponível.'}</p>
          )}
        </DashboardSection>
        <div className="min-w-0">
          {data.leadsByOrigin ? (
            <VolumeBars title="Leads por origem" noun="Origem" volume={data.leadsByOrigin} periodLabel={periodLabel} empty="Nenhum lead no período." />
          ) : (
            <DashboardSection title="Leads por origem" icon={Rows3} description={`${SCOPE_LABEL.PERIODO}: leads criados em ${periodLabel}`}>
              <p className="text-sm text-fg-muted">{data.unavailable.leadsByOrigin ?? 'Indisponível.'}</p>
            </DashboardSection>
          )}
        </div>
        <div className="min-w-0">
          <VolumeBars title="Leads por responsável" noun="Responsável" volume={data.leadsByAssignee} periodLabel={periodLabel} empty="Nenhum lead no período." />
        </div>
      </div>
    </div>
  );
}

/** Leads por origem ou por responsável: barras horizontais em ordem decrescente, números à direita, zero é dado observado. */
function VolumeBars({
  title,
  noun,
  volume,
  periodLabel,
  empty,
}: {
  title: string;
  noun: string;
  volume: VolumeDTO;
  periodLabel: string;
  empty: string;
}) {
  const items = [...volume.items].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'));
  return (
    <ChartFrame
      title={title}
      scope="PERIODO"
      periodLabel={periodLabel}
      total={{ value: volume.total, label: 'leads criados no período' }}
      dataTable={{ headers: [noun, 'Leads'], rows: items.map((i) => ({ key: i.key || 'sem', cells: [i.label, i.count] })) }}
    >
      {items.length === 0 ? (
        <p className="text-sm text-fg-muted">{empty}</p>
      ) : (
        <HorizontalBars ariaLabel={title} items={items.map((i) => ({ key: i.key || 'sem', label: i.label, value: i.count }))} />
      )}
    </ChartFrame>
  );
}
