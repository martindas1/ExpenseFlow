/* eslint-disable @rushstack/no-new-null -- raw SharePoint REST payloads use null for empty fields */
import { saveWithExpenseKey } from './expenseKey';
import { SPFI } from '@pnp/sp';
import '@pnp/sp/folders';
import '@pnp/sp/files';
import {
  ActorType, CommentType, IAccess, HistoryEventType, IComment, IHistoryEvent, ILineItem, INotification,
  IReceiptFile, IReimbursement, NotificationType, PaymentMethod, ReimbursementStatus, DocumentType
} from '../models/types';
import { SPECS } from './listSpecs';
import { can } from '../core/permissions';
import { AccessDeniedError, ExpenseService } from './ExpenseService';
import { IRawPerson, bool, num, readAll, str, toPerson } from './query';

/** Child lists of an expense. Expense is indexed in all of them: always filter by ExpenseId. */

interface IRawLine { Id: number; Title?: string; ExpenseId?: number | null; Quantity?: number | null; UnitPrice?: number | null; LineTotal?: number | null; }
export class LineItemService {
  public constructor(private sp: SPFI) {}
  public async forExpense(expenseId: number): Promise<ILineItem[]> {
    const rows = await readAll<IRawLine>(this.sp, SPECS.lineItems, { filter: 'ExpenseId eq ' + expenseId });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), expenseId: r.ExpenseId || undefined, quantity: num(r.Quantity),
      unitPrice: num(r.UnitPrice), lineTotal: num(r.LineTotal)
    }));
  }
}

interface IRawReimbursement {
  Id: number; Title?: string; ExpenseId?: number | null; Amount?: number | null; ReimbursementStatus?: string; PaymentMethod?: string;
  ScheduledDate?: string | null; PaidDate?: string | null; BatchId?: string; Payee?: IRawPerson | null; ProcessedBy?: IRawPerson | null;
}
const RB_STATUS: ReadonlyArray<ReimbursementStatus> = ['Scheduled', 'Processing', 'Paid', 'Failed', 'Cancelled'];
const RB_METHOD: ReadonlyArray<PaymentMethod> = ['Direct Deposit', 'Payroll', 'Check'];
export class ReimbursementService {
  public constructor(private sp: SPFI) {}
  private map(r: IRawReimbursement): IReimbursement {
    return {
      id: r.Id, title: str(r.Title), expenseId: r.ExpenseId || undefined, payee: toPerson(r.Payee), amount: num(r.Amount),
      status: RB_STATUS.filter((s) => s === r.ReimbursementStatus)[0] || 'Scheduled',
      paymentMethod: RB_METHOD.filter((m) => m === r.PaymentMethod)[0], scheduledDate: r.ScheduledDate || undefined,
      paidDate: r.PaidDate || undefined, processedBy: toPerson(r.ProcessedBy), batchId: str(r.BatchId)
    };
  }
  public async forExpense(expenseId: number): Promise<IReimbursement[]> {
    return (await readAll<IRawReimbursement>(this.sp, SPECS.reimbursements, { filter: 'ExpenseId eq ' + expenseId })).map((r) => this.map(r));
  }
  /** Payee is indexed. */
  public async forPayee(userId: number): Promise<IReimbursement[]> {
    return (await readAll<IRawReimbursement>(this.sp, SPECS.reimbursements, { filter: 'PayeeId eq ' + userId })).map((r) => this.map(r));
  }
  /** Raw insert. Callers (PaymentService) have already checked permission and the expense state. */
  public async create(row: { title: string; expenseId: number; payeeId: number; amount: number; method: PaymentMethod; scheduledDate: string; batchId: string }): Promise<number> {
    const list = this.sp.web.lists.getByTitle(SPECS.reimbursements.title);
    const result = await saveWithExpenseKey(this.sp, {
      Title: row.title, ExpenseId: row.expenseId, PayeeId: row.payeeId, Amount: row.amount, ReimbursementStatus: 'Scheduled',
      PaymentMethod: row.method, ScheduledDate: row.scheduledDate, BatchId: row.batchId
    }, row.expenseId, (d) => list.items.add(d));
    const created: { Id?: number; id?: number } = result;
    return (created.Id !== undefined ? created.Id : created.id) as number;
  }
  public async getById(id: number): Promise<IReimbursement | undefined> {
    return (await readAll<IRawReimbursement>(this.sp, SPECS.reimbursements, { filter: 'Id eq ' + id })).map((r) => this.map(r))[0];
  }
  public async setStatus(id: number, status: ReimbursementStatus, extra: { paidDate?: string; processedById?: number } = {}): Promise<void> {
    const payload: Record<string, string | number> = { ReimbursementStatus: status };
    if (extra.paidDate) { payload.PaidDate = extra.paidDate; }
    if (extra.processedById !== undefined) { payload.ProcessedById = extra.processedById; }
    await this.sp.web.lists.getByTitle(SPECS.reimbursements.title).items.getById(id).update(payload);
  }

  /** Finance views. Callers must have checked the reimbursement permission (see WorkflowService / can()). */
  public async listByStatus(status: ReimbursementStatus): Promise<IReimbursement[]> {
    return (await readAll<IRawReimbursement>(this.sp, SPECS.reimbursements, { filter: "ReimbursementStatus eq '" + status + "'" })).map((r) => this.map(r));
  }
}

interface IRawHistory {
  Id: number; Title?: string; ExpenseId?: number | null; EventType?: string; FromStatus?: string; ToStatus?: string;
  ActorType?: string; EventDate?: string | null; Details?: string; Actor?: IRawPerson | null;
}
export interface IHistoryEntry {
  expenseId: number; eventType: HistoryEventType; fromStatus?: string; toStatus?: string;
  actorId?: number; actorType: ActorType; details?: string;
}
export class HistoryService {
  public constructor(private sp: SPFI) {}
  public async forExpense(expenseId: number): Promise<IHistoryEvent[]> {
    const rows = await readAll<IRawHistory>(this.sp, SPECS.history, { filter: 'ExpenseId eq ' + expenseId, orderBy: 'EventDate' });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), expenseId: r.ExpenseId || undefined, eventType: (r.EventType || 'Status Changed') as HistoryEventType,
      fromStatus: str(r.FromStatus), toStatus: str(r.ToStatus), actor: toPerson(r.Actor),
      actorType: (r.ActorType === 'System' || r.ActorType === 'AI' ? r.ActorType : 'User') as ActorType,
      eventDate: r.EventDate || undefined, details: str(r.Details)
    }));
  }
  public async add(entry: IHistoryEntry): Promise<void> {
    const payload: Record<string, string | number> = {
      Title: entry.eventType, ExpenseId: entry.expenseId, EventType: entry.eventType, ActorType: entry.actorType,
      EventDate: new Date().toISOString()
    };
    if (entry.fromStatus) { payload.FromStatus = entry.fromStatus; }
    if (entry.toStatus) { payload.ToStatus = entry.toStatus; }
    if (entry.actorId !== undefined) { payload.ActorId = entry.actorId; }
    if (entry.details) { payload.Details = entry.details; }
    const list = this.sp.web.lists.getByTitle(SPECS.history.title);
    await saveWithExpenseKey(this.sp, payload, entry.expenseId, (d) => list.items.add(d));
  }
}

interface IRawComment {
  Id: number; Title?: string; ExpenseId?: number | null; CommentType?: string; IsInternal?: boolean; CommentText?: string;
  Created?: string; Author?: IRawPerson | null;
}
export class CommentService {
  public constructor(private sp: SPFI) {}
  /** Raw insert. Callers (ExpenseActionService) have already checked that the user may see the expense. */
  public async add(expenseId: number, type: CommentType, text: string, isInternal: boolean): Promise<void> {
    const list = this.sp.web.lists.getByTitle(SPECS.comments.title);
    await saveWithExpenseKey(this.sp, {
      Title: text.length > 60 ? text.slice(0, 57) + '...' : text, ExpenseId: expenseId, CommentType: type, IsInternal: isInternal, CommentText: text
    }, expenseId, (d) => list.items.add(d));
  }
  public async forExpense(expenseId: number, includeInternal: boolean): Promise<IComment[]> {
    const rows = await readAll<IRawComment>(this.sp, SPECS.comments, { filter: 'ExpenseId eq ' + expenseId, orderBy: 'Created' });
    return rows.filter((r) => includeInternal || !bool(r.IsInternal)).map((r) => ({
      id: r.Id, title: str(r.Title), expenseId: r.ExpenseId || undefined, commentType: (r.CommentType || 'Comment') as CommentType,
      isInternal: bool(r.IsInternal), text: str(r.CommentText), author: toPerson(r.Author), created: r.Created
    }));
  }
}

interface IRawNotification {
  Id: number; Title?: string; ExpenseId?: number | null; NotificationType?: string; Channels?: string[] | null; IsRead?: boolean;
  SentDate?: string | null; ActionLabel?: string; Message?: string; Recipient?: IRawPerson | null;
}
export class NotificationService {
  public constructor(private sp: SPFI) {}
  /** Recipient and IsRead are indexed. A user only ever reads their own notifications. */
  public async forUser(userId: number, unreadOnly: boolean = false): Promise<INotification[]> {
    const filter = 'RecipientId eq ' + userId + (unreadOnly ? ' and IsRead eq 0' : '');
    const rows = await readAll<IRawNotification>(this.sp, SPECS.notifications, { filter, orderBy: 'SentDate', ascending: false });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), recipient: toPerson(r.Recipient), expenseId: r.ExpenseId || undefined,
      type: (r.NotificationType || 'Reminder') as NotificationType, channels: r.Channels || [], isRead: bool(r.IsRead),
      sentDate: r.SentDate || undefined, actionLabel: str(r.ActionLabel), message: str(r.Message)
    }));
  }
  public async add(recipientId: number, expenseId: number, type: NotificationType, title: string, message: string, actionLabel: string = ''): Promise<void> {
    const list = this.sp.web.lists.getByTitle(SPECS.notifications.title);
    await saveWithExpenseKey(this.sp, {
      Title: title, RecipientId: recipientId, ExpenseId: expenseId, NotificationType: type, Message: message,
      ActionLabel: actionLabel, IsRead: false, SentDate: new Date().toISOString(), Channels: ['In-App']
    }, expenseId, (d) => list.items.add(d));
  }
  /** Reminder notifications sent since a moment (used to avoid reminding twice). */
  public async recentReminders(sinceIso: string): Promise<INotification[]> {
    const rows = await readAll<IRawNotification>(this.sp, SPECS.notifications, { filter: "NotificationType eq 'Reminder' and SentDate ge datetime'" + sinceIso + "'" });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), recipient: toPerson(r.Recipient), expenseId: r.ExpenseId || undefined,
      type: 'Reminder' as NotificationType, channels: r.Channels || [], isRead: bool(r.IsRead),
      sentDate: r.SentDate || undefined, actionLabel: str(r.ActionLabel), message: str(r.Message)
    }));
  }

  /** Marks several of the user's OWN notifications read (ids that are not theirs are ignored). */
  public async markManyRead(userId: number, ids: ReadonlyArray<number>): Promise<void> {
    const mine = (await this.forUser(userId, true)).filter((n) => ids.indexOf(n.id) >= 0);
    for (const n of mine) {
      await this.sp.web.lists.getByTitle(SPECS.notifications.title).items.getById(n.id).update({ IsRead: true });
    }
  }

  public async markRead(userId: number, id: number): Promise<void> {
    const mine = (await this.forUser(userId)).filter((n) => n.id === id)[0];
    if (!mine) { return; } // not yours: ignore
    await this.sp.web.lists.getByTitle(SPECS.notifications.title).items.getById(id).update({ IsRead: true });
  }
}

interface IRawReceipt { Id: number; FileLeafRef?: string; FileRef?: string; ExpenseId?: number | null; DocumentType?: string; }
const DOC_TYPES: ReadonlyArray<DocumentType> = ['Receipt', 'Invoice', 'Boarding Pass', 'Other'];

/** A file name that is safe in a SharePoint library and unique per upload. */
export function receiptFileName(expenseId: number, original: string, now: number = Date.now()): string {
  const dot = original.lastIndexOf('.');
  const ext = dot > 0 ? original.slice(dot).replace(/[^A-Za-z0-9.]/g, '').slice(0, 8) : '';
  const stem = (dot > 0 ? original.slice(0, dot) : original).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'receipt';
  return expenseId + '-' + now + '-' + stem + ext;
}

export class ReceiptService {
  public constructor(private sp: SPFI, private expenses: ExpenseService) {}

  private map(r: IRawReceipt): IReceiptFile {
    return {
      id: r.Id, name: str(r.FileLeafRef), serverRelativeUrl: str(r.FileRef), expenseId: r.ExpenseId || undefined,
      documentType: DOC_TYPES.filter((t) => t === r.DocumentType)[0]
    };
  }

  public async forExpense(expenseId: number): Promise<IReceiptFile[]> {
    const rows = await readAll<IRawReceipt>(this.sp, SPECS.receipts, { filter: 'ExpenseId eq ' + expenseId });
    return rows.map((r) => this.map(r));
  }

  private async assertMayChange(access: IAccess, expenseId: number): Promise<void> {
    const expense = await this.expenses.getByIdInternal(expenseId);
    const allowed = !!expense && can(
      { userId: access.userId, roles: access.roles }, 'add_receipt', 'expense',
      { employeeId: expense.employee ? expense.employee.id : undefined, status: expense.status }
    );
    if (!allowed) { throw new AccessDeniedError('You can only add or remove receipts on your own open expenses.'); }
  }

  /**
   * Uploads into the Expense Receipts library and links the file to the expense.
   * If linking fails the uploaded file is removed again, so nothing is left unlinked.
   */
  public async upload(access: IAccess, expenseId: number, file: File, documentType: DocumentType = 'Receipt'): Promise<IReceiptFile> {
    await this.assertMayChange(access, expenseId);
    const list = this.sp.web.lists.getByTitle(SPECS.receipts.title);
    const name = receiptFileName(expenseId, file.name);
    const added = await list.rootFolder.files.addUsingPath(name, file, { Overwrite: false });
    const uploaded = this.sp.web.getFileByServerRelativePath(added.ServerRelativeUrl);
    try {
      const item = await uploaded.getItem<{ Id: number }>('Id');
      await saveWithExpenseKey(this.sp, { ExpenseId: expenseId, DocumentType: documentType }, expenseId, (d) => item.update(d));
      return { id: item.Id, name: added.Name, serverRelativeUrl: added.ServerRelativeUrl, expenseId, documentType };
    } catch (e) {
      try { await uploaded.delete(); } catch { /* best effort */ }
      throw e;
    }
  }

  /** Moves one of the expense's own receipts to the recycle bin. */
  public async remove(access: IAccess, expenseId: number, receiptId: number): Promise<void> {
    await this.assertMayChange(access, expenseId);
    const mine = (await this.forExpense(expenseId)).filter((r) => r.id === receiptId)[0];
    if (!mine) { throw new AccessDeniedError('That receipt does not belong to this expense.'); }
    await this.sp.web.lists.getByTitle(SPECS.receipts.title).items.getById(receiptId).recycle();
  }
}
