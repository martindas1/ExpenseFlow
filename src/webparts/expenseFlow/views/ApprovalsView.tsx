import * as React from 'react';
import {
  Button, Card, DataTable, EmptyState, ErrorBar, IColumn, KpiTile, PersonAvatar, Skeleton, StatusIcon, useToast
} from '../components/common';
import { useRole, useServices } from '../context/AppContext';
import { useExpenseData, useMoney } from '../context/ExpenseDataContext';
import { useNav } from '../context/NavContext';
import { IApproval, IExpense } from '../models/types';
import { formatDate, formatRelativeTime } from '../utils/format';
import { awaitingMyDecision } from '../utils/queue';
import { Decision, DecisionDialog } from './approvals/DecisionDialog';
import styles from './views.module.scss';

const ApprovalsView: React.FC = () => {
  const services = useServices();
  const { access, hasRole } = useRole();
  const data = useExpenseData();
  const money = useMoney();
  const toast = useToast();
  const { navigate } = useNav();

  const [pending, setPending] = React.useState<{ loading: boolean; error?: string; rows: IApproval[] }>({ loading: true, rows: [] });
  const [tick, setTick] = React.useState(0);
  const [decision, setDecision] = React.useState<{ kind: Decision; expense: IExpense } | undefined>(undefined);

  React.useEffect(() => {
    let cancelled = false;
    setPending((p) => ({ ...p, loading: true, error: undefined }));
    services.approvals.pendingFor(access.userId).then((rows) => { if (!cancelled) { setPending({ loading: false, rows }); } })
      .catch((e: unknown) => { if (!cancelled) { setPending({ loading: false, rows: [], error: e instanceof Error ? e.message : 'Could not load your approvals.' }); } });
    return () => { cancelled = true; };
  }, [services, access.userId, tick]);

  const isAdmin = hasRole('Administrator');
  const queue = React.useMemo(
    () => awaitingMyDecision(data.expenses, pending.rows, access.userId, isAdmin),
    [data.expenses, pending.rows, access.userId, isAdmin]
  );
  const total = queue.reduce((sum, e) => sum + e.amount, 0);
  const loading = data.loading || pending.loading;
  const error = data.error || pending.error;

  const columns: Array<IColumn<IExpense>> = [
    { key: 'employee', header: 'Employee', render: (e) => (e.employee ? <PersonAvatar name={e.employee.title} subtitle={e.department ? e.department.title : undefined} /> : '') },
    { key: 'merchant', header: 'Expense', render: (e) => (
      <Button variant="ghost" small onClick={() => navigate('details', e.id)} ariaLabel={'Open expense ' + (e.merchant || e.title)}>{e.merchant || e.title}</Button>
    ) },
    { key: 'category', header: 'Category', render: (e) => (e.category ? e.category.title : '') },
    { key: 'amount', header: 'Amount', align: 'right', render: (e) => money(e.amount) },
    { key: 'waiting', header: 'Waiting', render: (e) => (e.submittedDate ? formatRelativeTime(e.submittedDate) + ' (' + formatDate(e.submittedDate) + ')' : '') },
    { key: 'level', header: 'Level', render: (e) => (e.totalLevels > 0 ? e.currentLevel + ' of ' + e.totalLevels : '') },
    { key: 'checks', header: 'Checks', render: (e) => (
      <span>
        <StatusIcon kind={e.receiptStatus === 'Missing' ? 'warning' : 'ok'} label="Receipt" />{' '}
        <StatusIcon kind={e.policyStatus === 'Flagged' ? 'warning' : 'ok'} label="Policy" />
      </span>
    ) },
    { key: 'actions', header: 'Decision', render: (e) => (
      <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
        <Button small variant="primary" onClick={() => setDecision({ kind: 'approve', expense: e })} ariaLabel={'Approve ' + (e.merchant || e.title)}>Approve</Button>
        <Button small onClick={() => setDecision({ kind: 'return', expense: e })} ariaLabel={'Return ' + (e.merchant || e.title) + ' for changes'}>Return</Button>
        <Button small variant="danger" onClick={() => setDecision({ kind: 'reject', expense: e })} ariaLabel={'Reject ' + (e.merchant || e.title)}>Reject</Button>
      </span>
    ) }
  ];

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}><h1 className={styles.pageTitle}>Approvals</h1></div>
      {error && <ErrorBar message={error} onRetry={() => { data.reload(); setTick((t) => t + 1); }} />}

      <div className={styles.tiles} role="group" aria-label="Approval summary">
        {loading
          ? <div className={styles.tileSkeleton}><Skeleton rows={2} /></div>
          : <KpiTile label={isAdmin ? 'Awaiting approval' : 'Waiting for you'} value={queue.length} sub={money(total)} />}
      </div>

      <Card title={isAdmin ? 'All expenses awaiting approval' : 'Waiting for your decision'}>
        {loading && <Skeleton rows={5} height={28} />}
        {!loading && !error && queue.length === 0 && <EmptyState title="Nothing waiting for you" message="Expenses that need your approval will appear here." />}
        {!loading && queue.length > 0 && <DataTable caption="Expenses waiting for approval" columns={columns} rows={queue} rowKey={(e) => e.id} />}
      </Card>

      <DecisionDialog
        decision={decision ? decision.kind : undefined} expense={decision ? decision.expense : undefined}
        onClose={() => setDecision(undefined)}
        onDone={(message, warnings) => {
          setDecision(undefined);
          toast.show(message);
          warnings.forEach((w) => toast.show(w, 'error'));
          data.reload(); setTick((t) => t + 1);
        }}
      />
    </div>
  );
};

export default ApprovalsView;
