'use client';
import React from 'react';
import { ClipboardList, Filter } from 'lucide-react';
import { ChartFrame, type DataTableSpec } from '@/components/charts/ChartFrame';
import { PairedBars, type PairedGroup } from '@/components/charts/PairedBars';
import { DashboardSection, SectionEmpty } from '@/components/dashboards/DashboardSection';
import { StatCard } from '@/components/ui/Display';
import { formatDayKey, formatInt } from '@/lib/dashboards/format';
import { saoPauloDayKey } from '@/lib/dashboards/period';
import { drillFilters, drillLabel, drillScope, serializeDrill, type ProjetosDrill } from '@/lib/paineis/drill';
import { filterChips } from '@/lib/paineis/filter-chips';
import { PRAZO_VALUES, SITUACAO_VALUES, serializePanelQuery, type PanelQuery } from '@/lib/paineis/params';
import { STATUS_LABEL, type ProjetoListItem } from '@/lib/paineis/projetos-aggregate';
import { clearAllFilters, withFilter, type FilterKey } from '@/lib/paineis/query-edit';
import { PRAZO_LABEL, SCOPE_LABEL, type ProjetosDTO } from '@/lib/paineis/types';
import { formatBRL, pluralize } from '@/lib/ui/format';
import { ActiveFilters } from './ActiveFilters';
import { DrillDownPanel } from './DrillDownPanel';
import { FilterSelect } from './FilterSelect';
import { IndicatorGrid } from './IndicatorGrid';
import { DeadlineStrip, DeliveriesChart, StatusChart } from './ProjectCharts';
import { periodText } from './shared';
import { usePanelQuery } from './usePanelQuery';
type ListItem = ProjetoListItem & { href: string };
const dayOf = (iso: string) => formatDayKey(saoPauloDayKey(new Date(iso)));
function rowOf(item: ListItem) {
  const parts: string[] = [];
  if (item.setor) parts.push(`Etapa ${item.stageOrder} · ${item.setor.name}`);
  if (item.effectiveDueDate) parts.push(`prazo ${formatDayKey(item.effectiveDueDate)}`);
  if (item.completedAt) parts.push(`entregue em ${dayOf(item.completedAt)}`);
  if (!item.setor && !item.completedAt) parts.push(STATUS_LABEL[item.status]);
  if (!item.setor && item.prazo) parts.push(PRAZO_LABEL[item.prazo]);
  return {
    key: `${item.projectId}-${item.stageOrder ?? ''}`,
    title: item.name,
    detail: parts.join(' · '),
    badge: item.late ? 'Atrasada' : undefined,
    href: item.href,
  };
}
/**
 * Visão Projetos. Acima da dobra: indicadores e os gráficos de setor (no prazo × atrasadas) e de situação; os prazos
 * e as entregas vêm logo abaixo. A seleção de gráfico vai para a URL (`ver`) e abre a lista do recorte; projetos que a
 * pessoa não pode ver em detalhe entram só como contagem.
 */
export function ProjetosView({ data, query }: { data: ProjetosDTO; query: PanelQuery }) {
  const nav = usePanelQuery('projetos');
  if (query.view !== 'projetos') return null;
  const ver = nav.ver;
  const filters = query.filters;
  const periodLabel = periodText(data.period);
  const setores = data.filterOptions.setores;
  const chips = filterChips(query, { setores });
  const charts = data.charts;
  const edit = (key: FilterKey, value: string | undefined) => nav.navigate(withFilter(query, key, value));
  const open = (next: ProjetosDrill) => {
    const same = ver !== null && serializeDrill(ver) === serializeDrill(next);
    nav.navigate(query, { ver: same ? null : next, mode: 'push' });
  };
  const close = () => nav.navigate(query, { ver: null, mode: 'push' });
  const setorName = (code: string) => setores.find((s) => s.code === code)?.name ?? code;
  const bucketName = (start: string) => {
    const b = charts.deliveriesSeries.buckets.find((x) => x.start === start);
    return b ? `${formatDayKey(b.start)} a ${formatDayKey(b.end)}` : formatDayKey(start);
  };
  let drillUrl = '';
  if (ver) {
    const merged = { ...query, filters: drillFilters(filters, ver) } as PanelQuery;
    const sp = serializePanelQuery(merged);
    sp.set('alvo', ver.alvo);
    if (ver.alvo === 'entregas') sp.set('bucket', ver.bucket);
    drillUrl = `/api/paineis/projetos/lista?${sp.toString()}`;
  }
  const sectors: PairedGroup[] = [...charts.stackedBySector.sectors]
    .sort((a, b) => b.atrasadas - a.atrasadas || a.name.localeCompare(b.name, 'pt-BR'))
    .map((x) => ({ key: x.code, label: x.name, onTime: x.noPrazo, late: x.atrasadas }));
  const sectorTotal = charts.stackedBySector.totals.total;
  const sectorTable: DataTableSpec = {
    headers: ['Setor', 'No prazo', 'Atrasadas'],
    rows: sectors.map((g) => ({ key: g.key, cells: [g.label, g.onTime, g.late] })),
  };
  const sectorSelected = ver?.alvo === 'etapas' ? { key: ver.setor, series: ver.etapas === 'atrasada' ? ('late' as const) : ver.etapas === 'no_prazo' ? ('onTime' as const) : undefined } : null;
  return (
    <div className="space-y-6">
      <section aria-label="Filtros" className="space-y-3 rounded-card border border-border bg-surface-raised p-3 sm:p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-fg-muted">
          <Filter className="h-3.5 w-3.5 text-primary-soft" aria-hidden="true" />
          Filtros
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
          <FilterSelect label="Setor executor" value={filters.setor} options={setores.map((s) => ({ value: s.code, label: s.name }))} onChange={(v) => edit('setor', v)} />
          <FilterSelect
            label="Situação"
            value={filters.situacao}
            options={SITUACAO_VALUES.map((v) => ({ value: v, label: STATUS_LABEL[v] }))}
            onChange={(v) => edit('situacao', v)}
          />
          <FilterSelect label="Prazo" value={filters.prazo} options={PRAZO_VALUES.map((v) => ({ value: v, label: PRAZO_LABEL[v] }))} onChange={(v) => edit('prazo', v)} />
        </div>
        <ActiveFilters chips={chips} onRemove={(key) => edit(key, undefined)} onClear={() => nav.navigate(clearAllFilters(query))} />
      </section>
      <IndicatorGrid indicators={data.indicators} tone={{ projetosAtrasados: 'danger' }} period={data.period} />
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <ChartFrame
            title="Etapas por setor"
            scope="ATUAL"
            total={{ value: sectorTotal, label: sectorTotal === 1 ? 'etapa ativa' : 'etapas ativas' }}
            dataTable={sectorTable}
          >
            {sectors.length === 0 ? (
              <SectionEmpty>Nenhuma etapa ativa.</SectionEmpty>
            ) : (
              <PairedBars
                ariaLabel="Etapas no prazo e atrasadas por setor"
                groups={sectors}
                selected={sectorSelected}
                onSelectGroup={(g) => open({ alvo: 'etapas', setor: g.key })}
                onSelect={(g, series) => open({ alvo: 'etapas', setor: g.key, etapas: series === 'late' ? 'atrasada' : 'no_prazo' })}
              />
            )}
          </ChartFrame>
        </div>
        <div className="min-w-0">
          <StatusChart
            distribution={charts.statusDistribution}
            selectedKey={ver?.alvo === 'status' ? ver.situacao : null}
            onSelect={(key) => open({ alvo: 'status', situacao: key })}
            emptyMessage="Nenhum projeto."
          />
        </div>
      </div>
      {ver ? (
        <DrillDownPanel<ListItem>
          title={drillLabel(ver, { setor: setorName, bucket: bucketName })}
          scope={drillScope(ver)}
          periodLabel={drillScope(ver) === 'PERIODO' ? periodLabel : undefined}
          url={drillUrl}
          noun={ver.alvo === 'etapas' ? ['etapa', 'etapas'] : ['projeto', 'projetos']}
          onClose={close}
          toRow={rowOf}
        />
      ) : null}
      <DeadlineStrip
        groups={charts.deadlineBuckets.groups}
        selectedKey={ver?.alvo === 'prazo' ? ver.prazo : null}
        onSelect={(key) => open({ alvo: 'prazo', prazo: key })}
        emptyMessage="Nenhum projeto ativo com prazo."
      />
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className={`min-w-0 ${data.detail ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
          <DeliveriesChart
            series={charts.deliveriesSeries}
            periodLabel={periodLabel}
            selectedKey={ver?.alvo === 'entregas' ? ver.bucket : null}
            onSelect={(bucket) => open({ alvo: 'entregas', bucket })}
          />
        </div>
        {data.detail ? (
          <DashboardSection title="Detalhe dos seus projetos" icon={ClipboardList} description="Só dos projetos que você pode ver em detalhe" className="min-w-0">
            <ul className="grid grid-cols-1 gap-3">
              <li>
                <StatCard label="Etapas atrasadas" value={formatInt(data.detail.lateStages)} tone="danger" hint={SCOPE_LABEL.ATUAL} className="h-full" />
              </li>
              <li>
                <StatCard label="Pendências do cliente" value={formatInt(data.detail.openClientPendencies)} tone="warning" hint={SCOPE_LABEL.ATUAL} className="h-full" />
              </li>
              <li>
                <StatCard
                  label={data.detail.completedValue.label}
                  value={formatBRL(data.detail.completedValue.total)}
                  hint={`${SCOPE_LABEL.PERIODO} · ${pluralize(data.detail.completedValue.projects, 'projeto', 'projetos')}${
                    data.detail.completedValue.previousTotal === undefined ? '' : ` · período anterior: ${formatBRL(data.detail.completedValue.previousTotal)}`
                  }`}
                  className="h-full"
                />
              </li>
            </ul>
            <p className="mt-3 text-xs text-fg-muted">{data.detail.completedValue.note}</p>
          </DashboardSection>
        ) : null}
      </div>
    </div>
  );
}
