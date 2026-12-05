import * as React from 'react';
import { Button, Notice, PersonAvatar, StatusChip } from '../../components/common';
import { ISubmitResult } from '../../services/SubmissionService';
import styles from './newExpense.module.scss';

export interface ISubmitConfirmationProps {
  result: ISubmitResult;
  onView: () => void;
  onAnother: () => void;
  onHome: () => void;
}

function nextStep(result: ISubmitResult): string {
  const status = result.expense.status;
  if (status === 'Awaiting Approval') {
    const first = result.plan.chain[0];
    return 'It is now with ' + (first.approver ? first.approver.title : 'your approver') + ' for approval.';
  }
  if (status === 'Missing Receipt') { return 'It is on hold until a receipt is added. Open the expense to add one.'; }
  if (status === 'Policy Flag') { return 'It is on hold for a policy review by a Finance Manager.'; }
  return 'It was submitted but has not reached an approver yet.';
}

/** Shown after a successful submit. Focus lands on the heading so screen readers announce the result. */
export const SubmitConfirmation: React.FC<ISubmitConfirmationProps> = ({ result, onView, onAnother, onHome }) => {
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => { if (headingRef.current) { headingRef.current.focus(); } }, []);
  const e = result.expense;
  return (
    <div className={styles.done}>
      <h1 ref={headingRef} tabIndex={-1} className={styles.doneTitle}>Expense submitted</h1>
      {e.expenseNumber && <div className={styles.doneNumber}>{e.expenseNumber}</div>}
      <p><StatusChip status={e.status} /></p>
      <p>{nextStep(result)}</p>

      {result.expense.status === 'Awaiting Approval' && (
        <ol className={styles.route + ' ' + styles.doneRoute} aria-label="Approval route">
          {result.plan.chain.map((l) => (
            <li key={l.level} className={styles.routeItem}>
              <span className={styles.level} aria-hidden="true">{l.level}</span>
              {l.approver && <PersonAvatar name={l.approver.title} subtitle={l.approverType} />}
            </li>
          ))}
        </ol>
      )}

      {result.warnings.map((w) => <Notice key={w}>{w}</Notice>)}

      <div className={styles.doneActions}>
        <Button variant="primary" onClick={onView}>View expense</Button>
        <Button onClick={onAnother}>Add another</Button>
        <Button variant="ghost" onClick={onHome}>Back to My Expenses</Button>
      </div>
    </div>
  );
};
