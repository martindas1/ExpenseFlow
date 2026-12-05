import { IApprovalRoutingRule, ICategory, IPerson, IPolicyRule } from '../models/types';
import { ISubmissionInput, planSubmission } from './submission';
import { can } from './permissions';
import { nextApproval } from './approvalPlan';

const person = (id: number): IPerson => ({ id, title: 'User ' + id, email: 'u' + id + '@x.com' });
const meals: ICategory = {
  id: 3, title: 'Meals', code: 'MEA', sortOrder: 1, glCode: '6100', receiptRequiredAbove: 25,
  perExpenseLimit: 100, requiresBusinessPurpose: false, isActive: true
};
const rule = (over: Partial<IApprovalRoutingRule> = {}): IApprovalRoutingRule => ({
  id: 1, title: 'Standard', minAmount: 0, maxAmount: undefined, ruleOrder: 1, isActive: true,
  levels: ['Direct Manager', 'None', 'None'], ...over
});
const policy = (over: Partial<IPolicyRule>): IPolicyRule => ({
  id: 1, title: 'Rule', ruleType: 'Amount Limit', category: undefined, thresholdAmount: undefined, thresholdDays: undefined,
  severity: 'Flag', isActive: true, description: '', ...over
});

const base = (over: Partial<ISubmissionInput> = {}): ISubmissionInput => ({
  expenseId: 7, employee: person(1), merchant: 'Cafe', amount: 20, expenseDate: '2026-03-10', categoryId: 3, notes: '',
  receiptCount: 0, receiptWaived: false, policyOverridden: false,
  categories: [meals], policyRules: [], routingRules: [rule()],
  routing: { employee: person(1), employeeManager: person(2), departmentHead: person(3), financeManagers: [person(4)], administrators: [person(5)] },
  existing: [], today: new Date(2026, 2, 15), ...over
});

describe('planSubmission', () => {
  it('routes a compliant expense to the manager', () => {
    const plan = planSubmission(base());
    expect(plan.resultingStatus).toBe('Awaiting Approval');
    expect(plan.receipt).toBe('Not Required');
    expect(plan.chain[0].approver && plan.chain[0].approver.id).toBe(2);
    expect(plan.refusal).toBeUndefined();
  });

  it('holds for a missing receipt above the category threshold', () => {
    const plan = planSubmission(base({ amount: 60 }));
    expect(plan.receipt).toBe('Missing');
    expect(plan.receiptRequired).toBe(true);
    expect(plan.resultingStatus).toBe('Missing Receipt');
  });

  it('a receipt (or a waiver) lets it route', () => {
    expect(planSubmission(base({ amount: 60, receiptCount: 1 })).resultingStatus).toBe('Awaiting Approval');
    expect(planSubmission(base({ amount: 60, receiptWaived: true })).resultingStatus).toBe('Awaiting Approval');
  });

  it('holds for a policy flag, and an override releases it', () => {
    const rules = [policy({ ruleType: 'Amount Limit', thresholdAmount: 50 })];
    const held = planSubmission(base({ amount: 60, receiptCount: 1, policyRules: rules }));
    expect(held.policy.status).toBe('Flagged');
    expect(held.resultingStatus).toBe('Policy Flag');
    const released = planSubmission(base({ amount: 60, receiptCount: 1, policyRules: rules, policyOverridden: true }));
    expect(released.resultingStatus).toBe('Awaiting Approval');
  });

  it('refuses submission on a Block rule', () => {
    const plan = planSubmission(base({ amount: 60, receiptCount: 1, policyRules: [policy({ thresholdAmount: 50, severity: 'Block' })] }));
    expect(plan.resultingStatus).toBeUndefined();
    expect(plan.refusal).toContain('above the limit');
  });

  it('refuses when no approver can be found instead of skipping the level', () => {
    const noManager = base({ routing: { employee: person(1), employeeManager: undefined, departmentHead: undefined, financeManagers: [], administrators: [] } });
    const plan = planSubmission(noManager);
    expect(plan.resultingStatus).toBeUndefined();
    expect(plan.routingProblem).toContain('Direct Manager');
  });

  it('refuses when the requester is their own manager', () => {
    const self = base({ routing: { employee: person(1), employeeManager: person(1), departmentHead: undefined, financeManagers: [], administrators: [] } });
    expect(planSubmission(self).refusal).toContain('requester');
  });

  it('refuses when no routing rule matches the amount', () => {
    const plan = planSubmission(base({ routingRules: [rule({ minAmount: 100 })] }));
    expect(plan.refusal).toContain('No approval routing rule');
  });

  it('builds a multi-level chain from the matching rule', () => {
    const plan = planSubmission(base({ amount: 600, receiptCount: 1, routingRules: [rule({ levels: ['Direct Manager', 'Finance Manager', 'Administrator'] })] }));
    expect(plan.chain.map((l) => l.approver && l.approver.id)).toEqual([2, 4, 5]);
    expect(plan.resultingStatus).toBe('Awaiting Approval');
  });
});

describe('receipt upload permission', () => {
  const owner = { userId: 1, roles: ['Employee' as const] };
  it('only the owner, and only while the expense is open for receipts', () => {
    expect(can(owner, 'add_receipt', 'expense', { employeeId: 1, status: 'Draft' })).toBe(true);
    expect(can(owner, 'add_receipt', 'expense', { employeeId: 1, status: 'Missing Receipt' })).toBe(true);
    expect(can(owner, 'add_receipt', 'expense', { employeeId: 1, status: 'Approved' })).toBe(false);
    expect(can(owner, 'add_receipt', 'expense', { employeeId: 2, status: 'Draft' })).toBe(false);
  });
});

describe('nextApproval', () => {
  const chain = [
    { level: 1, approverType: 'Direct Manager' as const, approver: person(2) },
    { level: 2, approverType: 'Finance Manager' as const, approver: person(4) },
    { level: 3, approverType: 'Administrator' as const, approver: undefined, problem: 'No Administrator could be found for level 3.' }
  ];
  it('is final on the last level (or when no levels are recorded)', () => {
    expect(nextApproval(2, 2, chain).kind).toBe('final');
    expect(nextApproval(0, 0, chain).kind).toBe('final');
  });
  it('moves to the next level', () => {
    const n = nextApproval(1, 3, chain);
    expect(n.kind === 'next' && n.approver.id).toBe(4);
  });
  it('blocks instead of skipping a level that has a problem or no longer exists', () => {
    expect(nextApproval(2, 3, chain).kind).toBe('blocked');
    expect(nextApproval(3, 5, chain).kind).toBe('blocked');
  });
});

describe('reimbursement permission', () => {
  const fin = { userId: 7, roles: ['Employee' as const, 'Finance' as const] };
  it('Finance may schedule and pay, but never their own expense', () => {
    expect(can(fin, 'schedule', 'reimbursement', { employeeId: 1, status: 'Approved' })).toBe(true);
    expect(can(fin, 'mark_paid', 'reimbursement', { employeeId: 1, status: 'Approved' })).toBe(true);
    expect(can(fin, 'schedule', 'reimbursement', { employeeId: 7, status: 'Approved' })).toBe(false);
    expect(can(fin, 'mark_paid', 'reimbursement', { employeeId: 7, status: 'Approved' })).toBe(false);
  });
  it('an employee or approver cannot pay anything', () => {
    expect(can({ userId: 2, roles: ['Employee' as const, 'Approver' as const] }, 'mark_paid', 'reimbursement', { employeeId: 1, status: 'Approved' })).toBe(false);
  });
  it('AI can never pay', () => {
    expect(can({ userId: 0, roles: ['Finance Manager' as const], actorType: 'AI' as const }, 'mark_paid', 'reimbursement', { employeeId: 1, status: 'Approved' })).toBe(false);
  });
});
