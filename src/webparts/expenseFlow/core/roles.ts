import { ALL_ROLES, IAccess, IRoleAssignment, RoleName } from '../models/types';

export interface IResolveRolesInput {
  userId: number;
  assignments: ReadonlyArray<IRoleAssignment>;
  isSiteOwner: boolean;
}

function isRoleName(value: string): value is RoleName {
  return ALL_ROLES.indexOf(value as RoleName) >= 0;
}

/**
 * Pure role resolution.
 * - Only active rows for this user count; a user may hold several roles (union).
 * - Everyone is at least an Employee.
 * - A Site Owner is an Administrator.
 */
export function resolveAccess(input: IResolveRolesInput): IAccess {
  const scopes: Partial<Record<RoleName, ReadonlyArray<number> | 'all'>> = { Employee: 'all' };

  input.assignments.forEach((row) => {
    if (!row.isActive || !row.user || row.user.id !== input.userId || !isRoleName(row.role)) { return; }
    const current = scopes[row.role];
    if (row.departmentId === undefined) {
      scopes[row.role] = 'all';
    } else if (current !== 'all') {
      const list = current ? current.slice() : [];
      if (list.indexOf(row.departmentId) < 0) { list.push(row.departmentId); }
      scopes[row.role] = list;
    }
  });

  if (input.isSiteOwner) { scopes.Administrator = 'all'; }

  const roles = ALL_ROLES.filter((r) => scopes[r] !== undefined);
  return { userId: input.userId, roles, scopes };
}

/** Safe fallback used when the role lookup fails. Never anything higher than Employee. */
export function employeeOnlyAccess(userId: number): IAccess {
  return { userId, roles: ['Employee'], scopes: { Employee: 'all' } };
}
