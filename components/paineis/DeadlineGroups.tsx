import React from 'react';
import { CalendarClock } from 'lucide-react';
import { StatCard } from '@/components/ui/Display';
import { DashboardSection } from '@/components/dashboards/DashboardSection';
import { formatInt } from '@/lib/dashboards/format';
import type { Prazo } from '@/lib/paineis/params';
import { SCOPE_LABEL, type DeadlineGroupDTO } from '@/lib/paineis/types';

const TONE: Partial<Record<Prazo, 'danger' | 'warning'>> = { atrasado: 'danger', hoje: 'warning' };

/** Projetos ativos por grupo de prazo (situação atual). O gráfico de linha do tempo vem no Lote 2. */
export function DeadlineGroups({ groups }: { groups: DeadlineGroupDTO[] }) {
  return (
    <DashboardSection title="Próximos vencimentos" icon={CalendarClock} description={`${SCOPE_LABEL.ATUAL}: projetos ativos por prazo mais próximo`}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {groups.map((g) => (
          <li key={g.key}>
            <StatCard label={g.label} value={formatInt(g.count)} tone={TONE[g.key] ?? 'default'} className="h-full" />
          </li>
        ))}
      </ul>
    </DashboardSection>
  );
}
