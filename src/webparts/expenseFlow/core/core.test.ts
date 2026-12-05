import {
  ALL_ROLES, IAccess, IApprovalRoutingRule, ICategory, IExpense, IPerson, IPolicyRule, IRoleAssignment, RoleName
} from '../models/types';
import { employeeOnlyAccess, resolveAccess } from './roles';
import { can, canSee, IExpenseFacts } from './permissions';
import {
  TRANSITIONS, TransitionName, TransitionError, assertTransition, validateTransition, approvalTransitionFor
} from './stateMachine';
import {
  buildApprovalChain, checkReceipt, decideSubmitOutcome, evaluatePolicy, formatExpenseNumber, matchRoutingRule
} from './ruleEngine';
import { buildVisibilityPlan, isExpenseVisible } from './visibility';
import {
  ADVISORY_ACTIONS, AiForbiddenError, FORBIDDEN_AI_ACTIONS, NoopAiProvider, assertAiAllowed, isAiAdvisoryAllowed
} from './aiGuard';

const person = (id: number): IPerson => ({ id, title: 'User ' + id, email: 'u' + id + '@x.com' });
const assignment = (user: number, role: RoleName, dept?: number, active: boolean = true): IRoleAssignment =>
  ({ id: 1, note: '', user: person(user), role, departmentId: dept, isActive: active });

const access = (roles: RoleName[], userId: number = 10): IAccess => {
  const scopes: IAccess['scopes'] = {};
  roles.forEach((r) => { scopes[r] = 'all'; });
  return { userId, roles, scopes };
};
const actor = (roles: RoleName[], userId: number = 10): { userId: number; roles: RoleName[] } => ({ userId, roles });

const facts = (over: Partial<IExpenseFacts> = {}): IExpenseFacts =>
  ({ employeeId: 1, status: 'Awaiting Approval', currentApproverId: 10, ...over });

const category = (over: Partial<ICategory> = {}): ICategory => ({
  id: 3, title: 'Meals', code: 'MEA', sortOrder: 1, glCode: '6100', receiptRequiredAbove: 25,
  perExpenseLimit: 100, requiresBusinessPurpose: false, isActive: true, ...over
});

describe('role resolution', () => {
  it('defaults everyone to Employee', () => {
    expect(resolveAccess({ userId: 5, assignments: [], isSiteOwner: false }).roles).toEqual(['Employee']);
  });
  it('unions several active roles and ignores inactive / other users', () => {
    const a = resolveAccess({
      userId: 5, isSiteOwner: false,
      assignments: [assignment(5, 'Approver'), assignment(5, 'Finance'), assignment(5, 'Administrator', undefined, false), assignment(6, 'Finance Manager')]
    });
    expect(a.roles).toEqual(['Employee', 'Approver', 'Finance']);
  });
  it('treats a Site Owner as Administrator', () => {
    expect(resolveAccess({ userId: 5, assignments: [], isSiteOwner: true }).roles).toContain('Administrator');
  });
  it('keeps department scopes', () => {
    const a = resolveAccess({ userId: 5, isSiteOwner: false, assignments: [assignment(5, 'Finance', 2), assignment(5, 'Finance', 4)] });
    expect(a.scopes.Finance).toEqual([2, 4]);
    const b = resolveAccess({ userId: 5, isSiteOwner: false, assignments: [assignment(5, 'Finance', 2), assignment(5, 'Finance')] });
    expect(b.scopes.Finance).toBe('all');
  });
  it('failure fallback is Employee only', () => {
    expect(employeeOnlyAccess(9).roles).toEqual(['Employee']);
  });
});

describe('permission matrix', () => {
  it('employee can edit/submit only own drafts', () => {
    const e = actor(['Employee'], 1);
    expect(can(e, 'edit', 'expense', facts({ status: 'Draft' }))).toBe(true);
    expect(can(e, 'edit', 'expense', facts({ status: 'Approved' }))).toBe(false);
    expect(can(e, 'edit', 'expense', facts({ status: 'Draft', employeeId: 2 }))).toBe(false);
    expect(can(e, 'submit', 'expense', facts({ status: 'Draft' }))).toBe(true);
    expect(can(e, 'resubmit', 'expense', facts({ status: 'Returned for Changes' }))).toBe(true);
    expect(can(e, 'cancel', 'expense', facts({ status: 'Approved' }))).toBe(false);
  });
  it('employee cannot approve', () => {
    expect(can(actor(['Employee']), 'approve', 'expense', facts())).toBe(false);
  });
  it('approver can approve the current level but never their own expense', () => {
    const ap = actor(['Employee', 'Approver'], 10);
    expect(can(ap, 'approve', 'expense', facts())).toBe(true);
    expect(can(ap, 'approve', 'expense', facts({ employeeId: 10 }))).toBe(false);
    expect(can(ap, 'reject', 'expense', facts({ employeeId: 10 }))).toBe(false);
    expect(can(ap, 'approve', 'expense', facts({ currentApproverId: 99 }))).toBe(false);
    expect(can(ap, 'approve', 'expense', facts({ status: 'Submitted' }))).toBe(false);
  });
  it('a delegate can act on the pending row', () => {
    const ap = actor(['Approver'], 10);
    expect(can(ap, 'approve', 'expense', facts({ currentApproverId: 99, currentApproval: { approverId: 99, delegatedToId: 10, status: 'Pending' } }))).toBe(true);
  });
  it('Finance cannot approve but can schedule and pay', () => {
    const f = actor(['Employee', 'Finance']);
    expect(can(f, 'approve', 'expense', facts())).toBe(false);
    expect(can(f, 'schedule', 'reimbursement')).toBe(true);
    expect(can(f, 'mark_paid', 'reimbursement')).toBe(true);
    expect(can(f, 'request_receipt', 'expense', facts())).toBe(true);
    expect(can(f, 'waive_receipt', 'expense', facts({ status: 'Missing Receipt' }))).toBe(false);
  });
  it('only Finance Manager / Administrator waive receipts and override policy, never on own expense', () => {
    const fm = actor(['Finance Manager'], 10);
    expect(can(fm, 'waive_receipt', 'expense', facts({ status: 'Missing Receipt' }))).toBe(true);
    expect(can(fm, 'override_policy', 'expense', facts({ status: 'Policy Flag' }))).toBe(true);
    expect(can(fm, 'waive_receipt', 'expense', facts({ status: 'Missing Receipt', employeeId: 10 }))).toBe(false);
    expect(can(actor(['Approver']), 'waive_receipt', 'expense', facts({ status: 'Missing Receipt' }))).toBe(false);
  });
  it('config actions are Administrator only', () => {
    ALL_ROLES.filter((r) => r !== 'Administrator').forEach((r) => {
      expect(can(actor([r]), 'manage_routing', 'config')).toBe(false);
      expect(can(actor([r]), 'manage_settings', 'config')).toBe(false);
    });
    expect(can(actor(['Administrator']), 'manage_roles', 'config')).toBe(true);
  });
  it('navigation by role', () => {
    expect(canSee(['Employee'], 'nav_approvals')).toBe(false);
    expect(canSee(['Employee', 'Approver'], 'nav_approvals')).toBe(true);
    expect(canSee(['Employee', 'Finance Manager'], 'nav_approvals')).toBe(true);
    expect(canSee(['Employee', 'Finance'], 'nav_approvals')).toBe(false);
    expect(canSee(['Employee', 'Finance'], 'nav_reports')).toBe(true);
    expect(canSee(['Employee', 'Approver'], 'nav_reports')).toBe(false);
    // Settings opens for everyone (My notifications); the admin editors need the manage_* actions.
    expect(canSee(['Employee'], 'nav_settings')).toBe(true);
    expect(can(actor(['Employee', 'Finance Manager']), 'manage_routing', 'config')).toBe(false);
    expect(can(actor(['Employee', 'Administrator']), 'manage_routing', 'config')).toBe(true);
  });
  it('Administrator also cannot approve their own expense', () => {
    expect(can(actor(['Administrator'], 10), 'approve', 'expense', facts({ employeeId: 10 }))).toBe(false);
  });
});

describe('state machine', () => {
  it('walks the happy path', () => {
    expect(assertTransition({ name: 'submit', from: 'Draft', actorType: 'User', actorRoles: ['Employee'] }).to).toBe('Submitted');
    expect(assertTransition({ name: 'route', from: 'Submitted', actorType: 'System', actorRoles: [] }).to).toBe('Awaiting Approval');
    expect(assertTransition({ name: 'approve_final', from: 'Awaiting Approval', actorType: 'User', actorRoles: ['Approver'] }).to).toBe('Approved');
    expect(assertTransition({ name: 'mark_paid', from: 'Approved', actorType: 'User', actorRoles: ['Finance'] }).to).toBe('Reimbursed');
  });
  it('rejects invalid transitions', () => {
    expect(validateTransition({ name: 'approve_final', from: 'Draft', actorType: 'User', actorRoles: ['Approver'] })).toBeDefined();
    expect(validateTransition({ name: 'mark_paid', from: 'Awaiting Approval', actorType: 'User', actorRoles: ['Finance'] })).toBeDefined();
    expect(() => assertTransition({ name: 'submit', from: 'Approved', actorType: 'User', actorRoles: ['Employee'] })).toThrow(TransitionError);
  });
  it('rejects by role', () => {
    expect(validateTransition({ name: 'approve_final', from: 'Awaiting Approval', actorType: 'User', actorRoles: ['Employee', 'Finance'] })).toBeDefined();
    expect(validateTransition({ name: 'receipt_waived', from: 'Missing Receipt', actorType: 'User', actorRoles: ['Approver'], reason: 'ok' })).toBeDefined();
    expect(validateTransition({ name: 'receipt_waived', from: 'Missing Receipt', actorType: 'User', actorRoles: ['Finance Manager'], reason: 'ok' })).toBeUndefined();
  });
  it('requires reasons for reject, return, waive, override, cancel', () => {
    (['reject', 'return'] as TransitionName[]).forEach((name) => {
      expect(validateTransition({ name, from: 'Awaiting Approval', actorType: 'User', actorRoles: ['Approver'], reason: '  ' })).toBe('A reason is required.');
      expect(validateTransition({ name, from: 'Awaiting Approval', actorType: 'User', actorRoles: ['Approver'], reason: 'why' })).toBeUndefined();
    });
    expect(validateTransition({ name: 'cancel', from: 'Draft', actorType: 'User', actorRoles: ['Employee'] })).toBe('A reason is required.');
  });
  it('people cannot run system-only transitions and vice versa', () => {
    expect(validateTransition({ name: 'route', from: 'Submitted', actorType: 'User', actorRoles: ['Administrator'] })).toBeDefined();
    expect(validateTransition({ name: 'approve_final', from: 'Awaiting Approval', actorType: 'System', actorRoles: [] })).toBeDefined();
  });
  it('picks level vs final approval', () => {
    expect(approvalTransitionFor(1, 2)).toBe('approve_level');
    expect(approvalTransitionFor(2, 2)).toBe('approve_final');
  });
  it('Approved expenses can only go to Reimbursed', () => {
    const fromApproved = TRANSITIONS.filter((t) => t.from.indexOf('Approved') >= 0);
    expect(fromApproved.map((t) => t.name)).toEqual(['mark_paid']);
  });
});

describe('routing', () => {
  const rule = (over: Partial<IApprovalRoutingRule>): IApprovalRoutingRule => ({
    id: 1, title: 'R', minAmount: 0, maxAmount: 100, levels: ['Direct Manager', 'None', 'None'], ruleOrder: 1, isActive: true, ...over
  });
  const rules = [
    rule({ id: 1, minAmount: 0, maxAmount: 500, ruleOrder: 1 }),
    rule({ id: 2, minAmount: 500.01, maxAmount: 2000, ruleOrder: 2, levels: ['Direct Manager', 'Finance Manager', 'None'] }),
    rule({ id: 3, minAmount: 2000.01, maxAmount: undefined, ruleOrder: 3, levels: ['Direct Manager', 'Finance Manager', 'Administrator'] }),
    rule({ id: 4, minAmount: 0, maxAmount: undefined, ruleOrder: 0, isActive: false })
  ];
  const ctx = { employee: person(1), employeeManager: person(2), departmentHead: person(3), financeManagers: [person(4)], administrators: [person(5)] };

  it('matches by amount, ignores inactive, blank max = no limit', () => {
    expect(matchRoutingRule(rules, 100)!.id).toBe(1);
    expect(matchRoutingRule(rules, 1000)!.id).toBe(2);
    expect(matchRoutingRule(rules, 99999)!.id).toBe(3);
  });
  it('builds up to three levels and renumbers when None is skipped', () => {
    const chain = buildApprovalChain(matchRoutingRule(rules, 99999), ctx);
    expect(chain.map((l) => l.approver!.id)).toEqual([2, 4, 5]);
    expect(buildApprovalChain(matchRoutingRule(rules, 1000), ctx).length).toBe(2);
  });
  it('reports a problem instead of skipping a level when the approver is the requester or missing', () => {
    const self = buildApprovalChain(matchRoutingRule(rules, 100), { ...ctx, employeeManager: person(1) });
    expect(self[0].problem).toBeDefined();
    const missing = buildApprovalChain(matchRoutingRule(rules, 100), { ...ctx, employeeManager: undefined });
    expect(missing[0].problem).toBeDefined();
    expect(buildApprovalChain(undefined, ctx)[0].problem).toBeDefined();
  });
});

describe('receipt and policy checks', () => {
  it('requires a receipt above the category threshold (0 = always)', () => {
    expect(checkReceipt({ amount: 30, category: category(), receiptCount: 0, waived: false })).toBe('Missing');
    expect(checkReceipt({ amount: 20, category: category(), receiptCount: 0, waived: false })).toBe('Not Required');
    expect(checkReceipt({ amount: 1, category: category({ receiptRequiredAbove: 0 }), receiptCount: 0, waived: false })).toBe('Missing');
    expect(checkReceipt({ amount: 30, category: category(), receiptCount: 1, waived: false })).toBe('Attached');
    expect(checkReceipt({ amount: 30, category: category(), receiptCount: 0, waived: true })).toBe('Waived');
  });

  const base = { employeeId: 1, expenseId: undefined, merchant: 'Cafe', amount: 50, expenseDate: '2026-03-04', categoryId: 3, notes: 'Lunch', receiptCount: 1, receiptWaived: false };
  const policy = (ruleType: IPolicyRule['ruleType'], over: Partial<IPolicyRule> = {}): IPolicyRule => ({
    id: 1, title: ruleType, ruleType, thresholdAmount: undefined, thresholdDays: undefined, severity: 'Flag', isActive: true, description: '', ...over
  });
  const today = new Date(2026, 2, 5);

  it('compliant when nothing triggers', () => {
    const r = evaluatePolicy(base, [policy('Amount Limit')], [category()], [], today);
    expect(r).toEqual({ status: 'Compliant', flags: [], blocked: false });
  });
  it('amount limit falls back to the category limit; Block blocks', () => {
    const r = evaluatePolicy({ ...base, amount: 150 }, [policy('Amount Limit', { severity: 'Block' })], [category()], [], today);
    expect(r.status).toBe('Flagged');
    expect(r.blocked).toBe(true);
  });
  it('weekend spend flags a Saturday (2026-03-07) but not a Wednesday', () => {
    expect(evaluatePolicy({ ...base, expenseDate: '2026-03-07' }, [policy('Weekend Spend')], [category()], [], today).flags.length).toBe(1);
    expect(evaluatePolicy({ ...base, expenseDate: '2026-03-04' }, [policy('Weekend Spend')], [category()], [], today).flags.length).toBe(0);
  });
  it('advance booking flags future-dated expenses', () => {
    expect(evaluatePolicy({ ...base, expenseDate: '2026-03-20' }, [policy('Advance Booking', { thresholdDays: 3 })], [category()], [], today).flags.length).toBe(1);
    expect(evaluatePolicy({ ...base, expenseDate: '2026-03-07' }, [policy('Advance Booking', { thresholdDays: 3 })], [category()], [], today).flags.length).toBe(0);
  });
  it('business purpose uses the category setting', () => {
    const cats = [category({ requiresBusinessPurpose: true })];
    expect(evaluatePolicy({ ...base, notes: ' ' }, [policy('Business Purpose Required')], cats, [], today).flags.length).toBe(1);
    expect(evaluatePolicy({ ...base, notes: 'Client lunch' }, [policy('Business Purpose Required')], cats, [], today).flags.length).toBe(0);
  });
  it('duplicate check: same employee, merchant, amount and date', () => {
    const existing = [{ id: 9, employeeId: 1, merchant: ' cafe ', amount: 50, expenseDate: '2026-03-04', status: 'Submitted' as const }];
    expect(evaluatePolicy(base, [policy('Duplicate Check')], [category()], existing, today).flags.length).toBe(1);
    expect(evaluatePolicy(base, [policy('Duplicate Check')], [category()], [{ ...existing[0], employeeId: 2 }], today).flags.length).toBe(0);
    expect(evaluatePolicy(base, [policy('Duplicate Check')], [category()], [{ ...existing[0], status: 'Rejected' as const }], today).flags.length).toBe(0);
    expect(evaluatePolicy({ ...base, expenseId: 9 }, [policy('Duplicate Check')], [category()], existing, today).flags.length).toBe(0);
  });
  it('ignores inactive rules and rules for other categories', () => {
    expect(evaluatePolicy({ ...base, expenseDate: '2026-03-07' }, [policy('Weekend Spend', { isActive: false })], [category()], [], today).flags.length).toBe(0);
    expect(evaluatePolicy({ ...base, amount: 999 }, [policy('Amount Limit', { thresholdAmount: 10, category: { id: 99, title: 'Other' } })], [category()], [], today).flags.length).toBe(0);
  });
  it('submit outcome: block stops, missing receipt / flag hold, else route', () => {
    const clean = { status: 'Compliant' as const, flags: [], blocked: false };
    const flagged = { status: 'Flagged' as const, flags: [{ rule: 'x', severity: 'Flag' as const }], blocked: false };
    const blocked = { status: 'Flagged' as const, flags: [{ rule: 'x', severity: 'Block' as const, message: 'no' }], blocked: true };
    expect(decideSubmitOutcome('Attached', clean, false)).toEqual({ kind: 'route' });
    expect(decideSubmitOutcome('Missing', clean, false)).toEqual({ kind: 'hold', status: 'Missing Receipt' });
    expect(decideSubmitOutcome('Attached', flagged, false)).toEqual({ kind: 'hold', status: 'Policy Flag' });
    expect(decideSubmitOutcome('Attached', flagged, true)).toEqual({ kind: 'route' });
    expect(decideSubmitOutcome('Attached', blocked, false)).toEqual({ kind: 'blocked', reason: 'no' });
    expect(decideSubmitOutcome('Waived', clean, false)).toEqual({ kind: 'route' });
  });
  it('formats expense numbers', () => {
    expect(formatExpenseNumber(2026, 42)).toBe('EXP-2026-0042');
    expect(formatExpenseNumber(2026, 12345)).toBe('EXP-2026-12345');
  });
});

describe('visibility (query scoping)', () => {
  const expense = (over: Partial<IExpense>): IExpense => ({
    id: 1, title: '', expenseNumber: '', merchant: '', amount: 0, taxAmount: 0, status: 'Draft', currentLevel: 0, totalLevels: 0,
    receiptStatus: 'Missing', receiptWaiverReason: '', policyStatus: 'Not Checked', policyFlags: [], notes: '', returnReason: '',
    rejectionReason: '', isAiAssisted: false, source: '', ...over
  });
  it('employee sees only their own', () => {
    const plan = buildVisibilityPlan(access(['Employee'], 7));
    expect(plan).toEqual({ all: false, filters: ['EmployeeId eq 7'], includeApprovalRows: false });
  });
  it('approver adds reports and approval rows', () => {
    const plan = buildVisibilityPlan(access(['Employee', 'Approver'], 7));
    expect(plan.filters).toEqual(['EmployeeId eq 7', 'ManagerId eq 7', 'CurrentApproverId eq 7']);
    expect(plan.includeApprovalRows).toBe(true);
  });
  it('finance adds only Approved/Reimbursed', () => {
    const plan = buildVisibilityPlan(access(['Employee', 'Finance'], 7));
    expect(plan.filters.length).toBe(2);
    expect(plan.filters[1]).toContain("'Approved'");
    expect(plan.filters[1]).toContain("'Reimbursed'");
    expect(plan.filters[1]).not.toContain('Draft');
  });
  it('finance scoped to a department adds the department filter', () => {
    const a: IAccess = { userId: 7, roles: ['Employee', 'Finance'], scopes: { Employee: 'all', Finance: [2, 3] } };
    const plan = buildVisibilityPlan(a);
    expect(plan.filters.slice(1).map((f) => f.slice(-17))).toEqual(['DepartmentId eq 2', 'DepartmentId eq 3']);
  });
  it('administrator is unrestricted', () => {
    expect(buildVisibilityPlan(access(['Administrator'])).all).toBe(true);
  });
  it('row-level check matches the plan', () => {
    const emp = access(['Employee'], 7);
    expect(isExpenseVisible(emp, expense({ employee: person(7) }), [])).toBe(true);
    expect(isExpenseVisible(emp, expense({ employee: person(8), manager: person(7) }), [])).toBe(false);
    const ap = access(['Employee', 'Approver'], 7);
    expect(isExpenseVisible(ap, expense({ employee: person(8), manager: person(7) }), [])).toBe(true);
    expect(isExpenseVisible(ap, expense({ id: 5, employee: person(8) }), [5])).toBe(true);
    expect(isExpenseVisible(ap, expense({ id: 5, employee: person(8) }), [])).toBe(false);
    const fin = access(['Employee', 'Finance'], 7);
    expect(isExpenseVisible(fin, expense({ employee: person(8), status: 'Approved' }), [])).toBe(true);
    expect(isExpenseVisible(fin, expense({ employee: person(8), status: 'Draft' }), [])).toBe(false);
  });
});

describe('AI guard', () => {
  it('AI can never perform any state transition, for any status or role', () => {
    TRANSITIONS.forEach((t) => {
      t.from.forEach((from) => {
        expect(validateTransition({ name: t.name, from, actorType: 'AI', actorRoles: ['Administrator', 'Finance Manager'], reason: 'x' }))
          .toBe('AI cannot change the status of an expense.');
        expect(() => assertTransition({ name: t.name, from, actorType: 'AI', actorRoles: ['Administrator'], reason: 'x' })).toThrow(TransitionError);
      });
    });
  });
  it('AI is refused every permission, even as Administrator', () => {
    const ai = { userId: 1, roles: ['Administrator', 'Finance Manager', 'Approver'] as RoleName[], actorType: 'AI' as const };
    (['approve', 'reject', 'return', 'waive_receipt', 'override_policy', 'edit', 'submit', 'cancel'] as const).forEach((a) => {
      expect(can(ai, a, 'expense', facts({ employeeId: 2, status: 'Awaiting Approval' }))).toBe(false);
    });
    expect(can(ai, 'schedule', 'reimbursement')).toBe(false);
    expect(can(ai, 'mark_paid', 'reimbursement')).toBe(false);
    expect(can(ai, 'manage_settings', 'config')).toBe(false);
  });
  it('assertAiAllowed throws for every forbidden action and allows advisory ones', () => {
    FORBIDDEN_AI_ACTIONS.forEach((action) => {
      expect(() => assertAiAllowed('AI', action)).toThrow(AiForbiddenError);
    });
    expect(() => assertAiAllowed('AI', 'approve_expense')).toThrow(AiForbiddenError); // unknown = forbidden
    ADVISORY_ACTIONS.forEach((action) => { expect(() => assertAiAllowed('AI', action)).not.toThrow(); });
    expect(() => assertAiAllowed('User', 'approve')).not.toThrow();
  });
  it('advisory use is off by default and honours blocked actions', () => {
    const off = { defaultCurrency: 'USD', receiptMaxMB: 10, aiEnabled: false, aiMode: '', aiBlockedActions: [] };
    expect(isAiAdvisoryAllowed(off, 'suggest_category')).toBe(false);
    expect(isAiAdvisoryAllowed({ ...off, aiEnabled: true }, 'suggest_category')).toBe(true);
    expect(isAiAdvisoryAllowed({ ...off, aiEnabled: true, aiBlockedActions: ['suggest_category'] }, 'suggest_category')).toBe(false);
  });
  it('the no-op provider returns no suggestions', async () => {
    const p = new NoopAiProvider();
    expect(await p.suggestCategory()).toBeUndefined();
    expect(await p.extractReceiptFields()).toBeUndefined();
  });
});
