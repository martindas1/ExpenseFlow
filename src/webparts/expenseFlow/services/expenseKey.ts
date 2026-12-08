/* eslint-disable @rushstack/no-new-null -- raw SharePoint REST payloads use null for empty fields */
import { SPFI } from '@pnp/sp';
import '@pnp/sp/webs';
import '@pnp/sp/lists';
import '@pnp/sp/items';
import { IListSpec, SPECS } from './listSpecs';
import { readAll } from './query';

/**
 * Every list has a plain-text "ExpenseID" column holding the expense's number (EXP-2026-0018), the same text the Expenses list
 * shows, so one value ties parent and children together in views, filters and flows. The Expense lookup stays the real link.
 * A draft has no number yet: its rows are filled in when the number is assigned at submit (stampExpenseKey), and
 * repairExpenseKeys can fix any that were missed. A list without the column is skipped: a convenience column must never
 * stop an expense from being submitted or approved.
 */
export const EXPENSE_KEY_FIELD = 'ExpenseID';

const CHILD_TITLES: ReadonlyArray<string> = [
  SPECS.approvals.title, SPECS.history.title, SPECS.comments.title, SPECS.notifications.title,
  SPECS.reimbursements.title, SPECS.aiSuggestions.title, SPECS.receipts.title
];

const cache = new WeakMap<object, Map<number, string>>();
function cacheFor(sp: SPFI): Map<number, string> {
  let m = cache.get(sp);
  if (!m) { m = new Map<number, string>(); cache.set(sp, m); }
  return m;
}

/** The expense's number, or '' while it is still a draft. Numbers never change once assigned, so they are remembered. */
export async function expenseKeyFor(sp: SPFI, expenseId: number): Promise<string> {
  const known = cacheFor(sp).get(expenseId);
  if (known) { return known; }
  try {
    const row: { ExpenseNumber?: string | null } = await sp.web.lists.getByTitle(SPECS.expenses.title).items.getById(expenseId).select('ExpenseNumber')();
    const key = row && row.ExpenseNumber ? String(row.ExpenseNumber) : '';
    if (key) { cacheFor(sp).set(expenseId, key); }
    return key;
  } catch {
    return '';
  }
}

export function isMissingKeyColumn(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return message.indexOf(EXPENSE_KEY_FIELD) >= 0 || /does not exist|not exist on type/i.test(message);
}

/** Saves with ExpenseID once the expense has a number; if the list has no such column, saves again without it. Other errors are thrown as before. */
export async function saveWithExpenseKey<T>(
  sp: SPFI, payload: { [field: string]: unknown }, expenseId: number, save: (data: { [field: string]: unknown }) => Promise<T>
): Promise<T> {
  const key = await expenseKeyFor(sp, expenseId);
  if (!key) { return save(payload); }
  try {
    return await save({ ...payload, [EXPENSE_KEY_FIELD]: key });
  } catch (e) {
    if (!isMissingKeyColumn(e)) { throw e; }
    return save(payload);
  }
}

/** Called when an expense gets its number: fills ExpenseID on the Expenses row and on every child row written while it was a draft. */
export async function stampExpenseKey(sp: SPFI, expenseId: number, key: string): Promise<void> {
  cacheFor(sp).set(expenseId, key);
  const targets: Array<{ title: string; filter: string }> = [{ title: SPECS.expenses.title, filter: 'Id eq ' + expenseId }]
    .concat(CHILD_TITLES.map((title) => ({ title, filter: 'ExpenseId eq ' + expenseId })));
  for (const t of targets) {
    try {
      const list = sp.web.lists.getByTitle(t.title);
      const rows: Array<{ Id: number; ExpenseID?: string | null }> = await list.items.select('Id', EXPENSE_KEY_FIELD).filter(t.filter).top(500)();
      for (const r of rows) {
        if (r.ExpenseID !== key) { await list.items.getById(r.Id).update({ [EXPENSE_KEY_FIELD]: key }); }
      }
    } catch { /* the list has no ExpenseID column (or cannot be read): the Expense lookup is still the link */ }
  }
}

interface IKeyRow { Id: number; ExpenseId?: number | null; ExpenseID?: string | null; ExpenseNumber?: string | null; }
const keySpec = (title: string): IListSpec => ({ title, plain: [EXPENSE_KEY_FIELD], persons: [], lookups: [], idLookups: ['Expense'] });

export interface IKeyRepair { fixed: number; missingColumn: string[]; }

/** Makes every ExpenseID equal the expense's number (for rows made before numbers were used, or before the column existed). */
export async function repairExpenseKeys(sp: SPFI, max: number): Promise<IKeyRepair> {
  const result: IKeyRepair = { fixed: 0, missingColumn: [] };
  const numbers = await readAll<IKeyRow>(sp, { title: SPECS.expenses.title, plain: ['ExpenseNumber'], persons: [], lookups: [], idLookups: [] });
  const keyOf = new Map<number, string>();
  numbers.forEach((r) => { if (r.ExpenseNumber) { keyOf.set(r.Id, String(r.ExpenseNumber)); cacheFor(sp).set(r.Id, String(r.ExpenseNumber)); } });

  const lists: Array<{ title: string; spec: IListSpec; own: boolean }> = [{ title: SPECS.expenses.title, spec: { ...keySpec(SPECS.expenses.title), idLookups: [] as string[] }, own: true }];
  CHILD_TITLES.forEach((title) => lists.push({ title, spec: keySpec(title), own: false }));
  for (const l of lists) {
    let rows: IKeyRow[];
    try { rows = await readAll<IKeyRow>(sp, l.spec); } catch { result.missingColumn.push(l.title); continue; }
    for (const r of rows) {
      const wanted = keyOf.get(l.own ? r.Id : (r.ExpenseId || 0));
      if (!wanted || r.ExpenseID === wanted) { continue; }
      if (result.fixed >= max) { return result; }
      try { await sp.web.lists.getByTitle(l.title).items.getById(r.Id).update({ [EXPENSE_KEY_FIELD]: wanted }); result.fixed += 1; } catch { /* leave it for the next run */ }
    }
  }
  return result;
}
