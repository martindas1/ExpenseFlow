import '../testing/mockPnp';
import { FakeSharePoint } from '../testing/fakeSharePoint';
import { USERS, buildSite } from '../testing/seed';
import { IPerson } from '../models/types';
import { todayIso } from '../utils/expenseForm';
import { saveWithExpenseKey } from './expenseKey';
import { IServices, createServices } from './index';

/**
 * The REAL services run against an in-memory SharePoint (testing/fakeSharePoint.ts). These tests prove the
 * workflows, role rules and queries end to end. They cannot prove how a real tenant behaves (indexes,
 * thresholds, item permissions).
 */
const money = (n: number): string => '$' + n;
const pdf = (): File => new File(['x'], 'receipt.pdf', { type: 'application/pdf' });

async function as(site: FakeSharePoint, userId: number, isSiteOwner: boolean = false): Promise<{
  services: IServices; access: Awaited<ReturnType<IServices['roles']['loadAccess']>>['access']; user: IPerson; notice?: string;
}> {
  site.currentUserId = userId;
  const services = createServices(site.asSpfi());
  const r = await services.roles.loadAccess(isSiteOwner);
  return { services, access: r.access, user: r.user as IPerson, notice: r.notice };
}

async function draft(s: Awaited<ReturnType<typeof as>>, amount: number, categoryId: number, merchant: string = 'Cafe'): Promise<number> {
  const saved = await s.services.submission.saveDraft(s.access, undefined, {
    merchant, expenseDate: todayIso(), amount, taxAmount: 0, categoryId, costCenterId: 1, departmentId: 1, notes: 'Client meeting'
  });
  return saved.id;
}

describe('roles', () => {
  it('resolves union of active roles, ignores switched-off rows, and a site owner is an Administrator', async () => {
    const site = buildSite();
    expect((await as(site, USERS.erin)).access.roles).toEqual(['Employee']);
    expect((await as(site, USERS.mia)).access.roles).toEqual(['Employee', 'Approver']);
    expect((await as(site, USERS.oscar)).access.roles).toEqual(['Employee']); // his Approver row is inactive
    expect((await as(site, USERS.erin, true)).access.roles).toContain('Administrator');
  });

  it('falls back to Employee with a notice when the role list cannot be read, never to a higher role', async () => {
    const site = buildSite();
    delete site.lists['Expense Roles'];
    const s = await as(site, USERS.adam);
    expect(s.access.roles).toEqual(['Employee']);
    expect(s.notice).toBeDefined();
  });
});

describe('who sees which expenses (service-layer filters)', () => {
  const ids = async (site: FakeSharePoint, userId: number): Promise<number[]> => {
    const s = await as(site, userId);
    return (await s.services.expenses.listVisible(s.access, { lite: true })).map((e) => e.id).sort((a, b) => a - b);
  };
  it('employee: own only; approver: reports; finance: approved/reimbursed; admin: all', async () => {
    const site = buildSite();
    expect(await ids(site, USERS.erin)).toEqual([1, 2, 3, 4]);
    expect(await ids(site, USERS.oscar)).toEqual([5, 6]);
    expect(await ids(site, USERS.mia)).toEqual([2, 3, 4, 5, 7]);
    expect(await ids(site, USERS.fiona)).toEqual([3, 4, 8]);
    expect(await ids(site, USERS.adam)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('a guessed id cannot bypass the list filters', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    expect(await erin.services.expenses.getById(erin.access, 6)).toBeUndefined();
    expect(await erin.services.actions.loadDetails(erin.access, 6)).toBeUndefined();
    expect((await erin.services.expenses.getById(erin.access, 2))!.merchant).toBe('Client lunch');
  });

  it('a non-admin never issues an unfiltered Expenses query', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    site.log.length = 0;
    await erin.services.expenses.listVisible(erin.access, { lite: true });
    const queries = site.log.filter((l) => l.indexOf('Expenses: ') === 0);
    expect(queries.length).toBeGreaterThan(0);
    queries.forEach((q) => expect(q).toContain('EmployeeId eq 1'));
  });
});

describe('submit, hold and route', () => {
  it('holds for a missing receipt, then a receipt releases it to the manager', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    const id = await draft(erin, 60, 1);
    const held = await erin.services.submission.submit(erin.access, erin.user, id, money);
    expect(held.expense.status).toBe('Missing Receipt');
    expect(held.expense.expenseNumber).toMatch(/^EXP-\d{4}-\d{4}$/);

    const released = await erin.services.actions.addReceipt(erin.access, id, pdf(), money);
    expect(released!.expense.status).toBe('Awaiting Approval');
    expect(released!.expense.currentApprover!.id).toBe(USERS.mia);

    const approvals = await erin.services.approvals.forExpense(id);
    expect(approvals.map((a) => a.status + ':' + a.level)).toEqual(['Pending:1']);
    const history = (await erin.services.history.forExpense(id)).map((h) => h.eventType);
    ['Created', 'Submitted', 'Receipt Missing', 'Receipt Attached', 'Routed'].forEach((e) => expect(history).toContain(e));
    const mia = await as(site, USERS.mia);
    expect((await mia.services.notifications.forUser(USERS.mia)).some((n) => n.type === 'Approval Required' && n.expenseId === id)).toBe(true);
    expect(site.uploads.length).toBe(1);
  });

  it('refuses before writing when no approver can be found (no skipped level)', async () => {
    const site = buildSite();
    const fiona = await as(site, USERS.fiona);
    site.lists['Employee Profiles'].forEach((p) => { if (p.EmployeeId === USERS.fiona) { p.ManagerId = null; } });
    const id = await draft(fiona, 20, 1);
    await expect(fiona.services.submission.submit(fiona.access, fiona.user, id, money)).rejects.toThrow(/Direct Manager/);
    expect((await fiona.services.expenses.getByIdInternal(id))!.status).toBe('Draft');
  });

  it('refuses a Block policy rule before writing', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    const id = await draft(erin, 9500, 2);
    await erin.services.submission.attachReceipt(erin.access, id, pdf());
    await expect(erin.services.submission.submit(erin.access, erin.user, id, money)).rejects.toThrow(/limit/);
    expect((await erin.services.expenses.getByIdInternal(id))!.status).toBe('Draft');
  });

  it('holds for a policy flag until a Finance Manager overrides it with a reason (never their own)', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    const id = await draft(erin, 1600, 2);
    await erin.services.submission.attachReceipt(erin.access, id, pdf());
    expect((await erin.services.submission.submit(erin.access, erin.user, id, money)).expense.status).toBe('Policy Flag');

    const fiona = await as(site, USERS.fiona);
    await expect(fiona.services.actions.overridePolicy(fiona.access, id, 'ok', money)).rejects.toThrow();
    const frank = await as(site, USERS.frank);
    await expect(frank.services.actions.overridePolicy(frank.access, id, '', money)).rejects.toThrow(/reason/i);
    const result = await frank.services.actions.overridePolicy(frank.access, id, 'Approved exception', money);
    expect(result.expense.status).toBe('Awaiting Approval');
    expect(result.expense.policyStatus).toBe('Overridden');
  });
});

describe('approvals', () => {
  it('a one-level approval makes the expense Approved and tells the employee', async () => {
    const site = buildSite();
    const mia = await as(site, USERS.mia);
    const r = await mia.services.decisions.approve(mia.access, mia.user, 2, 'Looks fine', money);
    expect(r.expense.status).toBe('Approved');
    expect((await mia.services.approvals.forExpense(2))[0].status).toBe('Approved');
    const erin = await as(site, USERS.erin);
    expect((await erin.services.notifications.forUser(USERS.erin)).some((n) => n.type === 'Expense Approved')).toBe(true);
  });

  it('a two-level route moves to the next approver and ends Approved', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    const id = await draft(erin, 600, 2);
    await erin.services.submission.attachReceipt(erin.access, id, pdf());
    const sub = await erin.services.submission.submit(erin.access, erin.user, id, money);
    expect(sub.expense.totalLevels).toBe(2);

    const mia = await as(site, USERS.mia);
    const first = await mia.services.decisions.approve(mia.access, mia.user, id, '', money);
    expect(first.expense.status).toBe('Awaiting Approval');
    expect(first.expense.currentLevel).toBe(2);
    expect(first.expense.currentApprover!.id).toBe(USERS.frank);

    const frank = await as(site, USERS.frank);
    const second = await frank.services.decisions.approve(frank.access, frank.user, id, '', money);
    expect(second.expense.status).toBe('Approved');
    expect((await frank.services.approvals.forExpense(id)).map((a) => a.status)).toEqual(['Approved', 'Approved']);
  });

  it('nobody approves their own expense, and Finance / Employees cannot approve at all', async () => {
    const site = buildSite();
    const mia = await as(site, USERS.mia);
    await expect(mia.services.decisions.approve(mia.access, mia.user, 7, '', money)).rejects.toThrow(/not allowed/i); // her own
    const fiona = await as(site, USERS.fiona);
    await expect(fiona.services.decisions.approve(fiona.access, fiona.user, 2, '', money)).rejects.toThrow();
    const erin = await as(site, USERS.erin);
    await expect(erin.services.decisions.approve(erin.access, erin.user, 2, '', money)).rejects.toThrow();
    expect((await site.find('Expenses', 2))!.ExpenseStatus).toBe('Awaiting Approval');
    expect((await site.find('Expenses', 7))!.ExpenseStatus).toBe('Awaiting Approval');
  });

  it('reject and return need a reason; return lets the employee fix and resubmit', async () => {
    const site = buildSite();
    const mia = await as(site, USERS.mia);
    await expect(mia.services.decisions.reject(mia.access, mia.user, 5, ' ', money)).rejects.toThrow(/reason/i);
    const rejected = await mia.services.decisions.reject(mia.access, mia.user, 5, 'Not business related', money);
    expect(rejected.expense.status).toBe('Rejected');
    expect(rejected.expense.rejectionReason).toBe('Not business related');

    const returned = await mia.services.decisions.returnForChanges(mia.access, mia.user, 2, 'Add the receipt', money);
    expect(returned.expense.status).toBe('Returned for Changes');
    const erin = await as(site, USERS.erin);
    const details = await erin.services.actions.loadDetails(erin.access, 2);
    expect(details!.comments.some((c) => c.commentType === 'Return Request' && c.text === 'Add the receipt')).toBe(true);

    await erin.services.submission.saveDraft(erin.access, 2, {
      merchant: 'Client lunch', expenseDate: todayIso(), amount: 120, taxAmount: 0, categoryId: 1, costCenterId: 1, departmentId: 1, notes: 'Client meeting'
    });
    await erin.services.submission.attachReceipt(erin.access, 2, pdf());
    const again = await erin.services.submission.submit(erin.access, erin.user, 2, money);
    expect(again.expense.status).toBe('Awaiting Approval');
    expect((await erin.services.approvals.forExpense(2)).filter((a) => a.status === 'Pending').length).toBe(1);
  });

  it('cancelling closes the expense and its pending approval', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    await expect(erin.services.actions.cancel(erin.access, 2, '')).rejects.toThrow(/reason/i);
    const closed = await erin.services.actions.cancel(erin.access, 2, 'Changed my mind');
    expect(closed.status).toBe('Rejected');
    expect((await erin.services.approvals.forExpense(2))[0].status).toBe('Cancelled');
  });
});

describe('reimbursements', () => {
  it('Finance schedules and pays; never their own expense; employees have no access', async () => {
    const site = buildSite();
    const fiona = await as(site, USERS.fiona);
    const queue = await fiona.services.payments.loadQueue(fiona.access);
    expect(queue.awaiting.map((e) => e.id)).toEqual([3, 8]);

    const outcomes = await fiona.services.payments.schedule(fiona.access, [3, 8], 'Direct Deposit', '2026-03-20', money);
    expect(outcomes.filter((o) => o.ok).map((o) => o.expenseId)).toEqual([3]);
    expect(outcomes.filter((o) => !o.ok)[0].message).toMatch(/own/);
    const row = (await fiona.services.reimbursements.forExpense(3))[0];
    expect(row.status).toBe('Scheduled');
    expect(row.batchId).toMatch(/^B-\d{8}-\d{6}$/);
    expect((await fiona.services.payments.loadQueue(fiona.access)).awaiting.map((e) => e.id)).toEqual([8]);

    await fiona.services.payments.markPaid(fiona.access, fiona.user, row.id, money);
    expect((await fiona.services.expenses.getByIdInternal(3))!.status).toBe('Reimbursed');
    expect((await fiona.services.reimbursements.forExpense(3))[0].status).toBe('Paid');

    const erin = await as(site, USERS.erin);
    await expect(erin.services.payments.loadQueue(erin.access)).rejects.toThrow(/access/i);
  });

  it('Finance cannot pay an expense that has not been approved, and cannot approve', async () => {
    const site = buildSite();
    const fiona = await as(site, USERS.fiona);
    site.lists.Reimbursements.push({ Id: 1, Title: 'bad', ExpenseId: 2, PayeeId: USERS.erin, Amount: 120, ReimbursementStatus: 'Scheduled' });
    await expect(fiona.services.payments.markPaid(fiona.access, fiona.user, 1, money)).rejects.toThrow();
    expect((await site.find('Expenses', 2))!.ExpenseStatus).toBe('Awaiting Approval');
  });
});

describe('comments', () => {
  it('internal notes are never shown to the requester, and the requester cannot write one', async () => {
    const site = buildSite();
    const mia = await as(site, USERS.mia);
    await mia.services.actions.addComment(mia.access, 2, 'Watch this one', true);
    const erin = await as(site, USERS.erin);
    await erin.services.actions.addComment(erin.access, 2, 'Thanks', true);
    const seenByErin = (await erin.services.actions.loadDetails(erin.access, 2))!.comments;
    expect(seenByErin.map((c) => c.text)).toEqual(['Thanks']);
    expect(seenByErin[0].isInternal).toBe(false);
    const seenByMia = (await mia.services.actions.loadDetails(mia.access, 2))!.comments;
    expect(seenByMia.map((c) => c.text)).toEqual(['Watch this one', 'Thanks']);
  });
});

describe('AI can only advise', () => {
  it('records a pending suggestion and a history line, but cannot change any expense', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    await erin.services.aiSuggestions.record(2, 'suggest_category', { type: 'Category', suggestedValue: 'Meals', confidence: 0.9 });
    expect(site.lists['AI Suggestions'].length).toBe(1);
    expect(site.lists['AI Suggestions'][0].Decision).toBe('Pending');
    expect((await erin.services.history.forExpense(2)).some((h) => h.actorType === 'AI')).toBe(true);

    await expect(erin.services.workflow.transition({ expenseId: 2, name: 'approve_final', actorType: 'AI' })).rejects.toThrow();
    await expect(erin.services.workflow.transition({ expenseId: 3, name: 'mark_paid', actorType: 'AI' })).rejects.toThrow();
    expect((await erin.services.expenses.getByIdInternal(2))!.status).toBe('Awaiting Approval');
    expect((await erin.services.expenses.getByIdInternal(3))!.status).toBe('Approved');
  });
});

describe('administrator editors', () => {
  it('only an Administrator can read or change configuration', async () => {
    const site = buildSite();
    const adam = await as(site, USERS.adam);
    const rows = await adam.services.adminEdit.list(adam.access, 'routing');
    expect(rows.length).toBe(2);
    const first = rows.filter((r) => r.values.Title === 'Small')[0];
    await adam.services.adminEdit.save(adam.access, 'routing', first.id, { ...first.values, MaxAmount: '400' });
    expect(site.find('Approval Routing', first.id)!.MaxAmount).toBe(400);

    const mia = await as(site, USERS.mia);
    await expect(mia.services.adminEdit.list(mia.access, 'routing')).rejects.toThrow(/permission/i);
    await expect(mia.services.adminEdit.save(mia.access, 'policy', undefined, { Title: 'x' })).rejects.toThrow();
  });

  it('validates on the server side too', async () => {
    const site = buildSite();
    const adam = await as(site, USERS.adam);
    const small = (await adam.services.adminEdit.list(adam.access, 'routing'))[0];
    await expect(adam.services.adminEdit.save(adam.access, 'routing', small.id, { ...small.values, MinAmount: '-5' })).rejects.toThrow(/negative/);
    await expect(adam.services.adminEdit.save(adam.access, 'settings', undefined, { Title: 'New', SettingValue: 'x' })).rejects.toThrow(/cannot be added/);
  });

  it('changing AIEnabled is read back by the app settings', async () => {
    const site = buildSite();
    const adam = await as(site, USERS.adam);
    expect((await adam.services.settings.load()).aiEnabled).toBe(false);
    const row = (await adam.services.adminEdit.list(adam.access, 'settings')).filter((r) => r.values.Title === 'AIEnabled')[0];
    await adam.services.adminEdit.save(adam.access, 'settings', row.id, { ...row.values, SettingValue: ' TRUE ' });
    expect((await adam.services.settings.load()).aiEnabled).toBe(true);
  });

  it('roles: assign, no duplicates, and an admin cannot switch off their own Administrator role', async () => {
    const site = buildSite();
    const adam = await as(site, USERS.adam);
    // Directory search: finds people who are not on the site yet, and adding a role puts them on the site.
    site.directory.push({ Title: 'Marcus Newhire', EMail: 'marcus.newhire@example.test' });
    const marcus = await adam.services.roles.searchUsers(adam.access, 'marcus');
    expect(marcus.map((p) => p.title)).toEqual(['Marcus Newhire']);
    expect(marcus[0].id).toBe(0);
    await adam.services.roles.assign(adam.access, marcus[0], 'Approver');
    const onSite = site.users.filter((u) => u.Title === 'Marcus Newhire')[0];
    expect(onSite).toBeDefined();
    expect(site.lists['Expense Roles'].some((r) => r.AssignedUserId === onSite.Id && r.RoleName === 'Approver')).toBe(true);
    await expect(adam.services.roles.assign(adam.access, (await adam.services.roles.searchUsers(adam.access, 'marcus'))[0], 'Approver')).rejects.toThrow(/already/);

    const found = await adam.services.roles.searchUsers(adam.access, 'osc');
    expect(found.map((p) => p.title)).toEqual(['Oscar Other']);
    await adam.services.roles.assign(adam.access, found[0], 'Finance');
    await expect(adam.services.roles.assign(adam.access, found[0], 'Finance')).rejects.toThrow(/already/);
    expect((await as(site, USERS.oscar)).access.roles).toContain('Finance');

    const mine = (await adam.services.roles.listAll()).filter((r) => r.user && r.user.id === USERS.adam)[0];
    await expect(adam.services.roles.setActive(adam.access, mine.id, false)).rejects.toThrow(/own Administrator/);
    const mia = await as(site, USERS.mia);
    await expect(mia.services.roles.searchUsers(mia.access, 'osc')).rejects.toThrow();
  });
});

describe('run automations now', () => {
  it('routes stuck expenses and sends due reminders once', async () => {
    const site = buildSite();
    site.seed('Expense Automations', [{ Title: 'Nudge', RuleType: 'Reminder', TriggerEvent: 'Awaiting Approval', ActionType: 'Notify', DelayHours: 30, RuleOrder: 1, IsActive: true }]);
    site.seed('Expenses', [{
      Id: 9, Title: 'Stuck', Merchant: 'Stuck', ExpenseDate: new Date().toISOString(), Amount: 50, TaxAmount: 0, ExpenseStatus: 'Submitted', CategoryId: 2, EmployeeId: USERS.erin,
      ManagerId: USERS.mia, DepartmentId: 1, ReceiptStatus: 'Not Required', PolicyStatus: 'Compliant', SubmittedDate: new Date().toISOString(), CurrentLevel: 0, TotalLevels: 1
    }]);
    const adam = await as(site, USERS.adam);
    const first = await adam.services.automationRunner.run(adam.access, money);
    expect(first.routed).toBe(1);
    expect((await adam.services.expenses.getByIdInternal(9))!.status).toBe('Awaiting Approval');
    expect(first.remindersSent).toBe(2); // expenses 2 (3 days) and 5 (2 days); expense 7 is under 30 hours
    const second = await adam.services.automationRunner.run(adam.access, money);
    expect(second.remindersSent).toBe(0);

    const mia = await as(site, USERS.mia);
    await expect(mia.services.automationRunner.run(mia.access, money)).rejects.toThrow(/Administrator/);
  });
});

describe('ExpenseID text column = the expense number, on every list', () => {
  const CHILD_LISTS = ['Expense Approvals', 'Expense History', 'Expense Comments', 'Expense Notifications', 'Expense Receipts'];

  it('a draft has no number, so its rows have no ExpenseID yet', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    const id = await draft(erin, 60, 1);
    site.lists['Expense History'].filter((r) => r.ExpenseId === id).forEach((r) => expect(r.ExpenseID).toBeUndefined());
    expect(site.find('Expenses', id)!.ExpenseID).toBeUndefined();
  });

  it('on submit the number is copied to the Expenses row and every child row, including those written as a draft', async () => {
    const site = buildSite();
    const erin = await as(site, USERS.erin);
    const id = await draft(erin, 60, 1);
    await erin.services.actions.addComment(erin.access, id, 'as a draft', false);
    await erin.services.submission.submit(erin.access, erin.user, id, money);
    await erin.services.actions.addReceipt(erin.access, id, pdf(), money);
    await erin.services.actions.addComment(erin.access, id, 'please look', false);
    const number = site.find('Expenses', id)!.ExpenseNumber as string;
    expect(number).toMatch(/^EXP-\d{4}-\d{4}$/);
    expect(site.find('Expenses', id)!.ExpenseID).toBe(number);
    CHILD_LISTS.forEach((title) => {
      const rows = site.lists[title].filter((r) => r.ExpenseId === id);
      expect(rows.length).toBeGreaterThan(0);
      rows.forEach((r) => expect(r.ExpenseID).toBe(number));
    });
    expect(site.lists['Expense History'].filter((r) => r.ExpenseId === id && r.EventType === 'Created').length).toBe(1);
  });

  it('lists without the column still save (the lookup stays the real link)', async () => {
    const site = buildSite();
    site.missingColumns = { Expenses: ['ExpenseID'], 'Expense Approvals': ['ExpenseID'], 'Expense History': ['ExpenseID'], 'Expense Notifications': ['ExpenseID'], 'Expense Receipts': ['ExpenseID'] };
    const erin = await as(site, USERS.erin);
    const id = await draft(erin, 60, 1);
    const held = await erin.services.submission.submit(erin.access, erin.user, id, money);
    expect(held.expense.status).toBe('Missing Receipt');
    const released = await erin.services.actions.addReceipt(erin.access, id, pdf(), money);
    expect(released!.expense.status).toBe('Awaiting Approval');
    const approvals = site.lists['Expense Approvals'].filter((r) => r.ExpenseId === id);
    expect(approvals.length).toBe(1);
    expect(approvals[0].ExpenseID).toBeUndefined();
  });

  it('Run automations corrects older values (numeric ids, empty) to the number, then finds nothing more to fix', async () => {
    const site = buildSite();
    site.lists['Expense Approvals'][0].ExpenseID = String(site.lists['Expense Approvals'][0].ExpenseId); // the old numeric format
    const adam = await as(site, USERS.adam);
    const first = await adam.services.automationRunner.run(adam.access, money);
    expect(first.idsFixed).toBeGreaterThan(0);
    const numberOf = (id: unknown): string => site.find('Expenses', id as number)!.ExpenseNumber as string;
    ['Expense Approvals', 'Expense History', 'Expense Notifications'].forEach((title) => {
      site.lists[title].filter((r) => r.ExpenseId && numberOf(r.ExpenseId)).forEach((r) => expect(r.ExpenseID).toBe(numberOf(r.ExpenseId)));
    });
    expect((await adam.services.automationRunner.run(adam.access, money)).idsFixed).toBe(0);
  });

  it('an unrelated failure is not swallowed', async () => {
    const site = buildSite();
    await expect(saveWithExpenseKey(site.asSpfi(), { A: 1 }, 2, () => Promise.reject(new Error('403 forbidden')))).rejects.toThrow('403');
  });
});
