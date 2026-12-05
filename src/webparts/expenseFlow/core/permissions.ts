import { ActorType, ApprovalStatus, ExpenseStatus, RoleName } from '../models/types';

export type Resource = 'expense' | 'reimbursement' | 'dashboard' | 'config' | 'navigation';

export type Action =
  // expense
  | 'create' | 'edit' | 'delete' | 'submit' | 'resubmit' | 'respond' | 'cancel'
  | 'approve' | 'reject' | 'return' | 'add_receipt' | 'request_receipt'
  | 'waive_receipt' | 'override_policy' | 'approve_second_level'
  // reimbursement
  | 'schedule' | 'mark_paid'
  // dashboard
  | 'view_finance' | 'view_full'
  // config
  | 'manage_routing' | 'manage_policy' | 'manage_categories' | 'manage_cost_centers'
  | 'manage_roles' | 'manage_automations' | 'manage_settings' | 'run_automations'
  // navigation
  | 'nav_approvals' | 'nav_reports' | 'nav_settings';

type Matrix = Record<RoleName, Partial<Record<Resource, ReadonlyArray<Action>>>>;

const EMPLOYEE_EXPENSE: ReadonlyArray<Action> = [
  'create', 'edit', 'delete', 'submit', 'resubmit', 'respond', 'cancel', 'add_receipt'
];
const APPROVER_EXPENSE: ReadonlyArray<Action> = EMPLOYEE_EXPENSE.concat(['approve', 'reject', 'return']);
const FINANCE_EXPENSE: ReadonlyArray<Action> = EMPLOYEE_EXPENSE.concat(['request_receipt']);
const FINANCE_MANAGER_EXPENSE: ReadonlyArray<Action> = FINANCE_EXPENSE.concat([
  'approve', 'reject', 'return', 'approve_second_level', 'waive_receipt', 'override_policy'
]);

/**
 * THE permission matrix. One place, typed. Row-level conditions (own expense,
 * approver of this level, status) are applied on top in can().
 * Finance deliberately has no approve/reject/return.
 */
export const PERMISSIONS: Matrix = {
  // Everyone can open Settings (My notifications); the admin tabs are guarded by the manage_* actions.
  Employee: { expense: EMPLOYEE_EXPENSE, navigation: ['nav_settings'] },
  Approver: { expense: APPROVER_EXPENSE, navigation: ['nav_approvals'] },
  Finance: {
    expense: FINANCE_EXPENSE,
    reimbursement: ['schedule', 'mark_paid'],
    dashboard: ['view_finance'],
    navigation: ['nav_reports']
  },
  'Finance Manager': {
    expense: FINANCE_MANAGER_EXPENSE,
    reimbursement: ['schedule', 'mark_paid'],
    dashboard: ['view_finance', 'view_full'],
    navigation: ['nav_approvals', 'nav_reports']
  },
  Administrator: {
    expense: FINANCE_MANAGER_EXPENSE,
    reimbursement: ['schedule', 'mark_paid'],
    dashboard: ['view_finance', 'view_full'],
    config: [
      'manage_routing', 'manage_policy', 'manage_categories', 'manage_cost_centers',
      'manage_roles', 'manage_automations', 'manage_settings', 'run_automations'
    ],
    navigation: ['nav_approvals', 'nav_reports', 'nav_settings']
  }
};

/** Row-level facts about an expense, supplied by the caller when the action needs them. */
export interface IExpenseFacts {
  employeeId: number | undefined;
  status: ExpenseStatus;
  currentApproverId?: number;
  /** Approval row for the current level, if known. */
  currentApproval?: { approverId?: number; delegatedToId?: number; status: ApprovalStatus };
}

export interface IActor {
  userId: number;
  roles: ReadonlyArray<RoleName>;
  actorType?: ActorType; // default 'User'
}

/** Pure role-level check without row conditions. */
export function roleAllows(roles: ReadonlyArray<RoleName>, resource: Resource, action: Action): boolean {
  return roles.some((role) => {
    const actions = PERMISSIONS[role][resource];
    return !!actions && actions.indexOf(action) >= 0;
  });
}

const OWN_ONLY: ReadonlyArray<Action> = ['edit', 'delete', 'submit', 'resubmit', 'respond', 'cancel', 'add_receipt'];
const OWN_EDITABLE_STATUS: Partial<Record<Action, ReadonlyArray<ExpenseStatus>>> = {
  edit: ['Draft', 'Returned for Changes'],
  delete: ['Draft'],
  submit: ['Draft'],
  resubmit: ['Returned for Changes'],
  respond: ['Returned for Changes'],
  add_receipt: ['Draft', 'Returned for Changes', 'Missing Receipt'],
  cancel: ['Draft', 'Submitted', 'Awaiting Approval', 'Returned for Changes', 'Missing Receipt', 'Policy Flag']
};

/**
 * can(action, resource): the single question every screen and service asks.
 * - AI actors can never do anything that changes an expense. No exceptions.
 * - Approval actions: never on your own expense; only on an expense awaiting approval,
 *   and only by the current approver (or their delegate), or an Administrator.
 */
export function can(actor: IActor, action: Action, resource: Resource, expense?: IExpenseFacts): boolean {
  if (actor.actorType === 'AI') { return false; }
  if (!roleAllows(actor.roles, resource, action)) { return false; }
  // Paying: nobody schedules or pays out an expense that is their own (conflict of interest).
  if (resource === 'reimbursement') {
    return !(expense && expense.employeeId === actor.userId && (action === 'schedule' || action === 'mark_paid'));
  }
  if (resource !== 'expense') { return true; }

  const isOwn = !!expense && expense.employeeId === actor.userId;

  if (action === 'approve' || action === 'reject' || action === 'return' || action === 'approve_second_level') {
    if (!expense || isOwn) { return false; } // an approver can NEVER act on their own expense
    if (expense.status !== 'Awaiting Approval') { return false; }
    const isAdmin = actor.roles.indexOf('Administrator') >= 0;
    const row = expense.currentApproval;
    const isCurrent = expense.currentApproverId === actor.userId
      || (!!row && row.status === 'Pending' && (row.approverId === actor.userId || row.delegatedToId === actor.userId));
    return isCurrent || isAdmin;
  }

  if (action === 'waive_receipt') {
    return !!expense && !isOwn && expense.status === 'Missing Receipt';
  }
  if (action === 'override_policy') {
    return !!expense && !isOwn && expense.status === 'Policy Flag';
  }

  if (OWN_ONLY.indexOf(action) >= 0) {
    if (!expense) { return true; } // creation-time checks without a row
    if (!isOwn) { return false; }
    const allowed = OWN_EDITABLE_STATUS[action];
    return !allowed || allowed.indexOf(expense.status) >= 0;
  }

  return true;
}

/** Navigation convenience used by the shell. */
export function canSee(roles: ReadonlyArray<RoleName>, nav: 'nav_approvals' | 'nav_reports' | 'nav_settings'): boolean {
  return roleAllows(roles, 'navigation', nav);
}
