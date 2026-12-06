/**
 * Cargo oficial de quem aparece na autoridade das etapas (`officialTitles`), com db duplo (sem banco).
 * O cargo nunca leva o rótulo de exercício (cobertura/delegação); esse rótulo vem de `actingLabel`.
 */
import { describe, it, expect, vi } from 'vitest';
import type { UnitAuthority } from '@/lib/org/types';

const authorities: Record<string, UnitAuthority> = {};
vi.mock('@/lib/org/load', () => ({
  loadUnitAuthorities: async (codes: string[]) => Object.fromEntries(codes.map((c) => [c, authorities[c]])),
}));

import { getProjectDetail } from '@/lib/execucao/repository';
import type { Person } from '@/lib/permissions';
import { NOW } from './support/arb-project';

const D = new Date('2026-04-01T12:00:00Z');
const stage = (id: string, order: number, code: string, name: string) => ({
  id,
  order,
  status: 'LIBERADA',
  plannedSize: 1,
  actualSize: null,
  dueDateOriginal: D,
  dueDateCurrent: D,
  deliverable: null,
  unit: { code, name },
  team: [],
});

const row = {
  id: 'p1',
  cardId: 'c1',
  status: 'EM_ANDAMENTO',
  completedValue: null,
  generalDueDateOriginal: D,
  generalDueDateCurrent: D,
  card: { title: 'Projeto', description: null },
  stages: [stage('s1', 1, 'MIDIAS', 'Mídias'), stage('s2', 2, 'NEGOCIOS', 'Negócios')],
  pendencies: [],
};

const users = [
  { id: 'vice', status: 'ATIVO', cargo: null, globalRole: 'VICE_PRESIDENTE', departmentRole: null, department: null, sectorMemberships: [] },
  { id: 'assessor', status: 'ATIVO', cargo: null, globalRole: null, departmentRole: 'ASSESSOR', department: { code: 'MIDIAS' }, sectorMemberships: [] },
  { id: 'gerente', status: 'ATIVO', cargo: null, globalRole: null, departmentRole: 'GERENTE', department: { code: 'NEGOCIOS' }, sectorMemberships: [] },
  { id: 'cargo', status: 'ATIVO', cargo: ' Diretora Criativa ', globalRole: null, departmentRole: 'ASSESSOR', department: { code: 'MIDIAS' }, sectorMemberships: [] },
];

function makeDb() {
  const calls = { user: 0, assignment: 0 };
  const db = {
    project: { findUnique: async () => row },
    orgRole: { findFirst: async () => ({ code: 'DIR', name: 'Diretoria de Projetos' }) },
    projectEvent: { findMany: async () => [] },
    user: {
      findMany: async (args: { where: { id: { in: string[] } }; select: Record<string, unknown> }) => {
        calls.user += 1;
        const rows = users.filter((u) => args.where.id.in.includes(u.id));
        return rows.map((u) => ({ ...u, name: `Nome ${u.id}` }));
      },
    },
    unitManagerAssignment: {
      findMany: async () => {
        calls.assignment += 1;
        return [{ userId: 'gerente', unit: { code: 'NEGOCIOS' } }];
      },
    },
  };
  return { db: db as never, calls };
}

const viewer: Person = {
  id: 'pres',
  status: 'ATIVO',
  globalRole: 'PRESIDENTE',
  departmentCode: null,
  departmentRole: null,
  sectors: [],
};
const ports = {
  values: { readFinalNegotiatedValue: async () => null },
  proposalPdfs: { readCurrentProposalPdf: async () => null },
} as never;

describe('officialTitles em buildRaws', () => {
  it('preenche o cargo oficial de gerente, coberturas e delegados, sem rótulo de exercício, em poucas consultas', async () => {
    authorities.MIDIAS = {
      status: 'VACANT',
      responsibleRole: 'VP',
      responsibleIds: ['vice'],
      delegateIds: ['assessor', 'cargo'],
    };
    authorities.NEGOCIOS = { status: 'MANAGED', managerId: 'gerente' };
    const { db, calls } = makeDb();

    const views = await getProjectDetail('p1', viewer, ports, NOW, db);
    const [s1, s2] = views!.detail!.stages;

    // delegação tem prioridade sobre cobertura na exibição; o cargo continua sendo o oficial
    expect(s1.authority.people.map((p) => [p.id, p.officialTitle])).toEqual([
      ['assessor', 'Assessor(a) de Mídias'],
      ['cargo', 'Diretora Criativa'],
    ]);
    expect(s1.authority.people.every((p) => p.actingLabel !== null)).toBe(true);
    expect(s2.authority.people).toEqual([
      expect.objectContaining({ id: 'gerente', officialTitle: 'Gerente de Negócios', actingLabel: null }),
    ]);
    // 1 consulta de nomes + 1 de cargos (lote) e 1 de gerências
    expect(calls.user).toBe(2);
    expect(calls.assignment).toBe(1);
  });

  it('cobertura pelo Vice mostra "Vice-presidente" como cargo e o rótulo à parte', async () => {
    authorities.MIDIAS = { status: 'VACANT', responsibleRole: 'VP', responsibleIds: ['vice'], delegateIds: [] };
    authorities.NEGOCIOS = { status: 'UNMANAGED' };
    const { db } = makeDb();
    const views = await getProjectDetail('p1', viewer, ports, NOW, db);
    const [person] = views!.detail!.stages[0].authority.people;
    expect(person.officialTitle).toBe('Vice-presidente');
    expect(person.actingLabel).not.toBeNull();
  });
});
