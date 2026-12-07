/**
 * Every child list (approvals, history, comments, notifications, reimbursements, AI suggestions, receipts) has a plain-text
 * "ExpenseID" column next to its Expense lookup. The lookup is the real link; this readable copy is for views, filters and flows.
 * If a list does not have the column yet, SharePoint rejects the field, so the save is retried without it: a missing
 * convenience column must never stop an expense from being submitted or approved.
 */
export const EXPENSE_KEY_FIELD = 'ExpenseID';

export function expenseKey(expenseId: number): { ExpenseID: string } {
  return { ExpenseID: String(expenseId) };
}

export function isMissingKeyColumn(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return message.indexOf(EXPENSE_KEY_FIELD) >= 0 || /does not exist|not exist on type/i.test(message);
}

/** Saves with ExpenseID; on "column not found" saves again without it. Any other error is thrown as before. */
export async function saveWithExpenseKey<T>(payload: { [field: string]: unknown }, expenseId: number, save: (data: { [field: string]: unknown }) => Promise<T>): Promise<T> {
  try {
    return await save({ ...payload, ...expenseKey(expenseId) });
  } catch (e) {
    if (!isMissingKeyColumn(e)) { throw e; }
    return save(payload);
  }
}
