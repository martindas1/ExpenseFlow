import * as React from 'react';
import {
  Button, Card, Dialog, EmptyState, ErrorBar, Skeleton, StatusChip, Tabs, useToast
} from '../components/common';
import { useRole, useServices } from '../context/AppContext';
import { useExpenseData, useMoney } from '../context/ExpenseDataContext';
import { useNav } from '../context/NavContext';
import { canSeeInternalComments } from '../core/visibility';
import { IExpenseFacts } from '../core/permissions';
import { IExpenseDetails } from '../services/ExpenseActionService';
import { ISubmitResult } from '../services/SubmissionService';
import { lifecycleSteps } from '../utils/lifecycle';
import { AiPanel, ApprovalsPanel, CommentsPanel, HistoryPanel, OverviewPanel, ReceiptsPanel } from './details/Panels';
import { Lifecycle } from './details/Lifecycle';
import { ReasonDialog } from './details/ReasonDialog';
import { Decision, DecisionDialog } from './approvals/DecisionDialog';
import pageStyles from './views.module.scss';
import styles from './details/details.module.scss';

type DialogName = 'cancel' | 'delete' | 'waive' | 'override' | undefined;

const TABS = [
  { key: 'overview', label: 'Overview' }, { key: 'receipts', label: 'Receipts' }, { key: 'approvals', label: 'Approvals' },
  { key: 'history', label: 'History' }, { key: 'comments', label: 'Comments' }
];

const messageOf = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);

const DetailsView: React.FC = () => {
  const services = useServices();
  const role = useRole();
  const data = useExpenseData();
  const money = useMoney();
  const toast = useToast();
  const { nav, navigate } = useNav();
  const id = nav.expenseId;
  const { access, settings } = role;

  const [state, setState] = React.useState<{ loading: boolean; error?: string; details?: IExpenseDetails }>({ loading: true });
  const [tick, setTick] = React.useState(0);
  const [tab, setTab] = React.useState('overview');
  const [dialog, setDialog] = React.useState<DialogName>(undefined);
  const [decision, setDecision] = React.useState<Decision | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | undefined>(undefined);

  React.useEffect(() => {
    if (id === undefined || role.loading) { return undefined; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    services.actions.loadDetails(access, id).then((details) => {
      if (!cancelled) { setState({ loading: false, details }); }
    }).catch((e: unknown) => {
      if (!cancelled) { setState({ loading: false, error: messageOf(e, 'Could not load this expense.') }); }
    });
    return () => { cancelled = true; };
  }, [services, access, id, role.loading, tick]);

  const refresh = (): void => { setTick((t) => t + 1); data.reload(); };
  const back = (): void => navigate(nav.previous && nav.previous !== 'new' && nav.previous !== 'details' ? nav.previous : 'home');

  /** Runs an action: busy flag, error bar on failure, refresh on success. */
  const run = (work: () => Promise<string | undefined>): void => {
    setBusy(true); setActionError(undefined);
    work().then((message) => { if (message) { toast.show(message); } refresh(); })
      .catch((e: unknown) => { setActionError(messageOf(e, 'That did not work.')); refresh(); })
      .then(() => setBusy(false), () => setBusy(false));
  };
  const describe = (r: ISubmitResult | undefined, fallback: string): string => (r ? 'Now: ' + r.expense.status + '.' : fallback);

  const header = (
    <div className={styles.back}><Button variant="ghost" small onClick={back}>Back</Button></div>
  );

  if (id === undefined) { return <div className={pageStyles.page}>{header}<EmptyState title="No expense selected" /></div>; }
  if (state.loading && !state.details) {
    return <div className={pageStyles.page}>{header}<Card><Skeleton rows={6} height={28} /></Card></div>;
  }
  if (state.error && !state.details) {
    return <div className={pageStyles.page}>{header}<ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} /></div>;
  }
  const details = state.details;
  if (!details) {
    // Not found and "not allowed" look the same on purpose.
    return <div className={pageStyles.page}>{header}<EmptyState title="Expense not found" message="It may have been deleted, or you may not have access to it." /></div>;
  }

  const e = details.expense;
  const facts: IExpenseFacts = {
    employeeId: e.employee ? e.employee.id : undefined, status: e.status, currentApproverId: e.currentApprover ? e.currentApprover.id : undefined
  };
  const isOwner = facts.employeeId === access.userId;
  const canEdit = role.can('edit', 'expense', facts);
  const canDelete = role.can('delete', 'expense', facts);
  const canCancel = role.can('cancel', 'expense', facts) && e.status !== 'Draft';
  const canApprove = role.can('approve', 'expense', facts);
  const canReject = role.can('reject', 'expense', facts);
  const canReturn = role.can('return', 'expense', facts);
  const canWaive = role.can('waive_receipt', 'expense', facts);
  const canOverride = role.can('override_policy', 'expense', facts);
  const canAddReceipt = role.can('add_receipt', 'expense', facts);
  const receiptHint = e.status === 'Missing Receipt' ? 'Adding a receipt releases the hold: the expense is checked again and sent for approval.' : undefined;

  return (
    <div className={pageStyles.page}>
      {header}
      <div className={styles.head}>
        <div className={styles.headMain}>
          <h1 className={styles.title}>{e.merchant || e.title || 'Expense'}</h1>
          <div className={styles.number}>{e.expenseNumber || 'Not submitted yet'}</div>
          <div className={styles.amount}>{money(e.amount)} <StatusChip status={e.status} /></div>
        </div>
        <div className={styles.actions}>
          {canEdit && <Button variant="primary" onClick={() => navigate('new', e.id)}>{e.status === 'Returned for Changes' ? 'Edit and resubmit' : 'Edit'}</Button>}
          {canApprove && <Button variant="primary" onClick={() => setDecision('approve')}>Approve</Button>}
          {canReturn && <Button onClick={() => setDecision('return')}>Return for changes</Button>}
          {canReject && <Button variant="danger" onClick={() => setDecision('reject')}>Reject</Button>}
          {canWaive && <Button onClick={() => setDialog('waive')}>Waive receipt</Button>}
          {canOverride && <Button onClick={() => setDialog('override')}>Override policy</Button>}
          {canCancel && <Button variant="danger" onClick={() => setDialog('cancel')}>Cancel expense</Button>}
          {canDelete && <Button variant="danger" onClick={() => setDialog('delete')}>Delete draft</Button>}
        </div>
      </div>

      {state.error && <ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} />}
      {actionError && <ErrorBar message={actionError} />}

      <Lifecycle steps={lifecycleSteps(e)} />

      <Card>
        <Tabs tabs={TABS} selected={tab} onChange={setTab} label="Expense sections" />
        <div role="tabpanel" id="panel-details" aria-labelledby={'tab-' + tab} className={styles.panel}>
          {tab === 'overview' && (
            <>
              <OverviewPanel expense={e} reimbursements={details.reimbursements} money={money} />
              {details.aiSuggestions.length > 0 && (
                <AiPanel
                  suggestions={details.aiSuggestions} canDecide={isOwner && settings.aiEnabled}
                  onDecide={(sid, decision) => run(async () => { await services.aiSuggestions.decide(access.userId, sid, decision); return 'Recorded: ' + decision + '.'; })}
                />
              )}
            </>
          )}
          {tab === 'receipts' && (
            <ReceiptsPanel
              files={details.receipts} canAdd={canAddReceipt} maxMB={settings.receiptMaxMB} busy={busy} hint={receiptHint}
              onUpload={(file) => run(async () => describe(await services.actions.addReceipt(access, e.id, file, money), 'Receipt added.'))}
            />
          )}
          {tab === 'approvals' && <ApprovalsPanel approvals={details.approvals} />}
          {tab === 'history' && <HistoryPanel events={details.history} />}
          {tab === 'comments' && (
            <CommentsPanel
              comments={details.comments} canInternal={canSeeInternalComments(access, e)} busy={busy}
              onPost={(text, internal) => run(async () => { await services.actions.addComment(access, e.id, text, internal); return 'Comment added.'; })}
            />
          )}
        </div>
      </Card>

      <DecisionDialog
        decision={decision} expense={e} onClose={() => setDecision(undefined)}
        onDone={(message, warnings) => { setDecision(undefined); toast.show(message); warnings.forEach((w) => toast.show(w, 'error')); refresh(); }}
      />
      <ReasonDialog
        open={dialog === 'cancel'} title="Cancel this expense?" label="Why are you cancelling it?" confirmLabel="Cancel expense" danger busy={busy}
        subText="It will be closed as Rejected with your reason recorded. This cannot be undone."
        onDismiss={() => setDialog(undefined)}
        onConfirm={(reason) => { setDialog(undefined); run(async () => { await services.actions.cancel(access, e.id, reason); return 'Expense cancelled.'; }); }}
      />
      <ReasonDialog
        open={dialog === 'waive'} title="Waive the receipt?" label="Reason for waiving" confirmLabel="Waive receipt" busy={busy}
        subText="The expense will be checked again and, if everything else passes, sent for approval."
        onDismiss={() => setDialog(undefined)}
        onConfirm={(reason) => { setDialog(undefined); run(async () => describe(await services.actions.waiveReceipt(access, e.id, reason, money), 'Receipt waived.')); }}
      />
      <ReasonDialog
        open={dialog === 'override'} title="Override the policy flag?" label="Reason for overriding" confirmLabel="Override policy" busy={busy}
        subText="The flag is recorded as overridden by you. The expense is then checked again and routed."
        onDismiss={() => setDialog(undefined)}
        onConfirm={(reason) => { setDialog(undefined); run(async () => describe(await services.actions.overridePolicy(access, e.id, reason, money), 'Policy overridden.')); }}
      />
      <Dialog
        open={dialog === 'delete'} title="Delete this draft?" subText="The draft and its receipt files are removed. This cannot be undone."
        onDismiss={() => setDialog(undefined)}
        footer={<><Button onClick={() => setDialog(undefined)}>Keep draft</Button><Button variant="danger" onClick={() => {
          setDialog(undefined);
          setBusy(true);
          services.actions.deleteDraft(access, e.id).then(() => { toast.show('Draft deleted.'); data.reload(); navigate('home'); })
            .catch((err: unknown) => { setActionError(messageOf(err, 'Could not delete the draft.')); setBusy(false); });
        }}>Delete</Button></>}
      />
    </div>
  );
};

export default DetailsView;
