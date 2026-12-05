import { IApproval, IExpense } from '../models/types';

/**
 * Expenses waiting for THIS person: they are the current approver, or hold the pending row for the
 * current level (e.g. delegated to them). Administrators also see every expense awaiting approval.
 * Never their own expense: an approver can never approve their own request.
 */
export function awaitingMyDecision(
  expenses: ReadonlyArray<IExpense>, pendingRows: ReadonlyArray<IApproval>, userId: number, isAdmin: boolean
): IExpense[] {
  return expenses.filter((e) => {
    if (e.status !== 'Awaiting Approval') { return false; }
    if (e.employee && e.employee.id === userId) { return false; }
    if (isAdmin) { return true; }
    if (e.currentApprover && e.currentApprover.id === userId) { return true; }
    return pendingRows.some((r) => r.expenseId === e.id && r.level === e.currentLevel);
  }).sort((a, b) => (a.submittedDate || '').localeCompare(b.submittedDate || '')); // longest waiting first
}
