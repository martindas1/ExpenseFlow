import { ActorType, ExpenseStatus, HistoryEventType, RoleName } from '../models/types';

export type TransitionName =
  | 'submit' | 'resubmit'
  | 'route' | 'hold_missing_receipt' | 'hold_policy_flag'
  | 'receipt_attached' | 'receipt_waived' | 'policy_overridden'
  | 'approve_level' | 'approve_final' | 'reject' | 'return'
  | 'cancel' | 'mark_paid';

export interface ITransition {
  name: TransitionName;
  from: ReadonlyArray<ExpenseStatus>;
  to: ExpenseStatus;
  /** Roles that may perform it as a person. */
  roles: ReadonlyArray<RoleName>;
  /** true = the app itself performs it as part of a workflow step (ActorType System). */
  system: boolean;
  requiresReason: boolean;
  event: HistoryEventType;
}

const ALL: ReadonlyArray<RoleName> = ['Employee', 'Approver', 'Finance', 'Finance Manager', 'Administrator'];
const OPEN: ReadonlyArray<ExpenseStatus> = [
  'Draft', 'Submitted', 'Awaiting Approval', 'Returned for Changes', 'Missing Receipt', 'Policy Flag'
];

/**
 * Draft -> Submitted -> (routing) Awaiting Approval -> Approved -> Reimbursed.
 * Missing Receipt and Policy Flag hold an expense until resolved, then it returns to Submitted
 * and is checked and routed again.
 */
export const TRANSITIONS: ReadonlyArray<ITransition> = [
  { name: 'submit', from: ['Draft'], to: 'Submitted', roles: ALL, system: false, requiresReason: false, event: 'Submitted' },
  { name: 'resubmit', from: ['Returned for Changes'], to: 'Submitted', roles: ALL, system: false, requiresReason: false, event: 'Submitted' },
  { name: 'route', from: ['Submitted'], to: 'Awaiting Approval', roles: [], system: true, requiresReason: false, event: 'Routed' },
  { name: 'hold_missing_receipt', from: ['Submitted'], to: 'Missing Receipt', roles: [], system: true, requiresReason: false, event: 'Receipt Missing' },
  { name: 'hold_policy_flag', from: ['Submitted'], to: 'Policy Flag', roles: [], system: true, requiresReason: false, event: 'Policy Flagged' },
  { name: 'receipt_attached', from: ['Missing Receipt'], to: 'Submitted', roles: ALL, system: true, requiresReason: false, event: 'Receipt Attached' },
  { name: 'receipt_waived', from: ['Missing Receipt'], to: 'Submitted', roles: ['Finance Manager', 'Administrator'], system: false, requiresReason: true, event: 'Receipt Waived' },
  { name: 'policy_overridden', from: ['Policy Flag'], to: 'Submitted', roles: ['Finance Manager', 'Administrator'], system: false, requiresReason: true, event: 'Policy Overridden' },
  { name: 'approve_level', from: ['Awaiting Approval'], to: 'Awaiting Approval', roles: ['Approver', 'Finance Manager', 'Administrator'], system: false, requiresReason: false, event: 'Approved' },
  { name: 'approve_final', from: ['Awaiting Approval'], to: 'Approved', roles: ['Approver', 'Finance Manager', 'Administrator'], system: false, requiresReason: false, event: 'Approved' },
  { name: 'reject', from: ['Awaiting Approval'], to: 'Rejected', roles: ['Approver', 'Finance Manager', 'Administrator'], system: false, requiresReason: true, event: 'Rejected' },
  { name: 'return', from: ['Awaiting Approval'], to: 'Returned for Changes', roles: ['Approver', 'Finance Manager', 'Administrator'], system: false, requiresReason: true, event: 'Returned' },
  // There is no "Cancelled" status in the list; a cancelled expense ends as Rejected with the reason recorded.
  { name: 'cancel', from: OPEN, to: 'Rejected', roles: ALL, system: false, requiresReason: true, event: 'Status Changed' },
  { name: 'mark_paid', from: ['Approved'], to: 'Reimbursed', roles: ['Finance', 'Finance Manager', 'Administrator'], system: false, requiresReason: false, event: 'Reimbursed' }
];

export class TransitionError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'TransitionError';
    // restore prototype chain (ES5 target)
    Object.setPrototypeOf(this, TransitionError.prototype);
  }
}

export function getTransition(name: TransitionName): ITransition {
  const found = TRANSITIONS.filter((t) => t.name === name)[0];
  if (!found) { throw new TransitionError('Unknown transition: ' + name); }
  return found;
}

export interface ITransitionRequest {
  name: TransitionName;
  from: ExpenseStatus;
  actorType: ActorType;
  actorRoles: ReadonlyArray<RoleName>;
  reason?: string;
}

/** Returns an error message, or undefined when the transition is valid. */
export function validateTransition(req: ITransitionRequest): string | undefined {
  const t = getTransition(req.name);
  // AI can never move an expense. There is no flag, mode or setting that changes this.
  if (req.actorType === 'AI') { return 'AI cannot change the status of an expense.'; }
  if (t.from.indexOf(req.from) < 0) {
    return 'Cannot ' + t.name.replace(/_/g, ' ') + ' an expense that is "' + req.from + '".';
  }
  if (req.actorType === 'System') {
    if (!t.system) { return 'Transition "' + t.name + '" must be performed by a person.'; }
  } else if (!req.actorRoles.some((r) => t.roles.indexOf(r) >= 0)) {
    return 'Your role may not perform "' + t.name.replace(/_/g, ' ') + '".';
  }
  if (t.requiresReason && !(req.reason && req.reason.replace(/\s+/g, '').length > 0)) {
    return 'A reason is required.';
  }
  return undefined;
}

/** Throws TransitionError when invalid; returns the transition otherwise. */
export function assertTransition(req: ITransitionRequest): ITransition {
  const problem = validateTransition(req);
  if (problem) { throw new TransitionError(problem); }
  return getTransition(req.name);
}

/** Which transitions could this status ever take (ignoring who is asking). */
export function transitionsFrom(status: ExpenseStatus): ITransition[] {
  return TRANSITIONS.filter((t) => t.from.indexOf(status) >= 0);
}

/** Pick approve_level vs approve_final from the expense's level counters. */
export function approvalTransitionFor(currentLevel: number, totalLevels: number): TransitionName {
  return currentLevel >= totalLevels ? 'approve_final' : 'approve_level';
}
