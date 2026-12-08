/* eslint-disable @rushstack/no-new-null -- raw SharePoint REST payloads use null for empty fields */
import { stampExpenseKey } from './expenseKey';
import { SPFI } from '@pnp/sp';
import {
  ExpenseStatus, IAccess, IExpense, IPolicyFlag, PolicyStatus, ReceiptStatus
} from '../models/types';
import { SPECS } from './listSpecs';
import {
  IRawLookup, IRawPerson, bool, chunk, clauseOr, num, readAll, readOne, str, toLookup, toPerson
} from './query';
import { buildVisibilityPlan, isExpenseVisible } from '../core/visibility';
import { ApprovalService } from './ApprovalService';

interface IRawExpense {
  Id: number; Title?: string; ExpenseNumber?: string; Merchant?: string; ExpenseDate?: string | null;
  Amount?: number | null; TaxAmount?: number | null; ExpenseStatus?: string; SubmittedDate?: string | null;
  ApprovedDate?: string | null; ReimbursedDate?: string | null; CurrentLevel?: number | null; TotalLevels?: number | null;
  ReceiptStatus?: string; ReceiptWaiverReason?: string; PolicyStatus?: string; PolicyFlags?: string;
  Notes?: string; ReturnReason?: string; RejectionReason?: string; IsAIAssisted?: boolean; Source?: string;
  Employee?: IRawPerson | null; Manager?: IRawPerson | null; CurrentApprover?: IRawPerson | null;
  ReceiptWaivedBy?: IRawPerson | null; PolicyOverriddenBy?: IRawPerson | null;
  Department?: IRawLookup | null; Category?: IRawLookup | null; CostCenter?: IRawLookup | null;
}

const STATUSES: ReadonlyArray<ExpenseStatus> = [
  'Draft', 'Submitted', 'Awaiting Approval', 'Approved', 'Rejected', 'Reimbursed',
  'Returned for Changes', 'Missing Receipt', 'Policy Flag'
];
const RECEIPTS: ReadonlyArray<ReceiptStatus> = ['Attached', 'Missing', 'Waived', 'Not Required'];
const POLICIES: ReadonlyArray<PolicyStatus> = ['Not Checked', 'Compliant', 'Flagged', 'Overridden'];

function parseFlags(json: string | undefined): IPolicyFlag[] {
  if (!json) { return []; }
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) { return []; }
    return (parsed as Array<{ rule?: string; severity?: string; message?: string }>)
      .filter((f) => !!f && typeof f.rule === 'string')
      .map((f) => ({ rule: String(f.rule), severity: f.severity === 'Block' ? 'Block' as const : 'Flag' as const, message: f.message }));
  } catch {
    return [];
  }
}

export function mapExpense(r: IRawExpense): IExpense {
  return {
    id: r.Id, title: str(r.Title), expenseNumber: str(r.ExpenseNumber),
    employee: toPerson(r.Employee), manager: toPerson(r.Manager), department: toLookup(r.Department),
    category: toLookup(r.Category), costCenter: toLookup(r.CostCenter), merchant: str(r.Merchant),
    expenseDate: r.ExpenseDate || undefined, amount: num(r.Amount), taxAmount: num(r.TaxAmount),
    status: STATUSES.filter((s) => s === r.ExpenseStatus)[0] || 'Draft',
    submittedDate: r.SubmittedDate || undefined, approvedDate: r.ApprovedDate || undefined, reimbursedDate: r.ReimbursedDate || undefined,
    currentApprover: toPerson(r.CurrentApprover), currentLevel: num(r.CurrentLevel), totalLevels: num(r.TotalLevels),
    receiptStatus: RECEIPTS.filter((s) => s === r.ReceiptStatus)[0] || 'Missing',
    receiptWaivedBy: toPerson(r.ReceiptWaivedBy), receiptWaiverReason: str(r.ReceiptWaiverReason),
    policyStatus: POLICIES.filter((s) => s === r.PolicyStatus)[0] || 'Not Checked',
    policyFlags: parseFlags(r.PolicyFlags), policyOverriddenBy: toPerson(r.PolicyOverriddenBy),
    notes: str(r.Notes), returnReason: str(r.ReturnReason), rejectionReason: str(r.RejectionReason),
    isAiAssisted: bool(r.IsAIAssisted), source: str(r.Source)
  };
}

/** Columns the lists do not need (saves bandwidth and joins). */
const LITE_OMIT: ReadonlyArray<string> = [
  'ReceiptWaivedBy', 'PolicyOverriddenBy', 'Notes', 'PolicyFlags', 'ReturnReason', 'RejectionReason', 'ReceiptWaiverReason'
];

export interface IListExpensesOptions {
  /** Extra OData filter, AND-ed with the visibility filter (e.g. "ExpenseStatus eq 'Draft'"). */
  filter?: string;
  /** Skip heavy text columns and the two rarely needed person joins. */
  lite?: boolean;
}

/** Fields a person may edit on their own draft / returned expense. Workflow fields are not here. */
export interface IExpenseDraftFields {
  title?: string; merchant?: string; expenseDate?: string; amount?: number; taxAmount?: number;
  categoryId?: number; costCenterId?: number; departmentId?: number; notes?: string;
  isAiAssisted?: boolean; source?: string;
}

/** Fields only the workflow service writes (after state-machine and permission checks). */
export interface IWorkflowFields {
  status?: ExpenseStatus; expenseNumber?: string; managerId?: number; departmentId?: number;
  submittedDate?: string; approvedDate?: string; reimbursedDate?: string;
  currentApproverId?: number | null; currentLevel?: number; totalLevels?: number;
  receiptStatus?: ReceiptStatus; receiptWaivedById?: number; receiptWaiverReason?: string;
  policyStatus?: PolicyStatus; policyFlags?: IPolicyFlag[]; policyOverriddenById?: number;
  returnReason?: string; rejectionReason?: string;
}

type Payload = Record<string, string | number | boolean | null>;

function draftPayload(f: IExpenseDraftFields): Payload {
  const p: Payload = {};
  if (f.title !== undefined) { p.Title = f.title; }
  if (f.merchant !== undefined) { p.Merchant = f.merchant; }
  if (f.expenseDate !== undefined) { p.ExpenseDate = f.expenseDate; }
  if (f.amount !== undefined) { p.Amount = f.amount; }
  if (f.taxAmount !== undefined) { p.TaxAmount = f.taxAmount; }
  if (f.categoryId !== undefined) { p.CategoryId = f.categoryId; }
  if (f.costCenterId !== undefined) { p.CostCenterId = f.costCenterId; }
  if (f.departmentId !== undefined) { p.DepartmentId = f.departmentId; }
  if (f.notes !== undefined) { p.Notes = f.notes; }
  if (f.isAiAssisted !== undefined) { p.IsAIAssisted = f.isAiAssisted; }
  if (f.source !== undefined) { p.Source = f.source; }
  return p;
}

function workflowPayload(f: IWorkflowFields): Payload {
  const p: Payload = {};
  if (f.status !== undefined) { p.ExpenseStatus = f.status; }
  if (f.expenseNumber !== undefined) { p.ExpenseNumber = f.expenseNumber; }
  if (f.managerId !== undefined) { p.ManagerId = f.managerId; }
  if (f.departmentId !== undefined) { p.DepartmentId = f.departmentId; }
  if (f.submittedDate !== undefined) { p.SubmittedDate = f.submittedDate; }
  if (f.approvedDate !== undefined) { p.ApprovedDate = f.approvedDate; }
  if (f.reimbursedDate !== undefined) { p.ReimbursedDate = f.reimbursedDate; }
  if (f.currentApproverId !== undefined) { p.CurrentApproverId = f.currentApproverId; }
  if (f.currentLevel !== undefined) { p.CurrentLevel = f.currentLevel; }
  if (f.totalLevels !== undefined) { p.TotalLevels = f.totalLevels; }
  if (f.receiptStatus !== undefined) { p.ReceiptStatus = f.receiptStatus; }
  if (f.receiptWaivedById !== undefined) { p.ReceiptWaivedById = f.receiptWaivedById; }
  if (f.receiptWaiverReason !== undefined) { p.ReceiptWaiverReason = f.receiptWaiverReason; }
  if (f.policyStatus !== undefined) { p.PolicyStatus = f.policyStatus; }
  if (f.policyFlags !== undefined) { p.PolicyFlags = JSON.stringify(f.policyFlags); }
  if (f.policyOverriddenById !== undefined) { p.PolicyOverriddenById = f.policyOverriddenById; }
  if (f.returnReason !== undefined) { p.ReturnReason = f.returnReason; }
  if (f.rejectionReason !== undefined) { p.RejectionReason = f.rejectionReason; }
  return p;
}

export class AccessDeniedError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'AccessDeniedError';
    Object.setPrototypeOf(this, AccessDeniedError.prototype);
  }
}

export class ExpenseService {
  public constructor(private sp: SPFI, private approvals: ApprovalService) {}

  /**
   * Every expense this user may see. Access is enforced HERE by the query filters, not in the UI.
   * Several small indexed queries are merged by id (see core/visibility.ts).
   */
  public async listVisible(access: IAccess, opts: IListExpensesOptions = {}): Promise<IExpense[]> {
    const plan = buildVisibilityPlan(access);
    const omit = opts.lite ? LITE_OMIT : [];
    const withExtra = (f?: string): string | undefined => {
      if (f && opts.filter) { return '(' + f + ') and (' + opts.filter + ')'; }
      return f || opts.filter;
    };

    const queries: Array<Promise<IRawExpense[]>> = [];
    if (plan.all) {
      queries.push(readAll<IRawExpense>(this.sp, SPECS.expenses, { filter: opts.filter, orderBy: 'ExpenseDate', ascending: false, omit }));
    } else {
      plan.filters.forEach((f) => {
        queries.push(readAll<IRawExpense>(this.sp, SPECS.expenses, { filter: withExtra(f), orderBy: 'ExpenseDate', ascending: false, omit }));
      });
      if (plan.includeApprovalRows) {
        const ids = await this.approvals.expenseIdsFor(access.userId);
        chunk(ids, 20).forEach((part) => {
          queries.push(readAll<IRawExpense>(this.sp, SPECS.expenses, { filter: withExtra(clauseOr('Id', part)), omit }));
        });
      }
    }

    const seen: { [id: number]: boolean } = {};
    const merged: IExpense[] = [];
    (await Promise.all(queries)).forEach((rows) => rows.forEach((r) => {
      if (!seen[r.Id]) { seen[r.Id] = true; merged.push(mapExpense(r)); }
    }));
    merged.sort((a, b) => (b.expenseDate || '').localeCompare(a.expenseDate || ''));
    return merged;
  }

  /** One expense, only if this user may see it (otherwise undefined). */
  public async getById(access: IAccess, id: number): Promise<IExpense | undefined> {
    const row = await readOne<IRawExpense>(this.sp, SPECS.expenses, id);
    if (!row) { return undefined; }
    const expense = mapExpense(row);
    const approvalIds = access.roles.some((r) => r === 'Approver' || r === 'Finance Manager')
      ? await this.approvals.expenseIdsFor(access.userId) : [];
    return isExpenseVisible(access, expense, approvalIds) ? expense : undefined;
  }

  /**
   * Unchecked: every expense of one employee. Used ONLY by the submit rule checks (duplicate detection
   * must see all of the requester's expenses whoever releases a hold). Never returned to a screen.
   */
  public async listForEmployeeInternal(employeeId: number): Promise<IExpense[]> {
    const rows = await readAll<IRawExpense>(this.sp, SPECS.expenses, { filter: 'EmployeeId eq ' + employeeId, omit: LITE_OMIT });
    return rows.map(mapExpense);
  }

  /** Unchecked read for the workflow service (which has already authorised the caller). */
  public async getByIdInternal(id: number): Promise<IExpense | undefined> {
    const row = await readOne<IRawExpense>(this.sp, SPECS.expenses, id);
    return row ? mapExpense(row) : undefined;
  }

  /** Creates a Draft owned by the current user. */
  public async createDraft(access: IAccess, fields: IExpenseDraftFields): Promise<number> {
    const payload = draftPayload(fields);
    payload.EmployeeId = access.userId;
    payload.ExpenseStatus = 'Draft';
    payload.ReceiptStatus = 'Missing';
    payload.PolicyStatus = 'Not Checked';
    const result = await this.sp.web.lists.getByTitle(SPECS.expenses.title).items.add(payload);
    const created: { Id?: number; id?: number } = result;
    return (created.Id !== undefined ? created.Id : created.id) as number;
  }

  /** Edits an expense's own fields; only the owner, and only while Draft or Returned for Changes. */
  public async updateDraft(access: IAccess, id: number, fields: IExpenseDraftFields): Promise<void> {
    const current = await this.getByIdInternal(id);
    if (!current || !current.employee || current.employee.id !== access.userId) {
      throw new AccessDeniedError('You can only edit your own expenses.');
    }
    if (current.status !== 'Draft' && current.status !== 'Returned for Changes') {
      throw new AccessDeniedError('This expense can no longer be edited (' + current.status + ').');
    }
    await this.sp.web.lists.getByTitle(SPECS.expenses.title).items.getById(id).update(draftPayload(fields));
  }

  /** Deletes the owner's own Draft. */
  public async deleteDraft(access: IAccess, id: number): Promise<void> {
    const current = await this.getByIdInternal(id);
    if (!current || !current.employee || current.employee.id !== access.userId || current.status !== 'Draft') {
      throw new AccessDeniedError('Only your own drafts can be deleted.');
    }
    await this.sp.web.lists.getByTitle(SPECS.expenses.title).items.getById(id).delete();
  }

  /**
   * INTERNAL: used by WorkflowService only, after the state machine and permission checks.
   * Components must go through WorkflowService.
   */
  public async _applyWorkflowFields(id: number, fields: IWorkflowFields): Promise<void> {
    await this.sp.web.lists.getByTitle(SPECS.expenses.title).items.getById(id).update(workflowPayload(fields));
    // The number is assigned at submit: copy it into ExpenseID on this row and on the rows written while it was a draft.
    if (fields.expenseNumber) { await stampExpenseKey(this.sp, id, fields.expenseNumber); }
  }

  /** Resolves what a link carries (a plain id, or an expense number such as EXP-2026-0018) to an id. No access check here: the caller loads it through getById. */
  public async idForKey(token: string): Promise<number | undefined> {
    if (/^\d+$/.test(token)) { return parseInt(token, 10); }
    const rows: Array<{ Id: number }> = await this.sp.web.lists.getByTitle(SPECS.expenses.title).items.select('Id').filter("ExpenseNumber eq '" + token.replace(/'/g, "''") + "'").top(1)();
    return rows.length > 0 ? rows[0].Id : undefined;
  }
}
