'use client';

import React from 'react';
import { Target, TrendingUp } from 'lucide-react';
import { LEAD_STATUS_LABEL, formatConversion, formatInt } from '@/lib/dashboards/format';
import { LEAD_STATUSES } from '@/lib/dashboards/metrics';
import type { Conversion, LeadStatusCounts, LeadsByAssigneeDTO } from '@/lib/dashboards/types';
import { BarChart } from '@/components/charts/BarChart';
import { DashboardSection, SectionEmpty } from './DashboardSection';

function sumLeads(c: LeadStatusCounts): number {
  return LEAD_STATUSES.reduce((s, st) => s + c[st], 0);
}

/**
 * Leads de triagem por status (com zeros), Taxa_Conversao no período com numerador e
 * denominador e, quando informado, leads por responsável com a linha "Sem responsável"
 * (Req. 6.1–6.3, 8.6, 10.4). Por status é Situação atual, em `BarChart` com status e número em texto (R3.2, R5).
 */
export function LeadsSummary({
  byStatus,
  conversion,
  byAssignee,
  title = 'Leads',
}: {
  byStatus: LeadStatusCounts;
  conversion?: Conversion;
  byAssignee?: LeadsByAssigneeDTO[];
  title?: string;
}) {
  const total = sumLeads(byStatus);

  return (
    <DashboardSection title={title} icon={Target} description="Leads de triagem do minerador">
      {total === 0 && (!conversion || conversion.total === 0) ? (
        <SectionEmpty>Nenhum lead</SectionEmpty>
      ) : (
        <div className="space-y-4">
          {conversion ? (
            <p className="flex items-center gap-2 rounded-control border border-primary/40 bg-primary-subtle px-4 py-3 text-sm text-primary-soft">
              <TrendingUp className="h-4 w-4 shrink-0 text-primary-soft" aria-hidden="true" />
              <span>
                Taxa de conversão no período:{' '}
                <strong className="font-semibold text-fg">{formatConversion(conversion)}</strong>
              </span>
            </p>
          ) : null}

          <div className="min-w-0 rounded-control border border-border bg-surface-sunken/40 p-4">
            <BarChart
              title="Por status"
              scope="ATUAL"
              itemHeader="Status"
              valueHeader="Leads"
              items={LEAD_STATUSES.map((status) => ({ key: status, label: LEAD_STATUS_LABEL[status], value: byStatus[status] }))}
            />
          </div>

          {byAssignee ? <LeadsByAssigneeTable rows={byAssignee} /> : null}
        </div>
      )}
    </DashboardSection>
  );
}

function LeadsByAssigneeTable({ rows }: { rows: LeadsByAssigneeDTO[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="overflow-x-auto rounded-control border border-border bg-surface-sunken/40">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="px-4 pt-4 text-left text-sm font-semibold text-fg">Por responsável</caption>
        <thead>
          <tr className="border-b border-border text-xs text-fg-muted">
            <th scope="col" className="px-4 py-2 text-left font-medium">
              Responsável
            </th>
            {LEAD_STATUSES.map((status) => (
              <th key={status} scope="col" className="px-3 py-2 text-right font-medium">
                {LEAD_STATUS_LABEL[status]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => (
            <tr key={row.assignee?.id ?? 'sem-responsavel'}>
              <th scope="row" className="px-4 py-2 text-left font-medium text-fg">
                {row.assignee ? row.assignee.name : 'Sem responsável'}
              </th>
              {LEAD_STATUSES.map((status) => (
                <td key={status} className="px-3 py-2 text-right text-fg">
                  {formatInt(row.counts[status])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
