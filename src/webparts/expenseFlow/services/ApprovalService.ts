/* eslint-disable @rushstack/no-new-null -- raw SharePoint REST payloads use null for empty fields */
import { saveWithExpenseKey } from './expenseKey';
import { SPFI } from '@pnp/sp';
import { ApprovalStatus, IApproval } from '../models/types';
import { SPECS } from './listSpecs';
import { IRawPerson, num, readAll, str, toPerson } from './query';

interface IRawApproval {
  Id: number; Title?: string; ExpenseId?: number | null; ApprovalLevel?: number | null; ApprovalStatus?: string;
  DueDate?: string | null; DecisionDate?: string | null; Comments?: string; Approver?: IRawPerson | null; DelegatedTo?: IRawPerson | null;
}
const STATUSES: ReadonlyArray<ApprovalStatus> = ['Pending', 'Approved', 'Rejected', 'Returned for Changes', 'Delegated', 'Cancelled'];

function map(r: IRawApproval): IApproval {
  return {
    id: r.Id, title: str(r.Title), expenseId: r.ExpenseId || undefined, approver: toPerson(r.Approver), level: num(r.ApprovalLevel),
    status: STATUSES.filter((s) => s === r.ApprovalStatus)[0] || 'Pending', delegatedTo: toPerson(r.DelegatedTo),
    dueDate: r.DueDate || undefined, decisionDate: r.DecisionDate || undefined, comments: str(r.Comments)
  };
}

export class ApprovalService {
  public constructor(private sp: SPFI) {}

  /** Approval rows of one expense (Expense is indexed). */
  public async forExpense(expenseId: number): Promise<IApproval[]> {
    const rows = await readAll<IRawApproval>(this.sp, SPECS.approvals, { filter: 'ExpenseId eq ' + expenseId, orderBy: 'ApprovalLevel' });
    return rows.map(map);
  }

  /** Pending rows assigned (or delegated) to this user (Approver is indexed). */
  public async pendingFor(userId: number): Promise<IApproval[]> {
    const [direct, delegated] = await Promise.all([
      readAll<IRawApproval>(this.sp, SPECS.approvals, { filter: "ApproverId eq " + userId + " and ApprovalStatus eq 'Pending'" }),
      readAll<IRawApproval>(this.sp, SPECS.approvals, { filter: "DelegatedToId eq " + userId + " and ApprovalStatus eq 'Pending'" })
    ]);
    const seen: { [id: number]: boolean } = {};
    return direct.concat(delegated).filter((r) => (seen[r.Id] ? false : (seen[r.Id] = true))).map(map);
  }

  /** Creates the Pending row for one approval level (used when an expense is routed). */
  public async createPending(expenseId: number, approverId: number, level: number, title: string): Promise<number> {
    const list = this.sp.web.lists.getByTitle(SPECS.approvals.title);
    const result = await saveWithExpenseKey(this.sp, 
      { Title: title, ExpenseId: expenseId, ApproverId: approverId, ApprovalLevel: level, ApprovalStatus: 'Pending' }, expenseId, (d) => list.items.add(d)
    );
    const created: { Id?: number; id?: number } = result;
    return (created.Id !== undefined ? created.Id : created.id) as number;
  }

  /** Records a decision on one approval row. */
  public async decide(rowId: number, status: ApprovalStatus, comments: string): Promise<void> {
    await this.sp.web.lists.getByTitle(SPECS.approvals.title).items.getById(rowId).update({
      ApprovalStatus: status, DecisionDate: new Date().toISOString(), Comments: comments
    });
  }

  /** The Pending row of one level of one expense, if any. */
  public async pendingRow(expenseId: number, level: number): Promise<IApproval | undefined> {
    return (await this.forExpense(expenseId)).filter((r) => r.level === level && r.status === 'Pending')[0];
  }

  /** Marks every Pending row of an expense as Cancelled (the expense was cancelled or deleted). */
  public async cancelPending(expenseId: number): Promise<void> {
    const rows = await readAll<IRawApproval>(this.sp, SPECS.approvals, {
      filter: "ExpenseId eq " + expenseId + " and ApprovalStatus eq 'Pending'", omit: ['Approver', 'DelegatedTo', 'Comments']
    });
    for (const r of rows) {
      await this.sp.web.lists.getByTitle(SPECS.approvals.title).items.getById(r.Id).update({ ApprovalStatus: 'Cancelled', DecisionDate: new Date().toISOString() });
    }
  }

  /** Removes a row again (rollback when routing could not be completed). */
  public async deleteRow(id: number): Promise<void> {
    await this.sp.web.lists.getByTitle(SPECS.approvals.title).items.getById(id).delete();
  }

  /** Ids of expenses that have any approval row for this user (reachable through "my approvals"). */
  public async expenseIdsFor(userId: number): Promise<number[]> {
    const [direct, delegated] = await Promise.all([
      readAll<IRawApproval>(this.sp, SPECS.approvals, { filter: 'ApproverId eq ' + userId, omit: ['Approver', 'DelegatedTo', 'Comments', 'Title'] }),
      readAll<IRawApproval>(this.sp, SPECS.approvals, { filter: 'DelegatedToId eq ' + userId, omit: ['Approver', 'DelegatedTo', 'Comments', 'Title'] })
    ]);
    const ids: number[] = [];
    direct.concat(delegated).forEach((r) => { if (r.ExpenseId && ids.indexOf(r.ExpenseId) < 0) { ids.push(r.ExpenseId); } });
    return ids;
  }
}
