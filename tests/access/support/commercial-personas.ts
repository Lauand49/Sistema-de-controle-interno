/**
 * Personas dos testes de ACESSO das rotas comerciais (`tests/access/commercial-*.test.ts`).
 *
 * A hierarquia é REAL: as rotas chamam `withUnitOrg` de verdade, que lê as tabelas organizacionais deste banco em
 * memória (`createFakeOrgDb`). Só as tabelas de Card/Etapa/Reunião/Anexo são simuladas por `world.own`.
 * Importe este arquivo só no corpo do teste, nunca dentro de um `vi.mock('@/lib/prisma')` (use `commercial-mocks.ts` lá).
 */
import { createFakeOrgDb, type FakeOrgDb } from '../../execucao/support/fake-org-db';

export type { PersonaId };

type PersonaId = 'pres' | 'vice' | 'dir' | 'ger' | 'ass' | 'outro' | 'sem' | 'pend' | 'inat';

/**
 * - pres/vice: Presidência e Vice (globais).
 * - dir: titular do Papel_Diretoria_de_Projetos, lotado em GENTE (sem vínculo com NEGOCIOS).
 * - ger: gerente oficial de NEGOCIOS. ass: assessor de NEGOCIOS (canEditUnit).
 * - outro: assessor de GENTE (membro de outra unidade). sem: ativo, sem departamento nem cargo.
 * - pend/inat: PENDENTE e INATIVO (lotados em NEGOCIOS, para provar que o status vence o vínculo).
 */
export function createCommercialOrg(): FakeOrgDb {
  const f = createFakeOrgDb({ seed: false });
  f.state.orgRoles.push({ id: 'role-dir', code: 'DIRETORIA', globalRole: null, isProjectAuthority: true, reportsToCode: null });
  f.state.units.push(
    { id: 'unit-neg', code: 'NEGOCIOS', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' },
    { id: 'unit-gente', code: 'GENTE', type: 'DEPARTAMENTO', reportsToCode: 'DIRETORIA' },
  );
  f.addUser({ id: 'pres', globalRole: 'PRESIDENTE' });
  f.addUser({ id: 'vice', globalRole: 'VICE_PRESIDENTE' });
  f.addUser({ id: 'dir', departmentId: 'unit-gente', departmentRole: 'ASSESSOR' });
  f.state.roleHolders.push({ userId: 'dir', roleCode: 'DIRETORIA', revokedAt: null });
  f.addUser({ id: 'ger', departmentId: 'unit-neg', departmentRole: 'GERENTE' });
  f.state.assignments.push({ unitId: 'unit-neg', userId: 'ger', appointedById: null, appointedAt: new Date() });
  f.addUser({ id: 'ass', departmentId: 'unit-neg', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'outro', departmentId: 'unit-gente', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'sem' });
  f.addUser({ id: 'pend', status: 'PENDENTE', departmentId: 'unit-neg', departmentRole: 'ASSESSOR' });
  f.addUser({ id: 'inat', status: 'INATIVO', departmentId: 'unit-neg', departmentRole: 'ASSESSOR' });
  return f;
}

/** Quem tem `canEditUnit('NEGOCIOS')` neste cenário. */
export const NEGOCIOS_EDITORS: PersonaId[] = ['pres', 'vice', 'ger', 'ass'];
/** Ativos que NÃO editam NEGOCIOS (403): Diretoria sem vínculo, membro de outra unidade e pessoa sem vínculo. */
export const NEGOCIOS_OUTSIDERS: PersonaId[] = ['dir', 'outro', 'sem'];

