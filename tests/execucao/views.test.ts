import { describe, expect, it } from 'vitest';

import { buildProjectViews, type RawProject, type RawStage } from '@/lib/execucao/views';
import { ACTING_BY_COVERAGE_LABEL, ACTING_BY_DELEGATION_LABEL } from '@/lib/org/labels';
import type { UnitAuthority } from '@/lib/org/types';

const d = new Date('2026-03-10T12:00:00Z');

function stage(authority: UnitAuthority): RawStage {
  return {
    id: 's1',
    unit: { code: 'MIDIAS', name: 'Mídias' },
    order: 1,
    status: 'INICIADA',
    plannedSize: 1,
    actualSize: null,
    dueDateOriginal: d,
    dueDateCurrent: d,
    deliverable: null,
    team: [],
    authority,
  };
}

function raw(authority: UnitAuthority, extra: Partial<RawProject> = {}): RawProject {
  return {
    id: 'p1',
    name: 'P',
    shortDescription: '',
    status: 'EM_ANDAMENTO',
    predictedValue: null,
    proposalPdfHref: null,
    generalDueDateOriginal: d,
    generalDueDateCurrent: d,
    responsibleRole: null,
    stages: [stage(authority)],
    pendencies: [],
    events: [],
    peopleNames: { a: 'Ana', b: 'Bia' },
    now: d,
    ...extra,
  };
}

const authorityOf = (r: RawProject) => buildProjectViews(r, true).detail!.stages[0].authority;

describe('authority DTO: rótulos de exercício (Decisão 5)', () => {
  it('MANAGED: sem rótulo de exercício e com cargo oficial', () => {
    const a = authorityOf(raw({ status: 'MANAGED', managerId: 'a' }, { officialTitles: { a: 'Gerente de Mídias' } }));
    expect(a.status).toBe('MANAGED');
    expect(a.actingLabel).toBeNull();
    expect(a.people).toEqual([
      { id: 'a', name: 'Ana', officialTitle: 'Gerente de Mídias', actingLabel: null },
    ]);
  });

  it('COVERED: rótulo de cobertura hierárquica e cargo oficial visível', () => {
    const a = authorityOf(
      raw(
        { status: 'VACANT', responsibleRole: 'VICE', responsibleIds: ['b'], delegateIds: [] },
        { officialTitles: { b: 'Vice-presidente' } },
      ),
    );
    expect(a.status).toBe('COVERED');
    expect(a.actingLabel).toBe(ACTING_BY_COVERAGE_LABEL);
    expect(a.label).toContain(ACTING_BY_COVERAGE_LABEL);
    expect(a.people[0]).toEqual({
      id: 'b',
      name: 'Bia',
      officialTitle: 'Vice-presidente',
      actingLabel: ACTING_BY_COVERAGE_LABEL,
    });
  });

  it('DELEGATED: rótulo de delegação; sem título conhecido sai null', () => {
    const a = authorityOf(
      raw({ status: 'VACANT', responsibleRole: 'VICE', responsibleIds: ['b'], delegateIds: ['a'] }),
    );
    expect(a.status).toBe('DELEGATED');
    expect(a.actingLabel).toBe(ACTING_BY_DELEGATION_LABEL);
    expect(a.people).toEqual([
      { id: 'a', name: 'Ana', officialTitle: null, actingLabel: ACTING_BY_DELEGATION_LABEL },
    ]);
  });

  it('UNMANAGED: sem pessoas nem rótulo', () => {
    const a = authorityOf(raw({ status: 'VACANT', responsibleRole: 'VICE', responsibleIds: [], delegateIds: [] }));
    expect(a).toEqual({ status: 'UNMANAGED', label: 'Sem gerente', actingLabel: null, people: [] });
  });

  it('não expõe e-mail nem outros dados de terceiros', () => {
    const r = raw(
      { status: 'MANAGED', managerId: 'a' },
      { officialTitles: { a: 'Gerente' } },
    ) as RawProject & { email?: string };
    r.email = 'x@scitecjr.com';
    expect(JSON.stringify(buildProjectViews(r, true))).not.toContain('x@scitecjr.com');
  });
});
