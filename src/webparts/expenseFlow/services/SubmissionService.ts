import {
  IAccess, IApprovalRoutingRule, IEmployeeProfile, IExpense, IPerson, IReceiptFile
} from '../models/types';
import { IExistingExpense, IRoutingContext, formatExpenseNumber } from '../core/ruleEngine';
import { ISubmissionPlan, planSubmission } from '../core/submission';
import { ApprovalService } from './ApprovalService';
import { AccessDeniedError, ExpenseService, IWorkflowFields } from './ExpenseService';
import { HistoryService, NotificationService, ReceiptService } from './ChildServices';
import {
  ApprovalRoutingService, CategoryService, DepartmentService, EmployeeProfileService, PolicyRuleService
} from './ReferenceServices';
import { RoleService } from './AdminServices';
import { WorkflowService } from './WorkflowService';

/** Thrown BEFORE anything is written: the checks say this expense cannot be submitted. */
export class SubmitRefusedError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'SubmitRefusedError';
    Object.setPrototypeOf(this, SubmitRefusedError.prototype);
  }
}

export interface IRoutingData {
  rules: IApprovalRoutingRule[];
  context: IRoutingContext;
  profile: IEmployeeProfile | undefined;
}

export interface IDraftInput {
  merchant: string;
  /** yyyy-mm-dd, or '' when not chosen yet */
  expenseDate: string;
  amount: number | undefined;
  taxAmount: number | undefined;
  categoryId: number | undefined;
  costCenterId: number | undefined;
  departmentId: number | undefined;
  notes: string;
}

export interface ISubmitResult {
  expense: IExpense;
  plan: ISubmissionPlan;
  /** false when the submit worked but the routing step failed (the expense stays "Submitted"). */
  routed: boolean;
  warnings: string[];
}

export interface ISubmissionDeps {
  expenses: ExpenseService;
  approvals: ApprovalService;
  history: HistoryService;
  notifications: NotificationService;
  receipts: ReceiptService;
  workflow: WorkflowService;
  categories: CategoryService;
  policyRules: PolicyRuleService;
  approvalRouting: ApprovalRoutingService;
  employeeProfiles: EmployeeProfileService;
  departments: DepartmentService;
  roles: RoleService;
}

/** Noon UTC keeps the calendar day the same in every time zone (a plain date can shift by one). */
export function toStoredDate(isoDay: string): string { return isoDay + 'T12:00:00Z'; }

/**
 * Orchestrates the New Expense screen: draft save, receipt upload and the submit sequence.
 * Status changes still go ONLY through WorkflowService (state machine + permission matrix + history).
 */
export class SubmissionService {
  public constructor(private d: ISubmissionDeps) {}

  /** Who would approve, for the live route preview and for submit. */
  public async loadRoutingData(user: IPerson): Promise<IRoutingData> {
    const [rules, profile, departments, financeManagers, administrators] = await Promise.all([
      this.d.approvalRouting.list(true),
      this.d.employeeProfiles.getForUser(user.id),
      this.d.departments.list(false),
      this.d.roles.holdersOf('Finance Manager'),
      this.d.roles.holdersOf('Administrator')
    ]);
    const dept = profile && profile.department ? departments.filter((x) => x.id === profile.department!.id)[0] : undefined;
    return {
      rules, profile,
      context: { employee: user, employeeManager: profile ? profile.manager : undefined, departmentHead: dept ? dept.head : undefined, financeManagers, administrators }
    };
  }

  /** Creates or updates the user's own draft. Returns the expense id. */
  public async saveDraft(access: IAccess, expenseId: number | undefined, input: IDraftInput): Promise<{ id: number; warning?: string }> {
    const fields = {
      title: input.merchant.trim(), merchant: input.merchant.trim(), amount: input.amount === undefined ? 0 : input.amount,
      taxAmount: input.taxAmount === undefined ? 0 : input.taxAmount, notes: input.notes,
      expenseDate: input.expenseDate ? toStoredDate(input.expenseDate) : undefined,
      categoryId: input.categoryId, costCenterId: input.costCenterId, departmentId: input.departmentId
    };
    if (expenseId !== undefined) {
      await this.d.expenses.updateDraft(access, expenseId, fields);
      return { id: expenseId };
    }
    const id = await this.d.expenses.createDraft(access, fields);
    try {
      await this.d.history.add({ expenseId: id, eventType: 'Created', toStatus: 'Draft', actorId: access.userId, actorType: 'User' });
    } catch {
      return { id, warning: 'The draft was saved, but its history entry could not be written.' };
    }
    return { id };
  }

  public async attachReceipt(access: IAccess, expenseId: number, file: File): Promise<IReceiptFile> {
    const saved = await this.d.receipts.upload(access, expenseId, file);
    try {
      await this.d.history.add({ expenseId, eventType: 'Receipt Attached', actorId: access.userId, actorType: 'User', details: file.name });
    } catch { /* the file is linked; the history line is a nice-to-have here */ }
    return saved;
  }

  /** Runs every check for one expense and returns the plan plus what is needed to act on it. */
  private async evaluate(expense: IExpense, employee: IPerson): Promise<{ plan: ISubmissionPlan; routing: IRoutingData }> {
    const [categories, policyRules, routing, receipts, mine] = await Promise.all([
      this.d.categories.list(true), this.d.policyRules.list(true), this.loadRoutingData(employee),
      this.d.receipts.forExpense(expense.id), this.d.expenses.listForEmployeeInternal(employee.id)
    ]);
    const existing: IExistingExpense[] = mine.map((e) => ({
      id: e.id, employeeId: e.employee ? e.employee.id : undefined, merchant: e.merchant, amount: e.amount,
      expenseDate: e.expenseDate, status: e.status
    }));
    const plan = planSubmission({
      expenseId: expense.id, employee, merchant: expense.merchant, amount: expense.amount, expenseDate: expense.expenseDate,
      categoryId: expense.category ? expense.category.id : undefined, notes: expense.notes,
      receiptCount: receipts.length, receiptWaived: expense.receiptStatus === 'Waived', policyOverridden: expense.policyStatus === 'Overridden',
      categories, policyRules, routingRules: routing.rules, routing: routing.context, existing, today: new Date()
    });
    return { plan, routing };
  }

  private extraFor(expense: IExpense, plan: ISubmissionPlan, routing: IRoutingData): IWorkflowFields {
    return {
      expenseNumber: expense.expenseNumber || formatExpenseNumber(new Date().getFullYear(), expense.id),
      managerId: routing.profile && routing.profile.manager ? routing.profile.manager.id : undefined,
      departmentId: expense.department ? undefined : (routing.profile && routing.profile.department ? routing.profile.department.id : undefined),
      receiptStatus: plan.receipt, policyStatus: expense.policyStatus === 'Overridden' ? 'Overridden' : plan.policy.status,
      policyFlags: plan.policy.flags, totalLevels: plan.chain.length
    };
  }

  /**
   * Draft (or Returned for Changes) -> Submitted, then the system step: held (missing receipt /
   * policy flag) or routed to the level-1 approver. Refuses up front (nothing written) when the
   * checks say it cannot go. Only the level-1 approval row is created now; the next level's row is
   * created when level 1 approves.
   */
  public async submit(access: IAccess, user: IPerson, expenseId: number, money: (n: number) => string): Promise<ISubmitResult> {
    const expense = await this.d.expenses.getByIdInternal(expenseId);
    if (!expense || !expense.employee || expense.employee.id !== access.userId) {
      throw new AccessDeniedError('You can only submit your own expenses.');
    }
    const { plan, routing } = await this.evaluate(expense, user);
    if (plan.refusal || !plan.resultingStatus) { throw new SubmitRefusedError(plan.refusal || 'This expense cannot be submitted.'); }

    const name = expense.status === 'Returned for Changes' ? 'resubmit' : 'submit';
    const current = await this.d.workflow.transition({ expenseId, name, actorType: 'User', access, extra: this.extraFor(expense, plan, routing) });
    return this.finish(current, plan, user, money);
  }

  /**
   * After a hold is released (receipt attached, receipt waived, policy overridden) the expense is
   * back at "Submitted": check it again and hold or route it. The requester is the expense's employee,
   * not whoever released the hold.
   */
  public async releaseHold(expenseId: number, money: (n: number) => string): Promise<ISubmitResult> {
    const expense = await this.d.expenses.getByIdInternal(expenseId);
    if (!expense || !expense.employee) { throw new SubmitRefusedError('Expense not found.'); }
    if (expense.status !== 'Submitted') { throw new SubmitRefusedError('Only a submitted expense can be re-checked.'); }
    const { plan, routing } = await this.evaluate(expense, expense.employee);
    if (plan.refusal || !plan.resultingStatus) { throw new SubmitRefusedError(plan.refusal || 'This expense cannot be routed.'); }
    await this.d.expenses._applyWorkflowFields(expenseId, this.extraFor(expense, plan, routing));
    return this.finish(expense, plan, expense.employee, money);
  }

  /** The system step shared by submit and releaseHold. `current` is at status Submitted. */
  private async finish(current: IExpense, plan: ISubmissionPlan, employee: IPerson, money: (n: number) => string): Promise<ISubmitResult> {
    const expenseId = current.id;
    const warnings: string[] = [];
    const label = (current.merchant || current.title) + ' (' + money(current.amount) + ')';

    if (plan.resultingStatus === 'Missing Receipt') {
      current = await this.d.workflow.transition({ expenseId, name: 'hold_missing_receipt', actorType: 'System', details: 'A receipt is required for this amount.' });
      await this.notify(warnings, employee.id, expenseId, 'Missing Receipt', 'Receipt needed', 'Add a receipt for ' + label + ' to continue.', 'Add receipt');
      return { expense: current, plan, routed: false, warnings };
    }
    if (plan.resultingStatus === 'Policy Flag') {
      const why = plan.policy.flags.map((f) => f.rule).join('; ');
      current = await this.d.workflow.transition({ expenseId, name: 'hold_policy_flag', actorType: 'System', details: why });
      await this.notify(warnings, employee.id, expenseId, 'Policy Flag', 'Policy check', label + ' needs a policy review: ' + why + '.', 'View');
      return { expense: current, plan, routed: false, warnings };
    }

    const first = plan.chain[0];
    const approver = first.approver as IPerson;
    const summary = plan.chain.map((l) => 'L' + l.level + ' ' + l.approverType + ': ' + (l.approver ? l.approver.title : '?')).join(' > ');
    let rowId: number | undefined;
    try {
      rowId = await this.d.approvals.createPending(expenseId, approver.id, 1, 'Level 1 approval');
      current = await this.d.workflow.transition({
        expenseId, name: 'route', actorType: 'System', details: summary,
        extra: { currentApproverId: approver.id, currentLevel: 1, totalLevels: plan.chain.length }
      });
    } catch (e) {
      if (rowId !== undefined) { try { await this.d.approvals.deleteRow(rowId); } catch { /* best effort */ } }
      warnings.push('The expense could not be routed to an approver (' + (e instanceof Error ? e.message : 'unknown error') + '). It stays "Submitted".');
      return { expense: current, plan, routed: false, warnings };
    }
    await this.notify(warnings, approver.id, expenseId, 'Approval Required', 'Approval needed', employee.title + ' submitted ' + label + '.', 'Review');
    await this.notify(warnings, employee.id, expenseId, 'Expense Submitted', 'Expense submitted', label + ' was sent to ' + approver.title + ' for approval.', 'View');
    return { expense: current, plan, routed: true, warnings };
  }

  private async notify(
    warnings: string[], recipientId: number, expenseId: number,
    type: 'Approval Required' | 'Expense Submitted' | 'Missing Receipt' | 'Policy Flag', title: string, message: string, action: string
  ): Promise<void> {
    try {
      await this.d.notifications.add(recipientId, expenseId, type, title, message, action);
    } catch {
      if (warnings.indexOf('Some notifications could not be sent.') < 0) { warnings.push('Some notifications could not be sent.'); }
    }
  }
}
