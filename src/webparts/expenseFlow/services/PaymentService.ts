import { IAccess, IExpense, IPerson, IReimbursement, PaymentMethod } from '../models/types';
import { can } from '../core/permissions';
import { TransitionError } from '../core/stateMachine';
import { makeBatchId } from '../utils/finance';
import { AccessDeniedError, ExpenseService } from './ExpenseService';
import { HistoryService, NotificationService, ReimbursementService } from './ChildServices';
import { toStoredDate } from './SubmissionService';
import { WorkflowService } from './WorkflowService';

export interface IPaymentQueue {
  /** Approved expenses with no live reimbursement yet. */
  awaiting: IExpense[];
  /** Scheduled, Processing and Failed rows, plus the most recent Paid ones. */
  reimbursements: IReimbursement[];
}

export interface IScheduleOutcome { expenseId: number; ok: boolean; message?: string; }

export interface IPaymentDeps {
  expenses: ExpenseService;
  reimbursements: ReimbursementService;
  history: HistoryService;
  notifications: NotificationService;
  workflow: WorkflowService;
}

const RECENT_PAID = 100;

/**
 * Finance scheduling and payment. Every method checks the reimbursement permission for the specific
 * expense (so nobody pays their own), and "paid" moves the expense through WorkflowService
 * (Approved -> Reimbursed). Nothing here is reachable by AI.
 */
export class PaymentService {
  public constructor(private d: IPaymentDeps) {}

  private mayPay(access: IAccess, action: 'schedule' | 'mark_paid', expense?: IExpense): boolean {
    return can({ userId: access.userId, roles: access.roles }, action, 'reimbursement',
      expense ? { employeeId: expense.employee ? expense.employee.id : undefined, status: expense.status } : undefined);
  }

  public async loadQueue(access: IAccess): Promise<IPaymentQueue> {
    if (!this.mayPay(access, 'schedule')) { throw new AccessDeniedError('You do not have access to reimbursements.'); }
    const [approved, scheduled, processing, failed, paid] = await Promise.all([
      this.d.expenses.listVisible(access, { lite: true, filter: "ExpenseStatus eq 'Approved'" }),
      this.d.reimbursements.listByStatus('Scheduled'), this.d.reimbursements.listByStatus('Processing'),
      this.d.reimbursements.listByStatus('Failed'), this.d.reimbursements.listByStatus('Paid')
    ]);
    const live: { [expenseId: number]: boolean } = {};
    scheduled.concat(processing).forEach((r) => { if (r.expenseId) { live[r.expenseId] = true; } });
    const recentPaid = paid.sort((a, b) => (b.paidDate || '').localeCompare(a.paidDate || '')).slice(0, RECENT_PAID);
    return {
      awaiting: approved.filter((e) => !live[e.id]).sort((a, b) => (a.approvedDate || '').localeCompare(b.approvedDate || '')),
      reimbursements: scheduled.concat(processing, failed, recentPaid)
    };
  }

  /** Schedules each expense on its own; one failing does not stop the others, and each outcome is reported. */
  public async schedule(
    access: IAccess, expenseIds: ReadonlyArray<number>, method: PaymentMethod, scheduledDay: string, money: (n: number) => string
  ): Promise<IScheduleOutcome[]> {
    if (!this.mayPay(access, 'schedule')) { throw new AccessDeniedError('You cannot schedule reimbursements.'); }
    const batchId = makeBatchId(new Date());
    const outcomes: IScheduleOutcome[] = [];
    for (const id of expenseIds) {
      try {
        const e = await this.d.expenses.getByIdInternal(id);
        if (!e || !e.employee) { throw new TransitionError('Expense not found.'); }
        if (e.status !== 'Approved') { throw new TransitionError('Only approved expenses can be scheduled (this one is ' + e.status + ').'); }
        if (!this.mayPay(access, 'schedule', e)) { throw new AccessDeniedError('You cannot schedule your own expense.'); }
        const existing = (await this.d.reimbursements.forExpense(id)).filter((r) => r.status === 'Scheduled' || r.status === 'Processing' || r.status === 'Paid');
        if (existing.length > 0) { throw new TransitionError('Already scheduled.'); }

        await this.d.reimbursements.create({
          title: 'Reimbursement ' + (e.expenseNumber || '#' + e.id), expenseId: id, payeeId: e.employee.id, amount: e.amount,
          method, scheduledDate: toStoredDate(scheduledDay), batchId
        });
        const warnings: string[] = [];
        try {
          await this.d.history.add({ expenseId: id, eventType: 'Reimbursement Scheduled', actorId: access.userId, actorType: 'User', details: method + ', ' + scheduledDay + ', ' + batchId });
          await this.d.notifications.add(e.employee.id, id, 'Reimbursement Scheduled', 'Reimbursement scheduled', money(e.amount) + ' will be paid by ' + method + ' on ' + scheduledDay + '.', 'View');
        } catch { warnings.push('history or notification failed'); }
        outcomes.push({ expenseId: id, ok: true, message: warnings[0] });
      } catch (err) {
        outcomes.push({ expenseId: id, ok: false, message: err instanceof Error ? err.message : 'Could not schedule.' });
      }
    }
    return outcomes;
  }

  /** Marks a scheduled reimbursement paid and moves the expense to Reimbursed. */
  public async markPaid(access: IAccess, user: IPerson, reimbursementId: number, money: (n: number) => string): Promise<{ warnings: string[] }> {
    const row = await this.d.reimbursements.getById(reimbursementId);
    if (!row || !row.expenseId) { throw new TransitionError('Reimbursement not found.'); }
    if (row.status !== 'Scheduled' && row.status !== 'Processing') { throw new TransitionError('Only scheduled payments can be marked paid (this one is ' + row.status + ').'); }
    // WorkflowService checks the permission matrix with the expense row, so paying your own expense is refused there too.
    const expense = await this.d.workflow.transition({ expenseId: row.expenseId, name: 'mark_paid', actorType: 'User', access, details: 'Reimbursement ' + (row.batchId || '#' + row.id) });
    const warnings: string[] = [];
    try {
      await this.d.reimbursements.setStatus(row.id, 'Paid', { paidDate: new Date().toISOString(), processedById: user.id });
    } catch { warnings.push('The expense is Reimbursed, but the reimbursement row could not be updated to Paid.'); }
    try {
      if (expense.employee) {
        await this.d.notifications.add(expense.employee.id, expense.id, 'Reimbursed', 'Reimbursement paid', money(row.amount) + ' has been paid.', 'View');
      }
    } catch { warnings.push('The notification could not be sent.'); }
    return { warnings };
  }

  /** Cancels a scheduled payment; the expense stays Approved and returns to the waiting list. */
  public async cancelSchedule(access: IAccess, reimbursementId: number, reason: string): Promise<void> {
    if (!this.mayPay(access, 'schedule')) { throw new AccessDeniedError('You cannot change reimbursements.'); }
    if (reason.replace(/\s+/g, '').length === 0) { throw new TransitionError('A reason is required.'); }
    const row = await this.d.reimbursements.getById(reimbursementId);
    if (!row || !row.expenseId) { throw new TransitionError('Reimbursement not found.'); }
    if (row.status !== 'Scheduled') { throw new TransitionError('Only a scheduled payment can be cancelled.'); }
    await this.d.reimbursements.setStatus(row.id, 'Cancelled');
    try {
      await this.d.history.add({ expenseId: row.expenseId, eventType: 'Status Changed', actorId: access.userId, actorType: 'User', details: 'Scheduled payment cancelled: ' + reason });
    } catch { /* the cancellation itself is saved */ }
  }
}
