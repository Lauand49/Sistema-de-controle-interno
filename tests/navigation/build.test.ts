import { describe, expect, it } from 'vitest';
import { accessibleUnits, buildNavigation, containsActive, resolveActiveId } from '@/lib/navigation/build';
import { DEFAULT_NAV_CONFIG, type NavConfig, type NavUnit } from '@/lib/navigation/config';
import type { Person } from '@/lib/permissions';

const UNITS: NavUnit[] = [
  { code: 'ADMJURFIN', name: 'AdmJurFin', type: 'DEPARTAMENTO' },
  { code: 'GENTE', name: 'Gente', type: 'DEPARTAMENTO' },
  { code: 'MIDIAS', name: 'Mídias', type: 'DEPARTAMENTO' },
  { code: 'NEGOCIOS', name: 'Negócios', type: 'DEPARTAMENTO' },
  { code: 'DADOS_INTELIGENCIA', name: 'Dados e Inteligência', type: 'SETOR' },
  { code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', type: 'SETOR' },
];

const person = (over: Partial<Person> = {}): Person => ({
  id: 'u1',
  status: 'ATIVO',
  globalRole: null,
  departmentCode: 'MIDIAS',
  departmentRole: 'ASSESSOR',
  sectors: [],
  ...over,
});

const ids = (nodes: { id: string }[]) => nodes.map((n) => n.id);
const unitsOf = (nodes: ReturnType<typeof buildNavigation>) => nodes.flatMap((n) => ['departments', 'sectors'].includes(n.id) ? n.children ?? [] : []);

describe('navegação: unidades', () => {
  it('assessor vê só o seu departamento e os setores de que participa, a unidade principal primeiro', () => {
    const p = person({ sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }] });
    const units = accessibleUnits(p, UNITS);
    expect(units.map((u) => u.code)).toEqual(['MIDIAS', 'TEC_SOFTWARE']);
  });

  it('não expõe unidades de outros departamentos nem setores sem vínculo', () => {
    const nodes = buildNavigation({ profile: person(), units: UNITS });
    expect(ids(unitsOf(nodes))).toEqual(['unit:MIDIAS']);
    expect(JSON.stringify(nodes)).not.toContain('/setores/negocios');
  });

  it('separa Departamentos e Setores; a unidade principal é marcada e o setor aponta para o painel', () => {
    const p = person({ sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'GERENTE' }] });
    const nodes = buildNavigation({ profile: p, units: UNITS });
    const departments = nodes.find((n) => n.id === 'departments')!;
    const sectors = nodes.find((n) => n.id === 'sectors')!;
    expect(departments.href).toBeUndefined();
    expect(departments.children![0].href).toBe('/setores/midias');
    expect(sectors.children!.find((c) => c.id === 'unit:TEC_SOFTWARE')!.href).toBe('/paineis/unidades/TEC_SOFTWARE');
    expect(departments.children![0].primary).toBe(true);
  });

  it('presidência vê todas as unidades vindas de /api/units; sem departamento próprio, o grupo só expande (sem href)', () => {
    const nodes = buildNavigation({ profile: person({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null }), units: UNITS });
    expect(unitsOf(nodes)).toHaveLength(UNITS.length);
    expect(unitsOf(nodes).some((c) => c.primary)).toBe(false);
  });
  it('não cria unidades a partir do perfil: sem /api/units, a lista fica vazia', () => {
    const p = person({ sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }] });
    expect(unitsOf(buildNavigation({ profile: p, units: [] }))).toEqual([]);
  });
  it('funciona com unidades de outra EJ (nomes e códigos vindos dos dados), só elas, inclusive para a presidência', () => {
    const other: NavUnit[] = [
      { code: 'OPERACOES', name: 'Operações', type: 'DEPARTAMENTO' },
      { code: 'LAB', name: 'Laboratório', type: 'SETOR' },
    ];
    const nodes = buildNavigation({ profile: person({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null }), units: other });
    const children = unitsOf(nodes);
    expect(children.map((c) => c.label)).toEqual(['Operações', 'Laboratório']);
    expect(children[0].icon).toBe(DEFAULT_NAV_CONFIG.unitIconsByType.DEPARTAMENTO);
    expect(children[1].icon).toBe(DEFAULT_NAV_CONFIG.unitIconsByType.SETOR);
    expect(JSON.stringify(nodes)).not.toMatch(/NEGOCIOS|MIDIAS|TEC_SOFTWARE/);
  });
  it('rótulos e ícones vêm da configuração', () => {
    const cfg: NavConfig = {
      ...DEFAULT_NAV_CONFIG,
      labels: { ...DEFAULT_NAV_CONFIG.labels, departments: 'Áreas' },
      unitHref: (u) => `/areas/${u.code}`,
    };
    const group = buildNavigation({ profile: person(), units: UNITS, config: cfg }).find((n) => n.id === 'departments')!;
    expect(group.label).toBe('Áreas');
    expect(group.children![0].href).toBe('/areas/MIDIAS');
  });

  it('pessoa pendente não recebe navegação', () => {
    expect(buildNavigation({ profile: person({ status: 'PENDENTE' }), units: UNITS })).toEqual([]);
    expect(buildNavigation({ profile: null, units: UNITS })).toEqual([]);
  });
});

describe('navegação: destinos e permissões', () => {
  it('ordem dos destinos principais', () => {
    const nodes = buildNavigation({ profile: person({ sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }] }), units: UNITS });
    expect(ids(nodes)).toEqual(['home', 'panels', 'projects', 'departments', 'sectors', 'tasks', 'requests', 'tools', 'team']);
  });

  it('ferramentas de Negócios só aparecem para Negócios e Presidência', () => {
    const tools = (p: Person) => buildNavigation({ profile: p, units: UNITS }).find((n) => n.id === 'tools')!;
    // Sem ferramentas liberadas: link simples para o hub.
    expect(tools(person()).children).toBeUndefined();
    expect(tools(person()).href).toBe('/tools');
    // Com ferramentas: grupo sem rota própria; o hub é o 1º filho.
    const neg = tools(person({ departmentCode: 'NEGOCIOS' }));
    expect(neg.href).toBeUndefined();
    expect(neg.children![0].href).toBe('/tools');
    expect(neg.children!.map((c) => c.href)).toContain('/tools/lead-miner');
    expect(tools(person({ globalRole: 'VICE_PRESIDENTE', departmentCode: null })).children).toBeDefined();
  });

  it('Projetos aparece para todo membro ativo, inclusive sem departamento, com ícone e rótulo da configuração', () => {
    for (const p of [person(), person({ departmentCode: null, departmentRole: null }), person({ globalRole: 'PRESIDENTE', departmentCode: null })]) {
      const node = buildNavigation({ profile: p, units: UNITS }).find((n) => n.id === 'projects')!;
      expect(node.href).toBe('/projetos');
      expect(node.label).toBe(DEFAULT_NAV_CONFIG.labels.projects);
      expect(node.icon).toBeDefined();
    }
  });

  it('selo de solicitações pendentes', () => {
    const req = (n: number) => buildNavigation({ profile: person(), units: UNITS, pendingRequests: n }).find((x) => x.id === 'requests')!;
    expect(req(3).badge).toBe(3);
    expect(req(0).badge).toBeUndefined();
  });
});

describe('navegação: item ativo', () => {
  const nodes = buildNavigation({
    profile: person({ departmentCode: 'NEGOCIOS', sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }] }),
    units: UNITS,
  });
  it.each([
    ['/', 'home'],
    ['/paineis', 'panels'],
    ['/paineis/membros/abc', 'panels'],
    ['/paineis/unidades/TEC_SOFTWARE', 'unit:TEC_SOFTWARE'],
    ['/setores/negocios', 'unit:NEGOCIOS'],
    ['/pipe', 'unit:NEGOCIOS'],
    ['/projetos', 'projects'],
    ['/projetos/abc', 'projects'],
    ['/tasks', 'tasks'],
    ['/requests', 'requests'],
    ['/tools', 'tools:hub'],
    ['/tools/lead-miner/leads/123', 'tool:lead-miner'],
    ['/team', 'team'],
  ])('%s → %s', (path, id) => {
    expect(resolveActiveId(nodes, path)).toBe(id);
  });

  it('rota desconhecida não marca nada; o grupo contém o filho ativo', () => {
    expect(resolveActiveId(nodes, '/nada')).toBeNull();
    const departments = nodes.find((n) => n.id === 'departments')!;
    expect(containsActive(departments, 'unit:NEGOCIOS')).toBe(true);
    expect(containsActive(departments, 'tasks')).toBe(false);
  });
});

describe('navegação: /api/units é a única fonte das unidades', () => {
  const presidente = person({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null });
  const vice = person({ globalRole: 'VICE_PRESIDENTE', departmentCode: null, departmentRole: null });
  const sciTecMember = person({ departmentCode: 'NEGOCIOS', sectors: [{ code: 'TEC_SOFTWARE', name: 'Tecnologia e Software', role: 'MEMBRO' }] });
  const OTHER: NavUnit[] = [
    { code: 'OPERACOES', name: 'Operações', type: 'DEPARTAMENTO' },
    { code: 'LAB', name: 'Laboratório', type: 'SETOR' },
  ];
  const SCITEC = /NEGOCIOS|MIDIAS|GENTE|ADMJURFIN|TEC_SOFTWARE|DADOS_INTELIGENCIA|ENGENHARIA|DESIGN|CIENCIA/;
  it('outra EJ: aparecem só as unidades devolvidas, inclusive para Presidência e Vice', () => {
    for (const p of [presidente, vice]) {
      const nodes = buildNavigation({ profile: p, units: OTHER });
      expect(ids(unitsOf(nodes))).toEqual(['unit:OPERACOES', 'unit:LAB']);
      expect(JSON.stringify(nodes)).not.toMatch(SCITEC);
    }
  });
  it('lista vazia válida: ninguém ganha unidades, nem quem tem departamento e setores da SciTec', () => {
    for (const p of [presidente, vice, sciTecMember]) {
      expect(unitsOf(buildNavigation({ profile: p, units: [] }))).toEqual([]);
      expect(JSON.stringify(buildNavigation({ profile: p, units: [] }))).not.toMatch(SCITEC);
    }
  });
  it('pessoa com departamento da SciTec e API de outra EJ: nenhuma unidade da SciTec é inventada', () => {
    const nodes = buildNavigation({ profile: sciTecMember, units: OTHER });
    expect(unitsOf(nodes)).toEqual([]);
    expect(JSON.stringify(nodes)).not.toMatch(SCITEC);
  });
  it('acesso preservado: membro vê só o que canViewUnit permite', () => {
    expect(accessibleUnits(sciTecMember, UNITS).map((u) => u.code)).toEqual(['NEGOCIOS', 'TEC_SOFTWARE']);
    expect(accessibleUnits(person(), UNITS).map((u) => u.code)).toEqual(['MIDIAS']);
    expect(accessibleUnits(person({ departmentCode: 'OPERACOES' }), OTHER)).toEqual([]);
  });
  it('unidade desconhecida usa o ícone genérico do tipo', () => {
    const children = unitsOf(buildNavigation({ profile: presidente, units: OTHER }));
    expect(children[0].icon).toBe(DEFAULT_NAV_CONFIG.unitIconsByType.DEPARTAMENTO);
    expect(children[1].icon).toBe(DEFAULT_NAV_CONFIG.unitIconsByType.SETOR);
  });
});
