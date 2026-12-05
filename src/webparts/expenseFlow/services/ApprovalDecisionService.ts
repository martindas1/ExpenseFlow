import { IAccess, IExpense, IPerson } from '../models/types';
import { matchRoutingRule, buildApprovalChain } from '../core/ruleEngine';
import { nextApproval } from '../core/approvalPlan';
import { TransitionError, approvalTransitionFor } from '../core/stateMachine';
import { ApprovalService } from './ApprovalService';
import { CommentService, NotificationService } from './ChildServices';
import { ExpenseService } from './ExpenseService';
import { SubmissionService } from './SubmissionService';
import { WorkflowService } from './WorkflowService';

export interface IDecisionResult { expense: IExpense; message: string; warnings: string[]; }

export interface IDecisionDeps {
  expenses: ExpenseService;
  approvals: ApprovalService;
  comments: CommentService;
  notifications: NotificationService;
  workflow: WorkflowService;
  submission: SubmissionService;
}

/**
 * Approve / reject / return. The status change itself is WorkflowService's (state machine + permission
 * matrix incl. "never your own expense" + history). This class adds the approval rows and notifications.
 * Everything that can refuse is checked BEFORE the first write.
 */
export class ApprovalDecisionService {
  public constructor(private d: IDecisionDeps) {}

  private who(user: IPerson, rowApproverId: number | undefined): string {
    return rowApproverId !== undefined && rowApproverId !== user.id ? ' (decided by ' + user.title + ')' : '';
  }

  public async approve(access: IAccess, user: IPerson, id: number, comment: string, money: (n: number) => string): Promise<IDecisionResult> {
    const expense = await this.d.expenses.getByIdInternal(id);
    if (!expense || !expense.employee) { throw new TransitionError('Expense not found.'); }
    if (expense.status !== 'Awaiting Approval') { throw new TransitionError('This expense is no longer awaiting approval.'); }

    // Who is next? Read-only, and done first so a blocked route writes nothing.
    let next = nextApproval(expense.currentLevel, expense.totalLevels, []);
    if (expense.currentLevel < expense.totalLevels) {
      const routing = await this.d.submission.loadRoutingData(expense.employee);
      next = nextApproval(expense.currentLevel, expense.totalLevels, buildApprovalChain(matchRoutingRule(routing.rules, expense.amount), routing.context));
    }
    if (next.kind === 'blocked') { throw new TransitionError(next.reason); }

    const row = await this.d.approvals.pendingRow(id, expense.currentLevel);
    const updated = await this.d.workflow.transition({
      expenseId: id, name: approvalTransitionFor(expense.currentLevel, expense.totalLevels), actorType: 'User', access,
      extra: next.kind === 'next' ? { currentApproverId: next.approver.id, currentLevel: next.level } : undefined,
      details: comment || undefined
    });

    const warnings: string[] = [];
    const label = (expense.merchant || expense.title) + ' (' + money(expense.amount) + ')';
    await this.safely(warnings, async () => {
      if (row) { await this.d.approvals.decide(row.id, 'Approved', comment + this.who(user, row.approver ? row.approver.id : undefined)); }
      if (next.kind === 'next') { await this.d.approvals.createPending(id, next.approver.id, next.level, 'Level ' + next.level + ' approval'); }
    }, 'The approval record could not be fully updated.');
    await this.safely(warnings, async () => {
      if (next.kind === 'next') {
        await this.d.notifications.add(next.approver.id, id, 'Approval Required', 'Approval needed', expense.employee!.title + ' submitted ' + label + '.', 'Review');
      } else {
        await this.d.notifications.add(expense.employee!.id, id, 'Expense Approved', 'Expense approved', label + ' was approved and will be reimbursed.', 'View');
      }
    }, 'Some notifications could not be sent.');
    return { expense: updated, warnings, message: next.kind === 'next' ? 'Approved. Sent to ' + next.approver.title + ' for level ' + next.level + '.' : 'Approved.' };
  }

  public async reject(access: IAccess, user: IPerson, id: number, reason: string, money: (n: number) => string): Promise<IDecisionResult> {
    return this.close(access, user, id, 'reject', reason, money);
  }

  public async returnForChanges(access: IAccess, user: IPerson, id: number, reason: string, money: (n: number) => string): Promise<IDecisionResult> {
    return this.close(access, user, id, 'return', reason, money);
  }

  private async close(access: IAccess, user: IPerson, id: number, kind: 'reject' | 'return', reason: string, money: (n: number) => string): Promise<IDecisionResult> {
    const before = await this.d.expenses.getByIdInternal(id);
    const row = before ? await this.d.approvals.pendingRow(id, before.currentLevel) : undefined;
    const updated = await this.d.workflow.transition({ expenseId: id, name: kind, actorType: 'User', access, reason });
    const warnings: string[] = [];
    const label = (updated.merchant || updated.title) + ' (' + money(updated.amount) + ')';
    await this.safely(warnings, async () => {
      if (row) { await this.d.approvals.decide(row.id, kind === 'reject' ? 'Rejected' : 'Returned for Changes', reason + this.who(user, row.approver ? row.approver.id : undefined)); }
      if (kind === 'return') { await this.d.comments.add(id, 'Return Request', reason, false); }
    }, 'The approval record could not be fully updated.');
    await this.safely(warnings, async () => {
      if (updated.employee) {
        await this.d.notifications.add(
          updated.employee.id, id, kind === 'reject' ? 'Expense Rejected' : 'Returned for Changes',
          kind === 'reject' ? 'Expense rejected' : 'Changes requested', label + ': ' + reason, 'View'
        );
      }
    }, 'Some notifications could not be sent.');
    return { expense: updated, warnings, message: kind === 'reject' ? 'Expense rejected.' : 'Returned to the employee for changes.' };
  }

  private async safely(warnings: string[], work: () => Promise<void>, warning: string): Promise<void> {
    try { await work(); } catch { if (warnings.indexOf(warning) < 0) { warnings.push(warning); } }
  }
}
