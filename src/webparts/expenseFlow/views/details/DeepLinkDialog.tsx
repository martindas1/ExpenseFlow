import * as React from 'react';
import { Dialog as FluentDialog, DialogType } from '@fluentui/react/lib/Dialog';
import { Button, EmptyState, ErrorBar, Skeleton, StatusChip, useLayerHostId, useToast } from '../../components/common';
import { useRole, useServices } from '../../context/AppContext';
import { useExpenseData, useMoney } from '../../context/ExpenseDataContext';
import { useNav } from '../../context/NavContext';
import { IExpenseFacts } from '../../core/permissions';
import { IExpenseDetails } from '../../services/ExpenseActionService';
import { buildDeepLink } from '../../utils/deepLink';
import { Decision, DecisionDialog } from '../approvals/DecisionDialog';
import { OverviewPanel } from './Panels';
import styles from './details.module.scss';

export interface IDeepLinkDialogProps { expenseId: number; onClose: () => void; }

/**
 * The popup behind a deep link. It loads the expense through the same service as the details screen, so the
 * same rules apply: someone who may not see it gets the same "not found" as a missing one.
 */
export const DeepLinkDialog: React.FC<IDeepLinkDialogProps> = ({ expenseId, onClose }) => {
  const services = useServices();
  const role = useRole();
  const data = useExpenseData();
  const money = useMoney();
  const toast = useToast();
  const hostId = useLayerHostId();
  const { navigate } = useNav();
  const { access } = role;
  const [state, setState] = React.useState<{ loading: boolean; error?: string; details?: IExpenseDetails }>({ loading: true });
  const [tick, setTick] = React.useState(0);
  const [decision, setDecision] = React.useState<Decision | undefined>(undefined);

  React.useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    services.actions.loadDetails(access, expenseId).then((details) => {
      if (!cancelled) { setState({ loading: false, details }); }
    }).catch((e: unknown) => {
      if (!cancelled) { setState({ loading: false, error: e instanceof Error && e.message ? e.message : 'Could not load this expense.' }); }
    });
    return () => { cancelled = true; };
  }, [services, access, expenseId, tick]);

  const details = state.details;
  const e = details ? details.expense : undefined;
  const facts: IExpenseFacts | undefined = e ? {
    employeeId: e.employee ? e.employee.id : undefined, status: e.status, currentApproverId: e.currentApprover ? e.currentApprover.id : undefined
  } : undefined;
  // While the expense is being (re)loaded the buttons are hidden: they could belong to a state that has already changed.
  const can = (a: 'approve' | 'reject' | 'return'): boolean => !state.loading && !!facts && role.can(a, 'expense', facts);

  const openFull = (): void => { onClose(); navigate('details', expenseId); };
  const copyLink = (): void => {
    const link = buildDeepLink(window.location.href, e && e.expenseNumber ? e.expenseNumber : expenseId);
    const done = (): void => toast.show('Link copied.');
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(link).then(done, () => toast.show(link)); } else { toast.show(link); }
  };

  let body: React.ReactNode;
  if (state.loading && !details) { body = <Skeleton rows={5} height={24} />; }
  else if (state.error && !details) { body = <ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} />; }
  else if (!e || !details) { body = <EmptyState title="Expense not found" message="It may have been deleted, or you may not have access to it." />; }
  else {
    body = (
      <>
        <div className={styles.amount}>{money(e.amount)} <StatusChip status={e.status} /></div>
        {e.expenseNumber && <div className={styles.number}>{e.expenseNumber}</div>}
        <OverviewPanel expense={e} reimbursements={details.reimbursements} money={money} />
      </>
    );
  }

  return (
    <>
      <FluentDialog
        hidden={decision !== undefined} onDismiss={onClose} minWidth={560} maxWidth={760}
        dialogContentProps={{ type: DialogType.normal, title: e ? (e.merchant || e.title || 'Expense') : 'Expense', subText: undefined }}
        modalProps={{ layerProps: { hostId }, isBlocking: false }}
      >
        <div role="region" aria-label="Expense details">{body}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          {can('approve') && <Button variant="primary" onClick={() => setDecision('approve')}>Approve</Button>}
          {can('return') && <Button onClick={() => setDecision('return')}>Return for changes</Button>}
          {can('reject') && <Button variant="danger" onClick={() => setDecision('reject')}>Reject</Button>}
          {e && <Button onClick={openFull}>Open full details</Button>}
          <Button onClick={copyLink}>Copy link</Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </FluentDialog>
      <DecisionDialog
        decision={decision} expense={e} onClose={() => { setDecision(undefined); setTick((t) => t + 1); }}
        // A decision is final for this popup: close it (the result is in the message) so it can never offer the same action again.
        onDone={(message, warnings) => { setDecision(undefined); toast.show(message); warnings.forEach((w) => toast.show(w, 'error')); data.reload(); onClose(); }}
      />
    </>
  );
};

/** Mounted once under the providers: opens the popup for the id in the address, after roles are known, and closes it by dropping the id. */
export const DeepLinkHost: React.FC<{ deepLink?: string; onClosed?: () => void }> = ({ deepLink, onClosed }) => {
  const services = useServices();
  const { loading } = useRole();
  const [openId, setOpenId] = React.useState<number | undefined>(undefined);
  const handled = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (!deepLink || loading || handled.current === deepLink) { return; }
    handled.current = deepLink;
    // 0 = no such expense: the popup then says "not found", the same as for one the person may not see.
    services.expenses.idForKey(deepLink).then((id) => setOpenId(id === undefined ? 0 : id), () => setOpenId(0));
  }, [deepLink, loading, services]);
  if (openId === undefined || loading) { return null; }
  return <DeepLinkDialog expenseId={openId} onClose={() => { setOpenId(undefined); if (onClosed) { onClosed(); } }} />;
};
