import { IExpense, ExpenseStatus } from '../models/types';

export interface IBucket { count: number; total: number; }

/** Statuses grouped as the Home tiles show them. "Submitted" = anything submitted and not yet decided. */
export const HOME_BUCKETS: ReadonlyArray<{ key: 'Draft' | 'Submitted' | 'Approved' | 'Reimbursed'; statuses: ReadonlyArray<ExpenseStatus> }> = [
  { key: 'Draft', statuses: ['Draft'] },
  { key: 'Submitted', statuses: ['Submitted', 'Awaiting Approval', 'Missing Receipt', 'Policy Flag', 'Returned for Changes'] },
  { key: 'Approved', statuses: ['Approved'] },
  { key: 'Reimbursed', statuses: ['Reimbursed'] }
];

export function bucketOf(expenses: ReadonlyArray<IExpense>, statuses: ReadonlyArray<ExpenseStatus>): IBucket {
  const rows = expenses.filter((e) => statuses.indexOf(e.status) >= 0);
  return { count: rows.length, total: rows.reduce((sum, e) => sum + e.amount, 0) };
}

export interface IHeaderKpis { awaitingApproval: number; submittedThisMonth: number; missingReceipts: number; policyFlags: number; }

/** Header tiles. Pass only the expenses the user may see: nothing outside that list is ever counted. */
export function headerKpis(visible: ReadonlyArray<IExpense>, now: Date = new Date()): IHeaderKpis {
  const inMonth = (iso: string | undefined): boolean => {
    if (!iso) { return false; }
    const d = new Date(iso);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  };
  return {
    awaitingApproval: visible.filter((e) => e.status === 'Awaiting Approval').length,
    submittedThisMonth: visible.filter((e) => inMonth(e.submittedDate)).reduce((s, e) => s + e.amount, 0),
    missingReceipts: visible.filter((e) => e.status === 'Missing Receipt').length,
    policyFlags: visible.filter((e) => e.status === 'Policy Flag').length
  };
}
