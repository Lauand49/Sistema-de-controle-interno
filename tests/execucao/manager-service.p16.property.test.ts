/**
 * Feature: execucao-projetos, Property 16: Gerência oficial única, uma pessoa em várias unidades
 *
 * Para qualquer sequência de nomeações, cada unidade tem no máximo uma gerência oficial; a mesma
 * pessoa pode gerir várias unidades, mas só as de que é membro ativo (seu único departamento e os
 * setores de que participa); nomear quem não é membro é recusado com MANAGER_NOT_MEMBER; nomear um
 * novo gerente tira o anterior só daquela unidade e não afeta as demais.
 *
 * O banco simulado não aplica o índice único parcial, então a unicidade é verificada no estado.
 *
 * **Validates: Requirements 4.1, 4.2, 11.7**
 */
import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import { appointManager, OrgServiceError } from '@/lib/org/manager-service';
import { createFakeOrgDb } from './support/fake-org-db';

const UNITS = ['DEPT_A', 'DEPT_B', 'SET_X'] as const;
// Pessoas ativas sem cargo global. Departamentos: a1, a2, x2, dir1 em DEPT_A; b1, x1, dir2 em DEPT_B.
const USERS = ['a1', 'a2', 'b1', 'x1', 'x2', 'dir1', 'dir2'] as const;
const EXTRA_SECTOR_CANDIDATES = ['a1', 'a2', 'b1', 'dir1', 'dir2'] as const;

type Unit = (typeof UNITS)[number];
type Step = { unit: Unit; user: (typeof USERS)[number]; confirm: boolean };

const stepArb: fc.Arbitrary<Step> = fc.record({
  unit: fc.constantFrom(...UNITS),
  user: fc.constantFrom(...USERS),
  confirm: fc.boolean(),
});

describe('Property 16: gerência oficial única, uma pessoa em várias unidades', () => {
  it('mantém uma gerência por unidade, só de membros, sem afetar as demais unidades', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.subarray([...EXTRA_SECTOR_CANDIDATES]),
        fc.array(stepArb, { minLength: 1, maxLength: 25 }),
        async (extraMembers, steps) => {
          const f = createFakeOrgDb();
          for (const u of extraMembers) f.addSectorMember(u, 'SET_X');
          const pres = await f.personFor('pres');

          const unitId = (code: string) => f.state.units.find((u) => u.code === code)!.id;
          const isMember = (user: string, unit: Unit) =>
            unit === 'SET_X'
              ? f.state.sectorMembers.some((m) => m.userId === user && m.unitId === unitId('SET_X'))
              : f.state.users.find((u) => u.id === user)!.departmentId === unitId(unit);

          const model = new Map<Unit, string>();

          for (const { unit, user, confirm } of steps) {
            const before = new Map(model);
            let expected: 'OK' | 'MANAGER_NOT_MEMBER' | 'ALREADY_MANAGER' | 'CONFIRM_REPLACE';
            if (!isMember(user, unit)) expected = 'MANAGER_NOT_MEMBER';
            else if (model.get(unit) === user) expected = 'ALREADY_MANAGER';
            else if (model.has(unit) && !confirm) expected = 'CONFIRM_REPLACE';
            else expected = 'OK';

            let code: string = 'OK';
            try {
              await appointManager(f.db, unit, user, pres, { confirmReplace: confirm });
            } catch (e) {
              if (!(e instanceof OrgServiceError)) throw e;
              code = e.code ?? 'SEM_CODIGO';
            }
            if (code !== expected) {
              throw new Error(`Esperado ${expected}, obtido ${code} (${unit} <- ${user}, confirm=${confirm})`);
            }
            if (expected === 'OK') model.set(unit, user);

            // Unicidade: no máximo uma atribuição por unidade.
            const ids = f.state.assignments.map((a) => a.unitId);
            if (new Set(ids).size !== ids.length) throw new Error('Unidade com mais de uma gerência oficial');

            // O estado é exatamente o modelo: o que não foi nomeado (outras unidades) não mudou.
            const actual = new Map<Unit, string>();
            for (const a of f.state.assignments) {
              actual.set(f.state.units.find((u) => u.id === a.unitId)!.code as Unit, a.userId);
            }
            for (const u of UNITS) {
              if (actual.get(u) !== model.get(u)) {
                throw new Error(`Gerência de ${u}: esperado ${model.get(u)}, obtido ${actual.get(u)}`);
              }
              if (u !== unit && actual.get(u) !== before.get(u)) throw new Error(`Outra unidade (${u}) foi afetada`);
            }

            // Todo gerente oficial é membro da unidade; nomeação recusada não deixa rastro.
            for (const [u, who] of actual) {
              if (!isMember(who, u)) throw new Error(`${who} gerencia ${u} sem ser membro`);
            }

            // Espelho legado coerente: GERENTE se, e somente se, é o gerente oficial.
            for (const usr of f.state.users) {
              const dept = f.state.units.find((u) => u.id === usr.departmentId)?.code as Unit | undefined;
              if (dept && !usr.globalRole) {
                const should = actual.get(dept) === usr.id;
                if ((usr.departmentRole === 'GERENTE') !== should) throw new Error(`Legado de ${usr.id} em ${dept}`);
              }
            }
            for (const m of f.state.sectorMembers) {
              const should = actual.get('SET_X') === m.userId;
              if ((m.role === 'GERENTE') !== should) throw new Error(`Legado de setor de ${m.userId}`);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
