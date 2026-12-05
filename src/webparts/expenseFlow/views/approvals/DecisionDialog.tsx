import * as React from 'react';
import { useRole, useServices } from '../../context/AppContext';
import { useMoney } from '../../context/ExpenseDataContext';
import { IExpense } from '../../models/types';
import { ReasonDialog } from '../details/ReasonDialog';

export type Decision = 'approve' | 'reject' | 'return';

export interface IDecisionDialogProps {
  decision: Decision | undefined;
  expense: IExpense | undefined;
  onClose: () => void;
  /** Called after a successful decision. */
  onDone: (message: string, warnings: string[]) => void;
}

const COPY: { [d in Decision]: { title: string; label: string; confirm: string; sub: string } } = {
  approve: { title: 'Approve this expense?', label: 'Comment (optional)', confirm: 'Approve', sub: 'It moves to the next approval level, or is approved for reimbursement if this is the last level.' },
  reject: { title: 'Reject this expense?', label: 'Why are you rejecting it?', confirm: 'Reject', sub: 'The employee is told, and the expense is closed.' },
  return: { title: 'Return for changes?', label: 'What needs to change?', confirm: 'Return to employee', sub: 'The employee can edit and resubmit it. Your note is added to the comments.' }
};

/** One dialog for approve / reject / return, shared by the queue and the details screen. */
export const DecisionDialog: React.FC<IDecisionDialogProps> = ({ decision, expense, onClose, onDone }) => {
  const services = useServices();
  const { access, user } = useRole();
  const money = useMoney();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  React.useEffect(() => { setError(undefined); }, [decision, expense]);

  const confirm = (text: string): void => {
    if (!decision || !expense || !user) { setError('Could not identify you. Reload the page and try again.'); return; }
    setBusy(true); setError(undefined);
    const work = decision === 'approve' ? services.decisions.approve(access, user, expense.id, text, money)
      : decision === 'reject' ? services.decisions.reject(access, user, expense.id, text, money)
      : services.decisions.returnForChanges(access, user, expense.id, text, money);
    work.then((r) => { setBusy(false); onDone(r.message, r.warnings); })
      .catch((e: unknown) => { setBusy(false); setError(e instanceof Error ? e.message : 'That did not work.'); });
  };

  const copy = decision ? COPY[decision] : COPY.approve;
  const subject = expense ? (expense.merchant || expense.title) + ' (' + money(expense.amount) + '). ' : '';
  return (
    <ReasonDialog
      open={!!decision && !!expense} title={copy.title} subText={subject + copy.sub} label={copy.label} confirmLabel={copy.confirm}
      danger={decision === 'reject'} optional={decision === 'approve'} busy={busy} error={error}
      onDismiss={() => { if (!busy) { onClose(); } }} onConfirm={confirm}
    />
  );
};
