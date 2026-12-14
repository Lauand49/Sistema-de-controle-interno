import { describe, expect, it } from 'vitest';
import {
  canAdjustCardValue,
  canAttachCardDocument,
  canCloseCard,
  canConfirmProjectPlan,
  canEditUnit,
  canManageCardMeetings,
  canReopenOrCancelCard,
  canViewCardCommercialDetail,
  canViewProjectPlan,
  type Person,
} from '@/lib/permissions';
import type { PersonOrg } from '@/lib/org/types';

const ORG: PersonOrg = { roles: [], projectAuthority: false, managedUnits: [], coveredUnits: [], delegatedUnits: [], appointableUnits: [] };
const DIRECTOR_ORG: PersonOrg = { ...ORG, roles: ['DIRETORIA_PROJETOS'], projectAuthority: true };

function person(over: Partial<Person> = {}): Person {
  return { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: 'NEGOCIOS', departmentRole: 'ASSESSOR', sectors: [], ...over };
}

const UNIT = 'NEGOCIOS';
const EDIT_FNS = [canCloseCard, canAdjustCardValue, canReopenOrCancelCard, canAttachCardDocument, canManageCardMeetings] as const;
const VIEW_FNS = [canViewProjectPlan, canViewCardCommercialDetail] as const;

describe('permissões comerciais (D-20, D-28, D-54)', () => {
  describe.each(EDIT_FNS.map((fn) => [fn.name, fn] as const))('%s', (_name, fn) => {
    it('assessor e gerente da unidade do Card podem, com org presente ou ausente', () => {
      for (const org of [undefined, ORG]) {
        expect(fn(person({ org }), UNIT)).toBe(true);
        expect(fn(person({ departmentRole: 'GERENTE', org }), UNIT)).toBe(true);
      }
    });
    it('Presidente e Vice podem em qualquer unidade (canEditUnit global)', () => {
      for (const globalRole of ['PRESIDENTE', 'VICE_PRESIDENTE'] as const) {
        const p = person({ globalRole, departmentCode: null, departmentRole: null });
        expect(fn(p, UNIT)).toBe(true);
        expect(fn(p, 'GENTE')).toBe(true);
      }
    });
    it('membro de outra unidade é negado', () => {
      expect(fn(person({ departmentCode: 'GENTE' }), UNIT)).toBe(false);
    });
    it('pendente, inativo e ausente são negados', () => {
      expect(fn(person({ status: 'PENDENTE' }), UNIT)).toBe(false);
      expect(fn(person({ status: 'INATIVO' }), UNIT)).toBe(false);
      expect(fn(null, UNIT)).toBe(false);
      expect(fn(undefined, UNIT)).toBe(false);
    });
    it('hierarquia indisponível nega, inclusive Presidência e Vice', () => {
      expect(fn(person({ orgUnavailable: true }), UNIT)).toBe(false);
      for (const globalRole of ['PRESIDENTE', 'VICE_PRESIDENTE'] as const) {
        expect(fn(person({ globalRole, departmentCode: null, departmentRole: null, orgUnavailable: true }), UNIT)).toBe(false);
      }
    });
    it('titular da Diretoria de Projetos não ganha edição só pelo papel', () => {
      const director = person({ departmentCode: 'GENTE', org: DIRECTOR_ORG });
      expect(canEditUnit(director, UNIT)).toBe(false);
      expect(fn(director, UNIT)).toBe(false);
    });
  });

  describe('canConfirmProjectPlan', () => {
    it('só o titular ativo do papel da Diretoria confirma', () => {
      expect(canConfirmProjectPlan(person({ departmentCode: 'GENTE', org: DIRECTOR_ORG }))).toBe(true);
      expect(canConfirmProjectPlan(person({ org: ORG }))).toBe(false);
      expect(canConfirmProjectPlan(person())).toBe(false);
      expect(canConfirmProjectPlan(null)).toBe(false);
    });
    it('Presidência e Vice sem o papel não confirmam', () => {
      expect(canConfirmProjectPlan(person({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, org: ORG }))).toBe(false);
    });
    it('pendente, inativo e hierarquia indisponível negam', () => {
      expect(canConfirmProjectPlan(person({ status: 'PENDENTE', org: DIRECTOR_ORG }))).toBe(false);
      expect(canConfirmProjectPlan(person({ status: 'INATIVO', org: DIRECTOR_ORG }))).toBe(false);
      expect(canConfirmProjectPlan(person({ org: DIRECTOR_ORG, orgUnavailable: true }))).toBe(false);
      expect(canConfirmProjectPlan(person({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, org: DIRECTOR_ORG, orgUnavailable: true }))).toBe(false);
    });
  });

  describe.each(VIEW_FNS.map((fn) => [fn.name, fn] as const))('%s', (_name, fn) => {
    it('membro da unidade do Card vê, com org presente ou ausente', () => {
      expect(fn(person(), UNIT)).toBe(true);
      expect(fn(person({ org: ORG }), UNIT)).toBe(true);
    });
    it('Presidente e Vice veem', () => {
      expect(fn(person({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null }), UNIT)).toBe(true);
      expect(fn(person({ globalRole: 'VICE_PRESIDENTE', departmentCode: null, departmentRole: null }), UNIT)).toBe(true);
    });
    it('titular da Diretoria de outra unidade vê; membro de outra unidade sem o papel não', () => {
      expect(fn(person({ departmentCode: 'GENTE', org: DIRECTOR_ORG }), UNIT)).toBe(true);
      expect(fn(person({ departmentCode: 'GENTE', org: ORG }), UNIT)).toBe(false);
      expect(fn(person({ departmentCode: 'GENTE' }), UNIT)).toBe(false);
    });
    it('pendente, inativo e ausente são negados', () => {
      expect(fn(person({ status: 'PENDENTE' }), UNIT)).toBe(false);
      expect(fn(person({ status: 'INATIVO', org: DIRECTOR_ORG }), UNIT)).toBe(false);
      expect(fn(null, UNIT)).toBe(false);
    });
    it('hierarquia indisponível nega, inclusive Presidência, Vice e titular da Diretoria', () => {
      expect(fn(person({ orgUnavailable: true }), UNIT)).toBe(false);
      expect(fn(person({ globalRole: 'PRESIDENTE', departmentCode: null, departmentRole: null, orgUnavailable: true }), UNIT)).toBe(false);
      expect(fn(person({ globalRole: 'VICE_PRESIDENTE', departmentCode: null, departmentRole: null, orgUnavailable: true }), UNIT)).toBe(false);
      expect(fn(person({ departmentCode: 'GENTE', org: DIRECTOR_ORG, orgUnavailable: true }), UNIT)).toBe(false);
    });
  });
});
