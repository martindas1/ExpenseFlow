import { ActorType, IAccess, IExpense, ExpenseStatus } from '../models/types';
import { Action, IActor, IExpenseFacts, Resource, can } from '../core/permissions';
import { ITransition, TransitionName, assertTransition, TransitionError } from '../core/stateMachine';
import { assertAiAllowed } from '../core/aiGuard';
import { ApprovalService } from './ApprovalService';
import { ExpenseService, IWorkflowFields } from './ExpenseService';
import { HistoryService } from './ChildServices';

/** Which permission each transition needs when a person performs it. */
const PERMISSION_FOR: Record<TransitionName, { action: Action; resource: Resource } | undefined> = {
  submit: { action: 'submit', resource: 'expense' },
  resubmit: { action: 'resubmit', resource: 'expense' },
  route: undefined,
  hold_missing_receipt: undefined,
  hold_policy_flag: undefined,
  receipt_attached: { action: 'add_receipt', resource: 'expense' },
  receipt_waived: { action: 'waive_receipt', resource: 'expense' },
  policy_overridden: { action: 'override_policy', resource: 'expense' },
  approve_level: { action: 'approve', resource: 'expense' },
  approve_final: { action: 'approve', resource: 'expense' },
  reject: { action: 'reject', resource: 'expense' },
  return: { action: 'return', resource: 'expense' },
  cancel: { action: 'cancel', resource: 'expense' },
  mark_paid: { action: 'mark_paid', resource: 'reimbursement' }
};

export interface ITransitionArgs {
  expenseId: number;
  name: TransitionName;
  actorType: ActorType;
  /** Required for people; ignored for System. */
  access?: IAccess;
  reason?: string;
  /** Extra workflow fields to write together with the status (routing result, ExpenseNumber...). */
  extra?: IWorkflowFields;
  details?: string;
}

/**
 * The only way an expense changes status. Every call: validates the state machine, checks the
 * permission matrix (including "never your own expense"), writes the fields and writes an
 * Expense History row. AI is refused before anything is read or written.
 */
export class WorkflowService {
  public constructor(private expenses: ExpenseService, private approvals: ApprovalService, private history: HistoryService) {}

  public async transition(args: ITransitionArgs): Promise<IExpense> {
    // 1. AI has no code path here.
    assertAiAllowed(args.actorType, 'change_status');
    if (args.actorType === 'AI') { throw new TransitionError('AI cannot change the status of an expense.'); }

    const expense = await this.expenses.getByIdInternal(args.expenseId);
    if (!expense) { throw new TransitionError('Expense not found.'); }

    const roles = args.access ? args.access.roles : [];
    // 2. State machine: valid from this status, right kind of actor, reason supplied.
    const transition: ITransition = assertTransition({
      name: args.name, from: expense.status, actorType: args.actorType, actorRoles: roles, reason: args.reason
    });

    // 3. Permission matrix with row facts (people only).
    if (args.actorType === 'User') {
      if (!args.access) { throw new TransitionError('A signed-in user is required.'); }
      const needed = PERMISSION_FOR[args.name];
      if (needed) {
        const actor: IActor = { userId: args.access.userId, roles: args.access.roles, actorType: 'User' };
        const facts = await this.factsFor(expense);
        if (!can(actor, needed.action, needed.resource, facts)) {
          throw new TransitionError('You are not allowed to do that on this expense.');
        }
      }
    }

    // 4. Write the new state, then the history row.
    const fields = this.fieldsFor(transition, args);
    await this.expenses._applyWorkflowFields(expense.id, fields);
    await this.history.add({
      expenseId: expense.id, eventType: transition.event, fromStatus: expense.status, toStatus: transition.to,
      actorId: args.actorType === 'User' && args.access ? args.access.userId : undefined, actorType: args.actorType,
      details: args.details || args.reason
    });

    const updated = await this.expenses.getByIdInternal(expense.id);
    return updated || expense;
  }

  private async factsFor(expense: IExpense): Promise<IExpenseFacts> {
    const facts: IExpenseFacts = {
      employeeId: expense.employee ? expense.employee.id : undefined,
      status: expense.status,
      currentApproverId: expense.currentApprover ? expense.currentApprover.id : undefined
    };
    if (expense.status === 'Awaiting Approval') {
      const rows = await this.approvals.forExpense(expense.id);
      const row = rows.filter((r) => r.level === expense.currentLevel && r.status === 'Pending')[0];
      if (row) {
        facts.currentApproval = {
          approverId: row.approver ? row.approver.id : undefined,
          delegatedToId: row.delegatedTo ? row.delegatedTo.id : undefined,
          status: row.status
        };
      }
    }
    return facts;
  }

  private fieldsFor(t: ITransition, args: ITransitionArgs): IWorkflowFields {
    const now = new Date().toISOString();
    const userId = args.access ? args.access.userId : undefined;
    const f: IWorkflowFields = { ...(args.extra || {}), status: t.to as ExpenseStatus };
    switch (t.name) {
      case 'submit': case 'resubmit': if (!f.submittedDate) { f.submittedDate = now; } break;
      case 'approve_final': f.approvedDate = now; f.currentApproverId = null; break;
      case 'reject': f.rejectionReason = args.reason; f.currentApproverId = null; break;
      case 'cancel': f.rejectionReason = 'Cancelled by employee: ' + (args.reason || ''); f.currentApproverId = null; break;
      case 'return': f.returnReason = args.reason; f.currentApproverId = null; break;
      case 'receipt_waived': f.receiptStatus = 'Waived'; f.receiptWaiverReason = args.reason; f.receiptWaivedById = userId; break;
      case 'receipt_attached': f.receiptStatus = 'Attached'; break;
      case 'policy_overridden': f.policyStatus = 'Overridden'; f.policyOverriddenById = userId; break;
      case 'hold_missing_receipt': f.receiptStatus = 'Missing'; break;
      case 'mark_paid': f.reimbursedDate = now; break;
      default: break;
    }
    return f;
  }
}
