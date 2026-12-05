import * as React from 'react';
import { Card, PersonAvatar, Skeleton, StatusIcon } from '../../components/common';
import { ISubmissionPlan } from '../../core/submission';
import styles from './newExpense.module.scss';

export interface ILiveChecksProps {
  /** undefined while reference data is still loading. */
  plan: ISubmissionPlan | undefined;
  /** true once an amount has been entered; before that the checks would only be noise. */
  hasAmount: boolean;
  money: (n: number) => string;
  /** Receipt threshold of the chosen category, for the explanatory line. */
  receiptThreshold: number | undefined;
  hasReceipt: boolean;
}

function headline(plan: ISubmissionPlan): string {
  if (plan.refusal) { return 'Cannot be submitted yet.'; }
  if (plan.resultingStatus === 'Missing Receipt') { return 'Would be held: receipt missing.'; }
  if (plan.resultingStatus === 'Policy Flag') { return 'Would be held for a policy review.'; }
  return 'Ready to send for approval.';
}

/** Receipt, policy and approval route, recomputed from the form on every change (pure rule engine). */
export const LiveChecks: React.FC<ILiveChecksProps> = ({ plan, hasAmount, money, receiptThreshold, hasReceipt }) => {
  if (!plan) {
    return <Card title="Live checks"><Skeleton rows={4} /></Card>;
  }
  if (!hasAmount) {
    return <Card title="Live checks"><p className={styles.muted}>Enter an amount and choose a category to see the receipt, policy and approval checks.</p></Card>;
  }

  const receiptKind = plan.receipt === 'Missing' ? 'warning' : 'ok';
  let receiptText: string;
  if (plan.receipt === 'Attached') { receiptText = hasReceipt ? 'Receipt added.' : 'Receipt attached.'; }
  else if (plan.receipt === 'Waived') { receiptText = 'Receipt waived by Finance.'; }
  else if (plan.receipt === 'Missing') {
    receiptText = 'A receipt is required' + (receiptThreshold !== undefined ? ' above ' + money(receiptThreshold) : '') + '. You can still submit; it will be held until a receipt is added.';
  } else { receiptText = 'No receipt needed' + (receiptThreshold !== undefined ? ' up to ' + money(receiptThreshold) : '') + '.'; }

  return (
    <Card title="Live checks">
      <p className={styles.muted} role="status">{headline(plan)}</p>

      <div className={styles.checkGroup}>
        <h3 className={styles.checkTitle}>Receipt</h3>
        <ul className={styles.checkList}>
          <li className={styles.checkItem}><StatusIcon kind={receiptKind} label="Receipt" /><span>{receiptText}</span></li>
        </ul>
      </div>

      <div className={styles.checkGroup}>
        <h3 className={styles.checkTitle}>Policy</h3>
        <ul className={styles.checkList}>
          {plan.policy.flags.length === 0 && (
            <li className={styles.checkItem}><StatusIcon kind="ok" label="Policy" /><span>Meets all active policy rules.</span></li>
          )}
          {plan.policy.flags.map((f, i) => (
            <li key={i} className={styles.checkItem}>
              <StatusIcon kind={f.severity === 'Block' ? 'fail' : 'warning'} label={f.rule} />
              <span><strong>{f.rule}.</strong> {f.message}{f.severity === 'Block' ? ' This blocks submission.' : ''}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.checkGroup}>
        <h3 className={styles.checkTitle}>Approval route</h3>
        <ol className={styles.route}>
          {plan.chain.map((l) => (
            <li key={l.level} className={styles.routeItem}>
              <span className={styles.level} aria-hidden="true">{l.level}</span>
              {l.approver
                ? <PersonAvatar name={l.approver.title} subtitle={l.approverType} />
                : <span className={styles.muted}>{l.problem}</span>}
              {l.problem && l.approver && <StatusIcon kind="warning" label={l.problem} />}
            </li>
          ))}
        </ol>
        {plan.routingProblem && <p className={styles.muted}>{plan.routingProblem}</p>}
      </div>
    </Card>
  );
};
