import {
  IAccess, IApproval, IAiSuggestion, IComment, IExpense, IHistoryEvent, IReceiptFile, IReimbursement
} from '../models/types';
import { canSeeInternalComments } from '../core/visibility';
import { TransitionError } from '../core/stateMachine';
import { ApprovalService } from './ApprovalService';
import { AiSuggestionService } from './AdminServices';
import { AccessDeniedError, ExpenseService } from './ExpenseService';
import { CommentService, HistoryService, ReceiptService, ReimbursementService } from './ChildServices';
import { ISubmitResult, SubmissionService } from './SubmissionService';
import { WorkflowService } from './WorkflowService';

export interface IExpenseDetails {
  expense: IExpense;
  approvals: IApproval[];
  history: IHistoryEvent[];
  comments: IComment[];
  receipts: IReceiptFile[];
  reimbursements: IReimbursement[];
  aiSuggestions: IAiSuggestion[];
}

export interface IActionDeps {
  expenses: ExpenseService;
  approvals: ApprovalService;
  history: HistoryService;
  comments: CommentService;
  receipts: ReceiptService;
  reimbursements: ReimbursementService;
  aiSuggestions: AiSuggestionService;
  workflow: WorkflowService;
  submission: SubmissionService;
}

/**
 * What a person can do from the Expense Details screen. Status changes go through WorkflowService
 * (state machine + permission matrix + history); this class only sequences them.
 */
export class ExpenseActionService {
  public constructor(private d: IActionDeps) {}

  /** Everything the details screen shows. Undefined when the expense does not exist OR this user may not see it. */
  public async loadDetails(access: IAccess, id: number): Promise<IExpenseDetails | undefined> {
    const expense = await this.d.expenses.getById(access, id);
    if (!expense) { return undefined; }
    const includeInternal = canSeeInternalComments(access, expense);
    const [approvals, history, comments, receipts, reimbursements, aiSuggestions] = await Promise.all([
      this.d.approvals.forExpense(id), this.d.history.forExpense(id), this.d.comments.forExpense(id, includeInternal),
      this.d.receipts.forExpense(id), this.d.reimbursements.forExpense(id), this.d.aiSuggestions.forExpense(id)
    ]);
    return { expense, approvals, history, comments, receipts, reimbursements, aiSuggestions };
  }

  /** Cancel ends as Rejected with the reason recorded (there is no Cancelled status in the list). */
  public async cancel(access: IAccess, id: number, reason: string): Promise<IExpense> {
    const updated = await this.d.workflow.transition({ expenseId: id, name: 'cancel', actorType: 'User', access, reason });
    try { await this.d.approvals.cancelPending(id); } catch { /* the queue also filters on expense status */ }
    return updated;
  }

  /** Deletes an own Draft together with its receipt files (moved to the recycle bin). */
  public async deleteDraft(access: IAccess, id: number): Promise<void> {
    const files = await this.d.receipts.forExpense(id);
    for (const f of files) { await this.d.receipts.remove(access, id, f.id); }
    await this.d.expenses.deleteDraft(access, id);
  }

  public async waiveReceipt(access: IAccess, id: number, reason: string, money: (n: number) => string): Promise<ISubmitResult> {
    await this.d.workflow.transition({ expenseId: id, name: 'receipt_waived', actorType: 'User', access, reason });
    return this.d.submission.releaseHold(id, money);
  }

  public async overridePolicy(access: IAccess, id: number, reason: string, money: (n: number) => string): Promise<ISubmitResult> {
    await this.d.workflow.transition({ expenseId: id, name: 'policy_overridden', actorType: 'User', access, reason });
    return this.d.submission.releaseHold(id, money);
  }

  /**
   * Adds a receipt. On a "Missing Receipt" expense this also releases the hold: the expense goes back to
   * Submitted and is checked and routed again. Returns the new result only in that case.
   */
  public async addReceipt(access: IAccess, id: number, file: File, money: (n: number) => string): Promise<ISubmitResult | undefined> {
    const before = await this.d.expenses.getByIdInternal(id);
    if (!before) { throw new AccessDeniedError('Expense not found.'); }
    await this.d.submission.attachReceipt(access, id, file);
    if (before.status !== 'Missing Receipt') { return undefined; }
    await this.d.workflow.transition({ expenseId: id, name: 'receipt_attached', actorType: 'User', access, details: file.name });
    return this.d.submission.releaseHold(id, money);
  }

  public async addComment(access: IAccess, id: number, text: string, internal: boolean): Promise<void> {
    const clean = text.trim();
    if (clean.length === 0) { throw new TransitionError('Write a comment first.'); }
    const expense = await this.d.expenses.getById(access, id);
    if (!expense) { throw new AccessDeniedError('Expense not found.'); }
    const isOwner = !!expense.employee && expense.employee.id === access.userId;
    const makeInternal = internal && canSeeInternalComments(access, expense);
    const type = isOwner && expense.status === 'Returned for Changes' ? 'Employee Response' : 'Comment';
    await this.d.comments.add(id, type, clean, makeInternal);
    try {
      await this.d.history.add({ expenseId: id, eventType: 'Comment Added', actorId: access.userId, actorType: 'User', details: makeInternal ? 'Internal comment' : 'Comment' });
    } catch { /* the comment itself is saved */ }
  }
}
