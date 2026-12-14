'use client';
import React from 'react';
import { CalendarClock, ClipboardList, Filter, Layers, PackageCheck, PieChart } from 'lucide-react';
import { DeadlineTimeline } from '@/components/charts/DeadlineTimeline';
import { DonutChart, type DonutItem } from '@/components/charts/DonutChart';
import { LineSeries } from '@/components/charts/LineSeries';
import { StackedBars, type StackedSelection } from '@/components/charts/StackedBars';
import { DashboardSection } from '@/components/dashboards/DashboardSection';
import { StatCard } from '@/components/ui/Display';
import { formatDayKey, formatInt } from '@/lib/dashboards/format';
import { saoPauloDayKey } from '@/lib/dashboards/period';
import { drillFilters, drillLabel, drillScope, serializeDrill, type ProjetosDrill } from '@/lib/paineis/drill';
import { filterChips } from '@/lib/paineis/filter-chips';
import { PRAZO_VALUES, SITUACAO_VALUES, serializePanelQuery, type EtapasSituacao, type PanelQuery } from '@/lib/paineis/params';
import { STATUS_LABEL, type ProjetoListItem } from '@/lib/paineis/projetos-aggregate';
import { clearAllFilters, withFilter, type FilterKey } from '@/lib/paineis/query-edit';
import { PRAZO_LABEL, SCOPE_LABEL, type ProjetosDTO } from '@/lib/paineis/types';
import { formatBRL, pluralize } from '@/lib/ui/format';
import { ActiveFilters } from './ActiveFilters';
import { DrillDownPanel } from './DrillDownPanel';
import { FilterSelect } from './FilterSelect';
import { IndicatorGrid } from './IndicatorGrid';
import { periodText } from './shared';
import { usePanelQuery } from './usePanelQuery';
type ListItem = ProjetoListItem & { href: string };
const STATUS_TONE: Record<string, DonutItem['tone']> = {
  aguardando_alocacao: 6,
  em_andamento: 5,
  atrasado: 'danger',
  concluido: 'success',
  cancelado: 4,
};
const SEGMENTS = [
  { key: 'no_prazo', label: 'No prazo', tone: 'success' },
  { key: 'atrasada', label: 'Atrasadas', tone: 'danger' },
] as const;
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
  const nonZero = (n: number, drill: ProjetosDrill) => {
    if (n > 0) open(drill);
  };
  const stackedSelected: StackedSelection | null = ver?.alvo === 'etapas' ? { setor: ver.setor, situacao: ver.etapas } : null;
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
      <IndicatorGrid indicators={data.indicators} tone={{ projetosAtrasados: 'danger' }} />
      <div className="grid gap-6 lg:grid-cols-3">
        <DashboardSection
          title="Etapas por setor"
          icon={Layers}
          description={`${SCOPE_LABEL.ATUAL}: etapas ativas no prazo e atrasadas (${charts.stackedBySector.totals.total})`}
          className="min-w-0 lg:col-span-2"
        >
          <StackedBars
            title="Etapas no prazo e atrasadas por setor"
            hideTitle
            scope="ATUAL"
            rows={charts.stackedBySector.sectors.map((s) => ({ key: s.code, label: s.name, values: { no_prazo: s.noPrazo, atrasada: s.atrasadas } }))}
            segments={SEGMENTS}
            selected={stackedSelected}
            onSelect={(s) => open({ alvo: 'etapas', setor: s.setor, ...(s.situacao ? { etapas: s.situacao as EtapasSituacao } : {}) })}
            emptyMessage="Nenhuma etapa ativa."
          />
        </DashboardSection>
        <DashboardSection
          title="Projetos por situação"
          icon={PieChart}
          description={`${SCOPE_LABEL.ATUAL}: ${pluralize(charts.statusDistribution.total, 'projeto', 'projetos')}`}
          className="min-w-0"
        >
          <DonutChart
            title="Projetos por situação"
            hideTitle
            scope="ATUAL"
            totalLabel="Projetos"
            items={charts.statusDistribution.items.map((i) => ({ key: i.key, label: STATUS_LABEL[i.key], value: i.count, tone: STATUS_TONE[i.key] ?? 6 }))}
            itemHeader="Situação"
            selectedKey={ver?.alvo === 'status' ? ver.situacao : null}
            onSelect={(key) => {
              const item = charts.statusDistribution.items.find((i) => i.key === key);
              if (item) nonZero(item.count, { alvo: 'status', situacao: item.key });
            }}
            emptyMessage="Nenhum projeto."
          />
        </DashboardSection>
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
      <DashboardSection
        title="Próximos vencimentos"
        icon={CalendarClock}
        description={`${SCOPE_LABEL.ATUAL}: projetos ativos pelo prazo mais próximo (${charts.deadlineBuckets.total})`}
      >
        <DeadlineTimeline
          title="Próximos vencimentos"
          hideTitle
          scope="ATUAL"
          groups={charts.deadlineBuckets.groups.map((g) => ({ key: g.key, label: g.label, count: g.count, tone: g.key === 'atrasado' ? 'danger' : 'default' }))}
          selectedKey={ver?.alvo === 'prazo' ? ver.prazo : null}
          onSelect={(key) => {
            const g = charts.deadlineBuckets.groups.find((x) => x.key === key);
            if (g) nonZero(g.count, { alvo: 'prazo', prazo: g.key });
          }}
          emptyMessage="Nenhum projeto ativo com prazo."
        />
      </DashboardSection>
      <div className="grid gap-6 lg:grid-cols-3">
        <DashboardSection
          title="Entregas por período"
          icon={PackageCheck}
          description={`${SCOPE_LABEL.PERIODO}: ${pluralize(charts.deliveriesSeries.total, 'projeto concluído', 'projetos concluídos')} em ${periodLabel}`}
          className={`min-w-0 ${data.detail ? 'lg:col-span-2' : 'lg:col-span-3'}`}
        >
          <LineSeries
            title="Entregas por período"
            hideTitle
            scope="PERIODO"
            periodLabel={periodLabel}
            points={charts.deliveriesSeries.buckets.map((b) => ({ key: b.start, label: b.label, value: b.count }))}
            pointHeader={charts.deliveriesSeries.agrupar === 'mes' ? 'Mês' : 'Semana'}
            valueHeader="Projetos entregues"
            selectedKey={ver?.alvo === 'entregas' ? ver.bucket : null}
            onSelect={(key) => {
              const b = charts.deliveriesSeries.buckets.find((x) => x.start === key);
              if (b) nonZero(b.count, { alvo: 'entregas', bucket: b.start });
            }}
            emptyMessage="Nenhuma entrega no período."
          />
        </DashboardSection>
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
