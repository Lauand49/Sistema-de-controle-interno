/**
 * Visibilidade das Solicitações (fonte única de `GET /api/requests` e da Home).
 *
 * Presidência/Vice veem tudo (`null`). Os demais veem o que pediram, o que atendem e o que envolve
 * (origem ou destino) o próprio departamento ou um departamento que gerenciam, cobrem ou receberam
 * por delegação. O ator precisa vir com `org` carregado para TODAS as unidades (`withUnitOrg`).
 */
import type { Prisma } from '@prisma/client';
import { isDepartmentCode, isGlobal, managerUnitCodes, type Person } from '@/lib/permissions';

export interface RequestVisibility {
  userId: string;
  departmentCode: string | null;
  /** Departamentos que a pessoa gerencia, cobre ou recebeu por delegação. */
  managedDepartments: string[];
}

export function requestVisibility(actor: Person): RequestVisibility | null {
  if (isGlobal(actor)) return null;
  return {
    userId: actor.id,
    departmentCode: actor.departmentCode ?? null,
    managedDepartments: [...managerUnitCodes(actor)].filter(isDepartmentCode),
  };
}

export function requestVisibilityWhere(scope: RequestVisibility | null): Prisma.CrossDeptRequestWhereInput {
  if (scope === null) return {};
  const or: Prisma.CrossDeptRequestWhereInput[] = [{ requesterId: scope.userId }, { handlerId: scope.userId }];
  if (scope.departmentCode) or.push({ fromDept: scope.departmentCode }, { toDept: scope.departmentCode });
  if (scope.managedDepartments.length > 0) {
    or.push({ fromDept: { in: scope.managedDepartments } }, { toDept: { in: scope.managedDepartments } });
  }
  return { OR: or };
}
