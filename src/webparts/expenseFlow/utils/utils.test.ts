import { IExpense } from '../models/types';
import { formatMoney, formatRelativeTime, initials } from './format';
import { validateReceiptFile } from './files';
import { hasErrors, parseAmount, todayIso, validateExpenseForm, IExpenseFormValues } from './expenseForm';
import { financeKpis, makeBatchId, monthlySeries, spendBy, weeklyPaid } from './finance';
import { lifecycleSteps } from './lifecycle';
import { awaitingMyDecision } from './queue';
import { canSeeInternalComments } from '../core/visibility';
import { HOME_BUCKETS, bucketOf, headerKpis } from './summaries';

const exp = (over: Partial<IExpense>): IExpense => ({
  id: 1, title: '', expenseNumber: '', merchant: '', amount: 10, taxAmount: 0, status: 'Draft', currentLevel: 0, totalLevels: 0,
  receiptStatus: 'Missing', receiptWaiverReason: '', policyStatus: 'Not Checked', policyFlags: [], notes: '', returnReason: '',
  rejectionReason: '', isAiAssisted: false, source: '', ...over
});

describe('summaries', () => {
  const rows = [
    exp({ id: 1, status: 'Draft', amount: 10 }),
    exp({ id: 2, status: 'Submitted', amount: 20 }),
    exp({ id: 3, status: 'Awaiting Approval', amount: 30 }),
    exp({ id: 4, status: 'Approved', amount: 40 }),
    exp({ id: 5, status: 'Reimbursed', amount: 50 }),
    exp({ id: 6, status: 'Rejected', amount: 60 })
  ];
  it('groups the Home tiles', () => {
    const get = (key: string): { count: number; total: number } => bucketOf(rows, HOME_BUCKETS.filter((b) => b.key === key)[0].statuses);
    expect(get('Draft')).toEqual({ count: 1, total: 10 });
    expect(get('Submitted')).toEqual({ count: 2, total: 50 });
    expect(get('Approved')).toEqual({ count: 1, total: 40 });
    expect(get('Reimbursed')).toEqual({ count: 1, total: 50 });
  });
  it('header KPIs count only what is passed in', () => {
    const now = new Date(2026, 2, 15);
    const visible = [
      exp({ status: 'Awaiting Approval', submittedDate: '2026-03-02T10:00:00Z', amount: 100 }),
      exp({ status: 'Missing Receipt', submittedDate: '2026-02-20T10:00:00Z', amount: 5 }),
      exp({ status: 'Policy Flag', submittedDate: '2026-03-10T10:00:00Z', amount: 1 })
    ];
    expect(headerKpis(visible, now)).toEqual({ awaitingApproval: 1, submittedThisMonth: 101, missingReceipts: 1, policyFlags: 1 });
    expect(headerKpis([], now)).toEqual({ awaitingApproval: 0, submittedThisMonth: 0, missingReceipts: 0, policyFlags: 0 });
  });
});

describe('format', () => {
  it('formats money and survives a bad currency code', () => {
    expect(formatMoney(12.5, 'USD')).toContain('12.50');
    expect(formatMoney(12.5, 'NOT-A-CODE')).toContain('12.50');
  });
  it('relative time', () => {
    const now = new Date('2026-03-10T12:00:00Z');
    expect(formatRelativeTime('2026-03-10T11:59:30Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-03-10T11:15:00Z', now)).toBe('45 min ago');
    expect(formatRelativeTime('2026-03-10T09:00:00Z', now)).toBe('3 h ago');
    expect(formatRelativeTime(undefined, now)).toBe('');
  });
  it('initials', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('Cher')).toBe('C');
    expect(initials('')).toBe('?');
  });
});

describe('receipt file validation', () => {
  it('accepts JPG, PNG, PDF within the limit', () => {
    expect(validateReceiptFile('a.jpg', 'image/jpeg', 1000, 5)).toBeUndefined();
    expect(validateReceiptFile('a.PDF', '', 1000, 5)).toBeUndefined();
  });
  it('rejects other types and oversize files', () => {
    expect(validateReceiptFile('a.exe', 'application/x-msdownload', 10, 5)).toBeDefined();
    expect(validateReceiptFile('a.png', 'image/png', 6 * 1024 * 1024, 5)).toContain('5 MB');
  });
});

describe('expense form', () => {
  const values = (over: Partial<IExpenseFormValues> = {}): IExpenseFormValues => ({
    merchant: 'Cafe', expenseDate: '2026-03-10', amount: '12.50', taxAmount: '', categoryId: 3, costCenterId: undefined, notes: '', ...over
  });
  const cat = { id: 3, title: 'Meals', code: '', sortOrder: 1, glCode: '', receiptRequiredAbove: 25, perExpenseLimit: undefined, requiresBusinessPurpose: true, isActive: true };

  it('parses amounts', () => {
    expect(parseAmount('1,234.567')).toBe(1234.57);
    expect(parseAmount('$12')).toBe(12);
    expect(parseAmount('')).toBeUndefined();
    expect(parseAmount('abc')).toBeUndefined();
  });
  it('a draft only needs a merchant', () => {
    expect(hasErrors(validateExpenseForm(values({ amount: '', expenseDate: '', categoryId: undefined }), 'draft', undefined))).toBe(false);
    expect(validateExpenseForm(values({ merchant: ' ' }), 'draft', undefined).merchant).toBeDefined();
  });
  it('submitting needs amount, date, category and a purpose where the category demands one', () => {
    const e = validateExpenseForm(values({ amount: '', expenseDate: '', categoryId: undefined }), 'submit', undefined);
    expect(Object.keys(e).sort()).toEqual(['amount', 'categoryId', 'expenseDate']);
    expect(validateExpenseForm(values(), 'submit', cat).notes).toBeDefined();
    expect(hasErrors(validateExpenseForm(values({ notes: 'Client lunch' }), 'submit', cat))).toBe(false);
  });
  it('rejects bad numbers and dates', () => {
    expect(validateExpenseForm(values({ amount: '0' }), 'submit', undefined).amount).toBeDefined();
    expect(validateExpenseForm(values({ taxAmount: '20' }), 'draft', undefined).taxAmount).toBeDefined();
    expect(validateExpenseForm(values({ expenseDate: '2026-02-30' }), 'draft', undefined).expenseDate).toBeDefined();
  });
  it('formats today in local time', () => {
    expect(todayIso(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
describe('lifecycle', () => {
  const states = (status: IExpense['status'], level: number = 0, total: number = 0): string[] =>
    lifecycleSteps({ status, currentLevel: level, totalLevels: total }).map((s) => s.key + ':' + s.state);
  it('walks the happy path', () => {
    expect(states('Draft')).toEqual(['draft:current', 'submitted:todo', 'approval:todo', 'approved:todo', 'reimbursed:todo']);
    expect(states('Awaiting Approval', 1, 2)).toEqual(['draft:done', 'submitted:done', 'approval:current', 'approved:todo', 'reimbursed:todo']);
    expect(lifecycleSteps({ status: 'Awaiting Approval', currentLevel: 1, totalLevels: 2 })[2].note).toBe('Level 1 of 2');
    expect(states('Reimbursed').every((s) => s.indexOf(':done') > 0)).toBe(true);
  });
  it('shows holds, returns and rejection with a text note', () => {
    expect(lifecycleSteps({ status: 'Missing Receipt', currentLevel: 0, totalLevels: 0 })[1].note).toContain('receipt');
    expect(lifecycleSteps({ status: 'Returned for Changes', currentLevel: 0, totalLevels: 0 })[0].note).toContain('Returned');
    expect(states('Rejected')).toEqual(['draft:done', 'submitted:done', 'rejected:stopped']);
  });
});

describe('internal comments', () => {
  const e = (employeeId: number): IExpense => exp({ employee: { id: employeeId, title: 'x', email: '' } });
  it('only staff who are not the requester', () => {
    expect(canSeeInternalComments({ userId: 1, roles: ['Employee'], scopes: {} }, e(2))).toBe(false);
    expect(canSeeInternalComments({ userId: 1, roles: ['Employee', 'Approver'], scopes: {} }, e(1))).toBe(false);
    expect(canSeeInternalComments({ userId: 1, roles: ['Employee', 'Approver'], scopes: {} }, e(2))).toBe(true);
  });
});

describe('approval queue', () => {
  const p = (id: number): { id: number; title: string; email: string } => ({ id, title: 'U' + id, email: '' });
  const waiting = (id: number, over: Partial<IExpense> = {}): IExpense =>
    exp({ id, status: 'Awaiting Approval', employee: p(1), currentApprover: p(9), currentLevel: 1, totalLevels: 2, submittedDate: '2026-03-0' + id, ...over });
  it('shows what is waiting for me, oldest first, never my own', () => {
    const list = [waiting(3), waiting(2), waiting(4, { currentApprover: p(5) }), waiting(5, { employee: p(9) }), exp({ id: 6, status: 'Approved', currentApprover: p(9) })];
    expect(awaitingMyDecision(list, [], 9, false).map((e) => e.id)).toEqual([2, 3]);
  });
  it('includes a delegated pending row for the current level only', () => {
    const row = (level: number): { id: number; title: string; expenseId: number; level: number; status: 'Pending'; comments: string } => ({ id: 1, title: '', expenseId: 4, level, status: 'Pending', comments: '' });
    const e = waiting(4, { currentApprover: p(5) });
    expect(awaitingMyDecision([e], [row(1)], 9, false).length).toBe(1);
    expect(awaitingMyDecision([e], [row(2)], 9, false).length).toBe(0);
  });
  it('an administrator sees everything awaiting (but still not their own)', () => {
    expect(awaitingMyDecision([waiting(2, { currentApprover: p(5) }), waiting(3, { employee: p(9) })], [], 9, true).map((e) => e.id)).toEqual([2]);
  });
});

describe('finance aggregates', () => {
  const l = (title: string): { id: number; title: string } => ({ id: 1, title });
  const rows = [
    exp({ id: 1, amount: 100, category: l('Travel'), department: l('Sales'), status: 'Reimbursed', submittedDate: '2026-03-02T10:00:00', approvedDate: '2026-03-03T10:00:00', reimbursedDate: '2026-03-07T10:00:00' }),
    exp({ id: 2, amount: 50, category: l('Meals'), department: l('Sales'), status: 'Approved', submittedDate: '2026-02-10T10:00:00', approvedDate: '2026-02-11T10:00:00' }),
    exp({ id: 3, amount: 25, category: l('Meals'), status: 'Reimbursed', submittedDate: '2026-01-10T10:00:00', approvedDate: '2026-01-12T10:00:00', reimbursedDate: '2026-03-14T10:00:00' })
  ];
  const now = new Date(2026, 2, 15);
  it('sums by category with an Other bucket', () => {
    expect(spendBy(rows, 'category')).toEqual([{ label: 'Travel', value: 100 }, { label: 'Meals', value: 75 }]);
    const three = rows.concat([exp({ id: 4, amount: 10, category: l('Software') })]);
    expect(spendBy(three, 'category', 2)).toEqual([{ label: 'Travel', value: 100 }, { label: 'Other', value: 85 }]);
    expect(spendBy(rows, 'department').map((s) => s.label)).toEqual(['Sales', 'Uncategorised']);
  });
  it('builds the monthly series, oldest first', () => {
    const s = monthlySeries(rows, now, 3);
    expect(s.submitted).toEqual([25, 50, 100]);
    expect(s.reimbursed).toEqual([0, 0, 125]);
  });
  it('builds weekly paid totals ending today', () => {
    const w = weeklyPaid(rows, now, 2);
    expect(w).toEqual([100, 25]); // 2-8 March, then 9-15 March
  });
  it('computes KPIs', () => {
    const k = financeKpis(rows, now);
    expect(k.approvedCount).toBe(1);
    expect(k.approvedTotal).toBe(50);
    expect(k.paidMonthCount).toBe(2);
    expect(k.paidMonthTotal).toBe(125);
    expect(k.avgDaysToPay).toBe(32.5); // (4 days + 61 days) / 2
    expect(financeKpis([], now).avgDaysToPay).toBeUndefined();
  });
  it('makes a batch id', () => { expect(makeBatchId(new Date(2026, 2, 5, 9, 4, 3))).toBe('B-20260305-090403'); });
});
