import * as React from 'react';
import { Button, DataTable, EmptyState, FileUpload, IColumn, PersonAvatar, StatusChip, StatusIcon } from '../../components/common';
import { IApproval, IAiSuggestion, IComment, IExpense, IHistoryEvent, IReceiptFile, IReimbursement } from '../../models/types';
import { formatDate, formatDateTime } from '../../utils/format';
import styles from './details.module.scss';

/* ------------------------------------------------------------------ overview */
export interface IOverviewProps {
  expense: IExpense;
  reimbursements: ReadonlyArray<IReimbursement>;
  money: (n: number) => string;
}

const Field: React.FC<{ label: string; wide?: boolean }> = ({ label, wide, children }) => (
  <div className={wide ? styles.wide : undefined}><dt>{label}</dt><dd>{children || <span className={styles.muted}>Not set</span>}</dd></div>
);

export const OverviewPanel: React.FC<IOverviewProps> = ({ expense: e, reimbursements, money }) => {
  const receiptKind = e.receiptStatus === 'Missing' ? 'warning' : 'ok';
  const policyKind = e.policyStatus === 'Flagged' ? 'warning' : 'ok';
  return (
    <>
      <dl className={styles.grid}>
        <Field label="Employee">{e.employee ? <PersonAvatar name={e.employee.title} /> : undefined}</Field>
        <Field label="Manager">{e.manager ? <PersonAvatar name={e.manager.title} /> : undefined}</Field>
        <Field label="Department">{e.department ? e.department.title : undefined}</Field>
        <Field label="Category">{e.category ? e.category.title : undefined}</Field>
        <Field label="Cost center">{e.costCenter ? e.costCenter.title : undefined}</Field>
        <Field label="Expense date">{formatDate(e.expenseDate) || undefined}</Field>
        <Field label="Amount">{money(e.amount)}{e.taxAmount > 0 ? ' (tax ' + money(e.taxAmount) + ')' : ''}</Field>
        <Field label="Submitted">{formatDateTime(e.submittedDate) || undefined}</Field>
        <Field label="Receipt">
          <StatusIcon kind={receiptKind} label="Receipt" /> {e.receiptStatus}
          {e.receiptStatus === 'Waived' && (e.receiptWaivedBy ? ' by ' + e.receiptWaivedBy.title : '') + (e.receiptWaiverReason ? ': ' + e.receiptWaiverReason : '')}
        </Field>
        <Field label="Policy">
          {e.policyStatus === 'Not Checked' ? 'Not checked yet' : <><StatusIcon kind={policyKind} label="Policy" /> {e.policyStatus}</>}
          {e.policyStatus === 'Overridden' && e.policyOverriddenBy ? ' by ' + e.policyOverriddenBy.title : ''}
          {e.policyFlags.length > 0 && (
            <ul>{e.policyFlags.map((f, i) => <li key={i}>{f.rule}{f.message ? ': ' + f.message : ''}{f.severity === 'Block' ? ' (blocking)' : ''}</li>)}</ul>
          )}
        </Field>
        <Field label="Business purpose / notes" wide>{e.notes || undefined}</Field>
        {e.status === 'Returned for Changes' && <Field label="Returned because" wide>{e.returnReason || undefined}</Field>}
        {e.status === 'Rejected' && <Field label="Rejected / cancelled because" wide>{e.rejectionReason || undefined}</Field>}
      </dl>

      {reimbursements.length > 0 && (
        <div className={styles.panel}>
          <h3 className={styles.itemHead}>Reimbursement</h3>
          <ul className={styles.list}>
            {reimbursements.map((r) => (
              <li key={r.id} className={styles.item}>
                <div className={styles.itemHead}><span>{r.status}</span><span>{money(r.amount)}</span></div>
                <div className={styles.itemBody}>
                  {r.paymentMethod ? r.paymentMethod + '. ' : ''}
                  {r.scheduledDate ? 'Scheduled ' + formatDate(r.scheduledDate) + '. ' : ''}
                  {r.paidDate ? 'Paid ' + formatDate(r.paidDate) + '.' : ''}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
};

/* ------------------------------------------------------------------ AI suggestions (advisory only) */
export interface IAiPanelProps {
  suggestions: ReadonlyArray<IAiSuggestion>;
  canDecide: boolean;
  onDecide: (id: number, decision: 'Accepted' | 'Dismissed') => void;
}
export const AiPanel: React.FC<IAiPanelProps> = ({ suggestions, canDecide, onDecide }) => (
  <div className={styles.panel}>
    <h3 className={styles.itemHead}>Suggestions <span className={styles.tag + ' ' + styles.aiTag}>AI suggestion</span></h3>
    <p className={styles.muted}>Suggestions only. They never approve, reject, waive or pay anything. Accepting records your decision; it does not change the expense.</p>
    <ul className={styles.list}>
      {suggestions.map((s) => (
        <li key={s.id} className={styles.item}>
          <div className={styles.itemHead}>
            <span><span className={styles.tag + ' ' + styles.aiTag}>AI suggestion</span> {s.type}</span>
            <span>{s.decision}{s.confidence > 0 ? ', confidence ' + Math.round(s.confidence * (s.confidence <= 1 ? 100 : 1)) + '%' : ''}</span>
          </div>
          <div className={styles.itemBody}>{s.suggestedValue}</div>
          {canDecide && s.decision === 'Pending' && (
            <div className={styles.actions} style={{ marginTop: 8 }}>
              <Button small onClick={() => onDecide(s.id, 'Accepted')}>Accept</Button>
              <Button small variant="ghost" onClick={() => onDecide(s.id, 'Dismissed')}>Dismiss</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  </div>
);

/* ------------------------------------------------------------------ receipts */
export interface IReceiptsPanelProps {
  files: ReadonlyArray<IReceiptFile>;
  canAdd: boolean;
  maxMB: number;
  busy: boolean;
  /** Extra sentence, e.g. "Adding a receipt releases the hold". */
  hint?: string;
  onUpload: (file: File) => void;
}
export const ReceiptsPanel: React.FC<IReceiptsPanelProps> = ({ files, canAdd, maxMB, busy, hint, onUpload }) => {
  const [file, setFile] = React.useState<File | undefined>(undefined);
  return (
    <>
      {files.length === 0
        ? <EmptyState title="No receipts" message="No receipt file is linked to this expense." />
        : (
          <ul className={styles.list} aria-label="Receipt files">
            {files.map((f) => (
              <li key={f.id} className={styles.item}>
                <a className={styles.link} href={f.serverRelativeUrl} target="_blank" rel="noopener noreferrer">{f.name}<span className={styles.muted}> (opens in a new tab)</span></a>
                {f.documentType && <span className={styles.tag}>{f.documentType}</span>}
              </li>
            ))}
          </ul>
        )}
      {canAdd && (
        <div className={styles.composer}>
          <FileUpload id="ef-detail-receipt" label="Add a receipt" file={file} onChange={setFile} maxMB={maxMB} />
          {hint && <p className={styles.muted}>{hint}</p>}
          <Button variant="primary" disabled={!file || busy} onClick={() => { if (file) { onUpload(file); setFile(undefined); } }}>{busy ? 'Uploading...' : 'Upload receipt'}</Button>
        </div>
      )}
    </>
  );
};

/* ------------------------------------------------------------------ approvals */
export const ApprovalsPanel: React.FC<{ approvals: ReadonlyArray<IApproval> }> = ({ approvals }) => {
  if (approvals.length === 0) { return <EmptyState title="No approvals yet" message="Approval starts once the expense is submitted and passes its checks." />; }
  const columns: Array<IColumn<IApproval>> = [
    { key: 'level', header: 'Level', render: (a) => a.level },
    { key: 'approver', header: 'Approver', render: (a) => (a.approver ? <PersonAvatar name={a.approver.title} /> : '') },
    { key: 'status', header: 'Decision', render: (a) => <StatusChip status={a.status} /> },
    { key: 'date', header: 'Decided', render: (a) => formatDateTime(a.decisionDate) || 'Pending' },
    { key: 'comments', header: 'Comments', render: (a) => a.comments }
  ];
  return <DataTable caption="Approval steps" columns={columns} rows={approvals} rowKey={(a) => a.id} />;
};

/* ------------------------------------------------------------------ history */
export const HistoryPanel: React.FC<{ events: ReadonlyArray<IHistoryEvent> }> = ({ events }) => {
  if (events.length === 0) { return <EmptyState title="No history yet" /> ; }
  return (
    <ol className={styles.list} aria-label="Expense history">
      {events.map((h) => (
        <li key={h.id} className={styles.item}>
          <div className={styles.itemHead}>
            <span>
              <strong>{h.eventType}</strong>
              {h.fromStatus || h.toStatus ? ' (' + (h.fromStatus || 'new') + ' to ' + (h.toStatus || '') + ')' : ''}
              {h.actorType === 'AI' && <span className={styles.tag + ' ' + styles.aiTag}>AI suggestion</span>}
            </span>
            <span>{h.actorType === 'User' ? (h.actor ? h.actor.title : 'A person') : h.actorType === 'AI' ? 'AI assistant' : 'System'}, {formatDateTime(h.eventDate)}</span>
          </div>
          {h.details && <div className={styles.itemBody}>{h.details}</div>}
        </li>
      ))}
    </ol>
  );
};

/* ------------------------------------------------------------------ comments */
export interface ICommentsPanelProps {
  comments: ReadonlyArray<IComment>;
  canInternal: boolean;
  busy: boolean;
  onPost: (text: string, internal: boolean) => void;
}
export const CommentsPanel: React.FC<ICommentsPanelProps> = ({ comments, canInternal, busy, onPost }) => {
  const [text, setText] = React.useState('');
  const [internal, setInternal] = React.useState(false);
  return (
    <>
      {comments.length === 0
        ? <EmptyState title="No comments yet" />
        : (
          <ul className={styles.list} aria-label="Comments">
            {comments.map((c) => (
              <li key={c.id} className={styles.item}>
                <div className={styles.itemHead}>
                  <span>{c.author ? c.author.title : 'Someone'}{c.commentType !== 'Comment' && <span className={styles.tag}>{c.commentType}</span>}{c.isInternal && <span className={styles.tag}>Internal</span>}</span>
                  <span>{formatDateTime(c.created)}</span>
                </div>
                <div className={styles.itemBody}>{c.text}</div>
              </li>
            ))}
          </ul>
        )}
      <div className={styles.composer}>
        <label htmlFor="ef-comment" style={{ fontWeight: 600, fontSize: 13 }}>Add a comment</label>
        <textarea id="ef-comment" rows={3} value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', padding: 8, marginTop: 4 }} />
        {canInternal && (
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '8px 0', fontSize: 13 }}>
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note (the employee cannot see it)
          </label>
        )}
        <Button variant="primary" disabled={busy || text.trim().length === 0} onClick={() => { onPost(text, internal); setText(''); setInternal(false); }}>Post comment</Button>
      </div>
    </>
  );
};
