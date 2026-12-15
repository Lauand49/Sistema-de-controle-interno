/**
 * Matriz de permissões da SciTec jr. — FONTE ÚNICA.
 *
 * Este arquivo é isomórfico (sem Prisma, sem APIs do Node): é usado pelas rotas de API
 * no servidor (decisão real) e pela interface (apenas para esconder/mostrar ações).
 * Qualquer mudança de regra deve acontecer aqui.
 *
 * Referência: docs/PLANO-INTEGRACAO.md, seção 4.
 */

import { actingLabel } from './org/labels';
import type { PersonOrg } from './org/types';
import { COMMERCIAL_CONFIG } from './commercial/config';

// ─────────────────────────────── Unidades ───────────────────────────────

export const DEPARTMENTS = [
  { code: 'NEGOCIOS', name: 'Negócios' },
  { code: 'ADMJURFIN', name: 'AdmJurFin' },
  { code: 'GENTE', name: 'Gente' },
  { code: 'MIDIAS', name: 'Mídias' },
] as const;

export const SECTORS = [
  { code: 'TEC_SOFTWARE', name: 'Tecnologia e Software' },
  { code: 'ENG_INOVACAO', name: 'Engenharia e Inovação' },
  { code: 'DESIGN_CONCEPCAO', name: 'Design e Concepção' },
  { code: 'CIENCIA_CONSULTORIA', name: 'Ciência e Consultoria' },
  { code: 'DADOS_INTELIGENCIA', name: 'Dados e Inteligência' },
] as const;

export type DepartmentCode = (typeof DEPARTMENTS)[number]['code'];
export type SectorCode = (typeof SECTORS)[number]['code'];
export type UnitCode = DepartmentCode | SectorCode;

export const DEPARTMENT_CODES = DEPARTMENTS.map((d) => d.code) as DepartmentCode[];
export const SECTOR_CODES = SECTORS.map((s) => s.code) as SectorCode[];

export function isDepartmentCode(code: string | null | undefined): code is DepartmentCode {
  return !!code && (DEPARTMENT_CODES as string[]).includes(code);
}

export function isSectorCode(code: string | null | undefined): code is SectorCode {
  return !!code && (SECTOR_CODES as string[]).includes(code);
}

export function isUnitCode(code: string | null | undefined): code is UnitCode {
  return isDepartmentCode(code) || isSectorCode(code);
}

export function unitName(code: string | null | undefined): string {
  if (!code) return 'Geral';
  const found = [...DEPARTMENTS, ...SECTORS].find((u) => u.code === code);
  return found ? found.name : code === 'GLOBAL' ? 'Presidência' : code;
}

// ─────────────────────────────── Pessoas ───────────────────────────────

export type GlobalRole = 'PRESIDENTE' | 'VICE_PRESIDENTE';
export type UserStatus = 'PENDENTE' | 'ATIVO' | 'INATIVO';
export type DepartmentRole = 'GERENTE' | 'ASSESSOR';
export type SectorRole = 'GERENTE' | 'MEMBRO';

export interface SectorLink {
  code: SectorCode;
  name: string;
  role: SectorRole;
}

/** Forma mínima de uma pessoa usada pelas regras (servidor e interface). */
export interface Person {
  id: string;
  status: UserStatus;
  globalRole: GlobalRole | null;
  departmentCode: DepartmentCode | null;
  departmentRole: DepartmentRole | null;
  sectors: SectorLink[];
  /** Dados organizacionais resolvidos no servidor. Ausente = derivação legada. */
  org?: PersonOrg;
  /**
   * O servidor marca `true` quando o carregamento da hierarquia falhou (preenchimento em outra tarefa).
   *
   * Interpretação (decisão do dono): `org` deve ser tratado como ausente, e
   *  - as funções de PROJETO e ORGANIZAÇÃO que dependem do grafo retornam `false`, SEM recorrer à
   *    derivação legada e sem exceção para Presidência/Vice: canManageManagers, canDelegateManager,
   *    canRevokeDelegation, canManageOrgRoles, isProjectDirector, canActOnStage, canHandleClientPendency;
   *  - canViewProjectSummary e canViewProjectDetail continuam `true` para Presidência/Vice (não dependem
   *    do grafo), e `false` para os demais enquanto a hierarquia estiver indisponível;
   *  - as demais funções (canViewUnit, canEditUnit, progressScope, leads...) seguem a derivação legada,
   *    como se `org` não existisse: outras áreas continuam funcionando.
   */
  orgUnavailable?: boolean;
}

/** `org` efetivo: ignorado quando a hierarquia está indisponível (derivação legada). */
function effectiveOrg(p: Person): PersonOrg | undefined {
  return p.orgUnavailable === true ? undefined : p.org;
}

/** Hierarquia indisponível: funções de projeto/organização que dependem do grafo negam. */
function orgDown(p: Person | null | undefined): boolean {
  return !!p && p.orgUnavailable === true;
}

export type PersonType =
  | 'PRESIDENTE'
  | 'VICE_PRESIDENTE'
  | 'GERENTE_DEPARTAMENTO'
  | 'GERENTE_SETOR'
  | 'ASSESSOR';

export const PERSON_TYPE_LABEL: Record<PersonType, string> = {
  PRESIDENTE: 'Presidente',
  VICE_PRESIDENTE: 'Vice-presidente',
  GERENTE_DEPARTAMENTO: 'Gerente de Departamento',
  GERENTE_SETOR: 'Gerente de Setor',
  ASSESSOR: 'Assessor',
};

export function isGlobal(p: Person | null | undefined): boolean {
  return !!p && p.status === 'ATIVO' && p.globalRole !== null;
}

export function isPresident(p: Person | null | undefined): boolean {
  return !!p && p.status === 'ATIVO' && p.globalRole === 'PRESIDENTE';
}

export function isActive(p: Person | null | undefined): boolean {
  return !!p && p.status === 'ATIVO';
}

/**
 * Unidades em que a pessoa exerce hoje as ações de gerente.
 * Com `org`: gerência oficial, cobertura e delegação. Sem `org`: derivação legada a partir de
 * `departmentRole` e dos vínculos de setor.
 */
export function managerUnitCodes(p: Person | null | undefined): Set<string> {
  const codes = new Set<string>();
  if (!isActive(p)) return codes;
  const org = effectiveOrg(p!);
  if (org) {
    for (const c of org.managedUnits) codes.add(c);
    for (const c of org.coveredUnits) codes.add(c);
    for (const c of org.delegatedUnits) codes.add(c);
    return codes;
  }
  if (p!.departmentCode && p!.departmentRole === 'GERENTE') codes.add(p!.departmentCode);
  for (const s of p!.sectors) if (s.role === 'GERENTE') codes.add(s.code);
  return codes;
}

/** Como a pessoa atua numa unidade (precedência: oficial > cobertura > delegação). */
export function actingCapacity(
  p: Person | null | undefined,
  unitCode: string
): 'OFFICIAL' | 'COVERAGE' | 'DELEGATION' | null {
  if (!isActive(p) || !managerUnitCodes(p).has(unitCode)) return null;
  const org = effectiveOrg(p!);
  if (!org || org.managedUnits.includes(unitCode)) return 'OFFICIAL';
  if (org.coveredUnits.includes(unitCode)) return 'COVERAGE';
  if (org.delegatedUnits.includes(unitCode)) return 'DELEGATION';
  return null;
}

/** Gerencia (ou cobre) o PRÓPRIO departamento. */
export function isDepartmentManager(p: Person | null | undefined): boolean {
  return isActive(p) && !!p!.departmentCode && managerUnitCodes(p).has(p!.departmentCode);
}

/** Gerencia (ou cobre) algum departamento, mesmo que não seja o seu. */
export function managesAnyDepartment(p: Person | null | undefined): boolean {
  for (const c of managerUnitCodes(p)) if (isDepartmentCode(c)) return true;
  return false;
}

export function managedSectors(p: Person | null | undefined): SectorCode[] {
  return [...managerUnitCodes(p)].filter(isSectorCode);
}

export function isSectorManager(p: Person | null | undefined): boolean {
  return managedSectors(p).length > 0;
}

/** O "tipo" exibido é o mais alto que a pessoa tem. */
export function personType(p: Person): PersonType {
  if (p.globalRole === 'PRESIDENTE') return 'PRESIDENTE';
  if (p.globalRole === 'VICE_PRESIDENTE') return 'VICE_PRESIDENTE';
  const org = effectiveOrg(p);
  if (org) {
    const managed = org.managedUnits;
    if (managed.some(isDepartmentCode)) return 'GERENTE_DEPARTAMENTO';
    if (managed.some(isSectorCode)) return 'GERENTE_SETOR';
    return 'ASSESSOR';
  }
  if (p.departmentCode && p.departmentRole === 'GERENTE') return 'GERENTE_DEPARTAMENTO';
  if (p.sectors.some((s) => s.role === 'GERENTE')) return 'GERENTE_SETOR';
  return 'ASSESSOR';
}

/** Título legível: "Gerente de Negócios", "Assessor(a) de Mídias", "Presidente"... */
export function personTitle(p: Person & { cargo?: string | null }): string {
  if (p.cargo && p.cargo.trim()) return p.cargo.trim();
  const type = personType(p);
  const org = effectiveOrg(p);
  const dept = p.departmentCode ? unitName(p.departmentCode) : null;
  switch (type) {
    case 'PRESIDENTE':
    case 'VICE_PRESIDENTE':
      return PERSON_TYPE_LABEL[type];
    case 'GERENTE_DEPARTAMENTO': {
      if (org) {
        const depts = org.managedUnits.filter(isDepartmentCode).map((c) => unitName(c));
        return `Gerente de ${depts.join(', ')}`;
      }
      return `Gerente de ${dept}`;
    }
    case 'GERENTE_SETOR': {
      if (org) {
        const sectors = org.managedUnits.filter(isSectorCode).map((c) => unitName(c));
        return `Gerente de ${sectors.join(', ')}`;
      }
      const sectors = p.sectors.filter((s) => s.role === 'GERENTE').map((s) => s.name);
      return `Gerente de ${sectors.join(', ')}`;
    }
    default: {
      // Só o cargo oficial; rótulos de exercício vêm de `personActingLabels`.
      return dept ? `Assessor(a) de ${dept}` : 'Assessor(a)';
    }
  }
}

/**
 * Rótulos de exercício (cobertura e/ou delegação), separados do cargo oficial.
 * Vazio para Presidência/Vice, gerente oficial, quem não exerce nada ou sem hierarquia carregada.
 */
export function personActingLabels(p: Person | null | undefined): string[] {
  if (!p || personType(p) !== 'ASSESSOR') return [];
  const org = effectiveOrg(p);
  if (!org) return [];
  return [
    org.coveredUnits.length > 0 ? actingLabel('COVERAGE') : null,
    org.delegatedUnits.length > 0 ? actingLabel('DELEGATION') : null,
  ].filter((l): l is string => !!l);
}

// ─────────────────────────────── Unidades: acesso ───────────────────────────────

export function isUnitManager(p: Person | null | undefined, unitCode: string): boolean {
  if (!isActive(p)) return false;
  return managerUnitCodes(p).has(unitCode);
}

export function isUnitMember(p: Person | null | undefined, unitCode: string): boolean {
  if (!isActive(p)) return false;
  if (isDepartmentCode(unitCode)) return p!.departmentCode === unitCode;
  if (isSectorCode(unitCode)) return p!.sectors.some((s) => s.code === unitCode);
  return false;
}

/**
 * Ver painel/funis/tarefas de uma unidade.
 * Presidência: tudo. Demais: o próprio departamento e os setores dos quais participa.
 */
export function canViewUnit(p: Person | null | undefined, unitCode: string): boolean {
  if (isGlobal(p)) return true;
  return isUnitMember(p, unitCode) || isUnitManager(p, unitCode);
}

/**
 * Criar/editar/mover itens (cards, tarefas, campos, funis) de uma unidade.
 * Hoje igual a canViewUnit: quem participa da unidade trabalha nela.
 */
export function canEditUnit(p: Person | null | undefined, unitCode: string): boolean {
  return canViewUnit(p, unitCode);
}

/** Códigos das unidades que a pessoa pode ver (null = todas). */
export function visibleUnitCodes(p: Person | null | undefined): UnitCode[] | null {
  if (isGlobal(p)) return null;
  if (!isActive(p)) return [];
  const codes: UnitCode[] = [];
  if (p!.departmentCode) codes.push(p!.departmentCode);
  for (const s of p!.sectors) codes.push(s.code);
  // Com hierarquia carregada, unidades vagas cobertas/delegadas também são visíveis. Sem `org`
  // (ou com a hierarquia indisponível) o resultado é o mesmo de antes. O `org` vem de `withUnitOrg`
  // escopado, então só as unidades avaliadas na ação entram aqui.
  if (effectiveOrg(p!)) {
    for (const c of managerUnitCodes(p)) {
      if (!codes.includes(c as UnitCode)) codes.push(c as UnitCode);
    }
  }
  return codes;
}

// ─────────────────────────────── Gestão de pessoas ───────────────────────────────

/** Nomear/remover Vice-presidente. */
export function canManageVice(actor: Person | null | undefined): boolean {
  return isPresident(actor);
}

/**
 * Nomear/remover o Gerente de uma unidade: Presidência, Vice ou titular do
 * Superior_da_Unidade (`org.appointableUnits`).
 */
export function canManageManagers(actor: Person | null | undefined, unitCode: string): boolean {
  if (orgDown(actor)) return false; // hierarquia indisponível: sem exceção para Presidência/Vice
  if (isGlobal(actor)) return true;
  return isActive(actor) && !!actor!.org && actor!.org.appointableUnits.includes(unitCode);
}

/** Ver a fila de usuários pendentes de aprovação. */
export function canViewPendingUsers(actor: Person | null | undefined): boolean {
  return isGlobal(actor) || managesAnyDepartment(actor);
}

/** Aprovar um pendente colocando-o no departamento informado. */
export function canApproveUserInto(actor: Person | null | undefined, departmentCode: string): boolean {
  if (!isDepartmentCode(departmentCode)) return false;
  if (isGlobal(actor)) return true;
  return isUnitManager(actor, departmentCode);
}

/** Transferir um membro ativo de departamento. */
export function canChangeDepartment(actor: Person | null | undefined): boolean {
  return isGlobal(actor);
}

/** Adicionar/remover membros de um setor. */
export function canManageSectorMembers(actor: Person | null | undefined, sectorCode: string): boolean {
  if (!isSectorCode(sectorCode)) return false;
  if (isGlobal(actor)) return true;
  return isUnitManager(actor, sectorCode);
}

/** Desativar (ou reativar) a conta de alguém. */
export function canDeactivate(actor: Person | null | undefined, target: Person): boolean {
  if (!isActive(actor) || actor!.id === target.id) return false;
  if (target.globalRole === 'PRESIDENTE') return false;
  if (target.globalRole === 'VICE_PRESIDENTE') return isPresident(actor);
  if (isGlobal(actor)) return true;
  return !!target.departmentCode && isUnitManager(actor, target.departmentCode);
}

/** Editar dados básicos (nome, avatar, cargo exibido). */
export function canEditProfile(actor: Person | null | undefined, target: Person): boolean {
  if (!isActive(actor)) return false;
  return actor!.id === target.id || isGlobal(actor);
}

/** Ver o log de auditoria (a rota ainda filtra pelo escopo). */
export function canViewAudit(actor: Person | null | undefined): boolean {
  return isGlobal(actor) || managerUnitCodes(actor).size > 0;
}

/**
 * Escopo do progresso individual de `target` visível para `actor`:
 *  - 'ALL'      → tudo da pessoa
 *  - UnitCode[] → apenas atividades ligadas a esses setores (Gerente de Setor)
 *  - null       → sem acesso
 */
export function progressScope(
  actor: Person | null | undefined,
  target: Person
): 'ALL' | SectorCode[] | null {
  if (!isActive(actor)) return null;
  if (isGlobal(actor) || actor!.id === target.id) return 'ALL';
  if (target.departmentCode && isUnitManager(actor, target.departmentCode)) return 'ALL';
  const shared = managedSectors(actor).filter((code) => target.sectors.some((s) => s.code === code));
  return shared.length > 0 ? shared : null;
}

/**
 * Ver o último acesso de `target`. Mesmo alcance do progresso individual completo
 * (o próprio, Presidência, Gerente do departamento dele); os demais recebem `null`.
 */
export function canSeeLastLogin(actor: Person | null | undefined, target: Person): boolean {
  return progressScope(actor, target) === 'ALL';
}

// ─────────────────────────────── Painéis (dashboards) ───────────────────────────────

/** Painel de unidade: mesmo critério de canViewUnit, restrito a códigos válidos (Req. 1.1). */
export function canViewUnitDashboard(p: Person | null | undefined, unitCode: string): boolean {
  return isUnitCode(unitCode) && canViewUnit(p, unitCode);
}

// ─────────────────────────────── Área de análise (/paineis; Etapa 12) ───────────────────────────────

/** Visão Geral de /paineis: todo membro ativo. O que há dentro dela segue as regras de cada dado. */
export function canViewPanelGeral(p: Person | null | undefined): boolean {
  return isActive(p);
}

/**
 * Visão Projetos: todo membro ativo (resumo agregado, `canViewProjectSummary`). Listas, pendências, valores e links
 * individuais continuam sujeitos a `canViewProjectDetail`.
 */
export function canViewPanelProjetos(p: Person | null | undefined): boolean {
  return canViewProjectSummary(p);
}

/**
 * Visão Negócios: membros e gerência de Negócios e quem tem `globalRole` (Presidência e Vice), reaproveitando
 * `canViewUnitDashboard` da unidade de vendas.
 *
 * PONTO DE DECISÃO DO DONO (DIREX): a Diretoria Executiva não tem papel identificável no código nem no schema
 * (não há `globalRole` nem `OrgRole.code` DIREX; os papéis semeados são PRESIDENCIA, VICE_PRESIDENCIA,
 * DIRETORIA_PROJETOS e DIRETORIA_COMERCIAL, os dois últimos sem permissão comercial associada). Por isso NADA foi
 * ampliado: titulares de diretoria fora de Negócios continuam sem acesso a esta visão. Ver `docs/HANDOFF.md`.
 */
export function canViewPanelNegocios(p: Person | null | undefined): boolean {
  return canViewUnitDashboard(p, COMMERCIAL_CONFIG.salesUnitCode);
}

/** Resumo comercial dentro da Visão Geral: só quem pode abrir a Visão Negócios (Req. 1.7 da spec paineis-analise). */
export function canViewCommercialInGeral(p: Person | null | undefined): boolean {
  return canViewPanelNegocios(p);
}

/** Painel de membro: existe algum Escopo_Progresso (Req. 1.2). */
export function canViewMemberDashboard(actor: Person | null | undefined, target: Person): boolean {
  return progressScope(actor, target) !== null;
}

/** Resumo_Membro de `target` no painel da unidade `unitCode` (Req. 7.3). */
export function canSeeMemberSummary(
  actor: Person | null | undefined,
  target: Person,
  unitCode: string
): boolean {
  const scope = progressScope(actor, target);
  if (scope === null) return false;
  return scope === 'ALL' || (scope as string[]).includes(unitCode);
}

// ─────────────────────────────── Negócios / Leads ───────────────────────────────

/** Ferramentas de Negócios (leads, triagem, precificação, minerador). */
export function canUseNegociosTools(p: Person | null | undefined): boolean {
  return isGlobal(p) || (isActive(p) && p!.departmentCode === 'NEGOCIOS') || isUnitManager(p, 'NEGOCIOS');
}

/** Atribuir leads a outras pessoas. */
export function canAssignLeads(p: Person | null | undefined): boolean {
  return isGlobal(p) || isUnitManager(p, 'NEGOCIOS');
}

/** Quem pode ser responsável por um lead/card de lead. */
export function canBeLeadAssignee(p: Person | null | undefined): boolean {
  return isGlobal(p) || (isActive(p) && p!.departmentCode === 'NEGOCIOS');
}

/** Editar um lead (triagem, anotações, status). */
export function canEditLead(p: Person | null | undefined, lead: { assignedTo: string | null }): boolean {
  if (!canUseNegociosTools(p)) return false;
  if (canAssignLeads(p)) return true;
  return !lead.assignedTo || lead.assignedTo === p!.id;
}

/**
 * Mudança de responsável de um lead.
 * Quem não pode atribuir só pode assumir um lead sem dono ou liberar o próprio.
 */
export function canChangeLeadAssignee(
  p: Person | null | undefined,
  current: string | null,
  next: string | null
): boolean {
  if (current === next) return true;
  if (canAssignLeads(p)) return true;
  if (!canUseNegociosTools(p)) return false;
  const assumindo = current === null && next === p!.id;
  const liberando = current === p!.id && next === null;
  return assumindo || liberando;
}

/** Excluir leads definitivamente. */
export function canDeleteLead(p: Person | null | undefined): boolean {
  return canAssignLeads(p);
}

// ─────────────────────────────── AdmJurFin ───────────────────────────────

export function canAccessFinance(p: Person | null | undefined): boolean {
  return canViewUnit(p, 'ADMJURFIN');
}

// ─────────────────────────────── Solicitações intersetoriais ───────────────────────────────

interface RequestLike {
  requesterId: string;
  handlerId: string | null;
  fromDept: string;
  toDept: string;
}

export function canViewRequest(p: Person | null | undefined, r: RequestLike): boolean {
  if (isGlobal(p)) return true;
  if (!isActive(p)) return false;
  return (
    r.requesterId === p!.id ||
    r.handlerId === p!.id ||
    (!!p!.departmentCode && (p!.departmentCode === r.fromDept || p!.departmentCode === r.toDept)) ||
    isUnitManager(p, r.fromDept) ||
    isUnitManager(p, r.toDept)
  );
}

/** Atender a solicitação (status, responsável, prioridade). */
export function canHandleRequest(p: Person | null | undefined, r: RequestLike): boolean {
  if (isGlobal(p)) return true;
  return isActive(p) && (p!.departmentCode === r.toDept || isUnitManager(p, r.toDept));
}

/** Editar título/descrição/prazo. */
export function canEditRequestContent(p: Person | null | undefined, r: RequestLike): boolean {
  return canHandleRequest(p, r) || (isActive(p) && r.requesterId === p!.id);
}

export function canDeleteRequest(p: Person | null | undefined, r: RequestLike): boolean {
  if (isGlobal(p)) return true;
  if (!isActive(p)) return false;
  return r.requesterId === p!.id || isUnitManager(p, r.toDept);
}

// ─────────────────────────────── Tarefas ───────────────────────────────

interface TaskLike {
  unitCode: string | null;
  assigneeId: string | null;
}

export function canEditTask(p: Person | null | undefined, t: TaskLike): boolean {
  if (isGlobal(p)) return true;
  if (!isActive(p)) return false;
  if (t.assigneeId === p!.id) return true;
  return !!t.unitCode && canEditUnit(p, t.unitCode);
}

// ─────────────────────────────── Execução de projetos ───────────────────────────────

/** Titular do Papel_Diretoria_de_Projetos. */
export function isProjectDirector(p: Person | null | undefined): boolean {
  return isActive(p) && !orgDown(p) && !!p!.org?.projectAuthority;
}

/** Conceder/revogar papéis de direção (Presidência ou Vice). */
export function canManageOrgRoles(p: Person | null | undefined): boolean {
  return isGlobal(p) && !orgDown(p);
}

/** Delegar a gerência de uma unidade em vacância (Responsavel_Imediato, por cobertura). */
export function canDelegateManager(p: Person | null | undefined, unitCode: string): boolean {
  return isActive(p) && !orgDown(p) && !!p!.org && p!.org.coveredUnits.includes(unitCode);
}

/** Revogar uma delegação: quem a concedeu, Presidência ou Vice. */
export function canRevokeDelegation(
  p: Person | null | undefined,
  delegation: { grantedById: string }
): boolean {
  return isActive(p) && !orgDown(p) && (isGlobal(p) || p!.id === delegation.grantedById);
}

/**
 * Resumo do projeto: todo membro ativo. Com a hierarquia indisponível, só Presidência/Vice (decisão
 * confirmada: não dependem do grafo).
 */
export function canViewProjectSummary(p: Person | null | undefined): boolean {
  if (!isActive(p)) return false;
  return !orgDown(p) || isGlobal(p);
}

/**
 * Detalhe operacional: Presidência e Vice (decisão confirmada, sem exigir `projectAuthority`),
 * Diretoria de Projetos, gerente (oficial, cobertura ou delegação) de unidade participante e
 * Equipe_Ativa. Com a hierarquia indisponível, só Presidência/Vice (não dependem do grafo).
 */
export function canViewProjectDetail(
  p: Person | null | undefined,
  facts: { participatingUnitCodes: readonly string[]; activeTeamMemberIds: readonly string[] }
): boolean {
  if (!isActive(p)) return false;
  if (isGlobal(p)) return true;
  if (orgDown(p)) return false;
  if (isProjectDirector(p)) return true;
  if (facts.activeTeamMemberIds.includes(p!.id)) return true;
  const managed = managerUnitCodes(p);
  return facts.participatingUnitCodes.some((c) => managed.has(c));
}

/** Agir numa etapa (equipe, iniciar, concluir): gerência da unidade da etapa. */
export function canActOnStage(p: Person | null | undefined, stageUnitCode: string): boolean {
  return !orgDown(p) && isUnitManager(p, stageUnitCode);
}

/** Registrar/encerrar pendência do cliente. */
export function canHandleClientPendency(p: Person | null | undefined, stageUnitCode: string): boolean {
  return canActOnStage(p, stageUnitCode) || isProjectDirector(p);
}

// ─────────────────────────────── Fluxo comercial (D-20, D-28, D-54) ───────────────────────────────
// `unitCode` é a unidade do funil do Card. Todas negam com a hierarquia indisponível
// (`orgUnavailable`), inclusive para Presidência e Vice, sem recorrer à derivação legada.

/** Ação comercial de edição: `canEditUnit` da unidade do Card (D-20), negada sem hierarquia. */
function canEditCardCommercially(p: Person | null | undefined, unitCode: string): boolean {
  return !orgDown(p) && canEditUnit(p, unitCode);
}

/** Fechar o Card (ganho ou perda). Quem fecha tem `canEditUnit`; confirmar o plano é outra regra. */
export function canCloseCard(p: Person | null | undefined, unitCode: string): boolean {
  return canEditCardCommercially(p, unitCode);
}

/** Ajustar o Valor_Final_Negociado de um Card ganho. */
export function canAdjustCardValue(p: Person | null | undefined, unitCode: string): boolean {
  return canEditCardCommercially(p, unitCode);
}

/** Reabrir ou cancelar o ganho. */
export function canReopenOrCancelCard(p: Person | null | undefined, unitCode: string): boolean {
  return canEditCardCommercially(p, unitCode);
}

/** Anexar, substituir ou remover documentos do Card (PDF da proposta, documentos de reunião). */
export function canAttachCardDocument(p: Person | null | undefined, unitCode: string): boolean {
  return canEditCardCommercially(p, unitCode);
}

/** Criar, editar, excluir e ocultar reuniões do Card. */
export function canManageCardMeetings(p: Person | null | undefined, unitCode: string): boolean {
  return canEditCardCommercially(p, unitCode);
}

/** Criar, editar e confirmar o Plano_do_Projeto: só o Papel_Diretoria_de_Projetos (D-28). */
export function canConfirmProjectPlan(p: Person | null | undefined): boolean {
  return isProjectDirector(p);
}

/** Ver o plano: `canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos. */
export function canViewProjectPlan(p: Person | null | undefined, unitCode: string): boolean {
  if (!isActive(p) || orgDown(p)) return false;
  return canViewUnit(p, unitCode) || isProjectDirector(p);
}

/** Ler histórico comercial e de valores do Card (R14.8, D-46): mesma regra de `canViewProjectPlan`. */
export function canViewCardCommercialDetail(p: Person | null | undefined, unitCode: string): boolean {
  return canViewProjectPlan(p, unitCode);
}
