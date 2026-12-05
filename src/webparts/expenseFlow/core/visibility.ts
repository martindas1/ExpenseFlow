import { IAccess, IExpense, ExpenseStatus } from '../models/types';

/**
 * One OData filter per query. Several small queries (merged and de-duplicated by id) are used
 * instead of one big OR, so each filter stays on indexed columns and under SharePoint limits.
 * `all: true` means no restriction (Administrator).
 */
export interface IVisibilityPlan {
  all: boolean;
  filters: string[];
  /** Expense ids reachable through Expense Approvals rows (queried separately by the service). */
  includeApprovalRows: boolean;
}

const FINANCE_VISIBLE: ReadonlyArray<ExpenseStatus> = ['Approved', 'Reimbursed'];

function hasRole(access: IAccess, role: string): boolean {
  return access.roles.some((r) => r === role);
}

/**
 * What an expense query may return for this user.
 * - Everyone: their own expenses.
 * - Approver / Finance Manager: expenses of their reports (Manager = me or CurrentApprover = me)
 *   plus any with an approval row for them.
 * - Finance / Finance Manager: Approved and Reimbursed (limited to department scope if scoped).
 * - Administrator: everything.
 */
export function buildVisibilityPlan(access: IAccess): IVisibilityPlan {
  if (hasRole(access, 'Administrator')) { return { all: true, filters: [], includeApprovalRows: false }; }

  const filters: string[] = ['EmployeeId eq ' + access.userId];
  let includeApprovalRows = false;

  if (hasRole(access, 'Approver') || hasRole(access, 'Finance Manager')) {
    filters.push('ManagerId eq ' + access.userId);
    filters.push('CurrentApproverId eq ' + access.userId);
    includeApprovalRows = true;
  }

  const financeScope = mergeScopes(access, ['Finance', 'Finance Manager']);
  if (financeScope !== undefined) {
    const statusClause = '(' + FINANCE_VISIBLE.map((s) => "ExpenseStatus eq '" + s + "'").join(' or ') + ')';
    if (financeScope === 'all') {
      filters.push(statusClause);
    } else {
      financeScope.forEach((d) => filters.push(statusClause + ' and DepartmentId eq ' + d));
    }
  }
  return { all: false, filters, includeApprovalRows };
}

function mergeScopes(access: IAccess, roles: ReadonlyArray<string>): 'all' | number[] | undefined {
  let result: 'all' | number[] | undefined;
  roles.forEach((role) => {
    const scope = access.scopes[role as keyof IAccess['scopes']];
    if (scope === undefined) { return; }
    if (scope === 'all' || result === 'all') { result = 'all'; return; }
    const list = result ? result.slice() : [];
    scope.forEach((d) => { if (list.indexOf(d) < 0) { list.push(d); } });
    result = list;
  });
  return result;
}

/**
 * Same rules as buildVisibilityPlan, applied to a loaded row. Used by getById so a guessed ID
 * cannot bypass the list filters.
 */
export function isExpenseVisible(access: IAccess, expense: IExpense, approvalExpenseIds: ReadonlyArray<number>): boolean {
  if (hasRole(access, 'Administrator')) { return true; }
  if (expense.employee && expense.employee.id === access.userId) { return true; }

  if (hasRole(access, 'Approver') || hasRole(access, 'Finance Manager')) {
    if (expense.manager && expense.manager.id === access.userId) { return true; }
    if (expense.currentApprover && expense.currentApprover.id === access.userId) { return true; }
    if (approvalExpenseIds.indexOf(expense.id) >= 0) { return true; }
  }

  const financeScope = mergeScopes(access, ['Finance', 'Finance Manager']);
  if (financeScope !== undefined && FINANCE_VISIBLE.indexOf(expense.status) >= 0) {
    if (financeScope === 'all') { return true; }
    return !!expense.department && financeScope.indexOf(expense.department.id) >= 0;
  }
  return false;
}

/**
 * Internal comments are for staff only: never shown to an employee on their own expense,
 * and never to someone who holds only the Employee role.
 */
export function canSeeInternalComments(access: IAccess, expense: IExpense): boolean {
  const staff = access.roles.some((r) => r !== 'Employee');
  const isOwner = !!expense.employee && expense.employee.id === access.userId;
  return staff && !isOwner;
}
