import * as React from 'react';
import {
  Button, Card, DataTable, Dialog, EmptyState, ErrorBar, FormField, IColumn, PersonAvatar, Skeleton, StatusChip, useToast
} from '../../components/common';
import { useRole, useServices } from '../../context/AppContext';
import { useExpenseData, useMoney } from '../../context/ExpenseDataContext';
import { useNav } from '../../context/NavContext';
import { IExpense, IReimbursement, PaymentMethod } from '../../models/types';
import { IPaymentQueue } from '../../services/PaymentService';
import { formatDate } from '../../utils/format';
import { todayIso } from '../../utils/expenseForm';
import { ReasonDialog } from '../details/ReasonDialog';
import styles from './finance.module.scss';

const METHODS: ReadonlyArray<PaymentMethod> = ['Direct Deposit', 'Payroll', 'Check'];
const messageOf = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);

export const ReimbursementsPanel: React.FC = () => {
  const services = useServices();
  const { access, user, can } = useRole();
  const data = useExpenseData();
  const money = useMoney();
  const toast = useToast();
  const { navigate } = useNav();

  const [state, setState] = React.useState<{ loading: boolean; error?: string; queue?: IPaymentQueue }>({ loading: true });
  const [tick, setTick] = React.useState(0);
  const [selected, setSelected] = React.useState<number[]>([]);
  const [scheduleFor, setScheduleFor] = React.useState<number[] | undefined>(undefined);
  const [method, setMethod] = React.useState<PaymentMethod>('Direct Deposit');
  const [day, setDay] = React.useState(todayIso());
  const [busy, setBusy] = React.useState(false);
  const [dialogError, setDialogError] = React.useState<string | undefined>(undefined);
  const [payRow, setPayRow] = React.useState<IReimbursement | undefined>(undefined);
  const [cancelRow, setCancelRow] = React.useState<IReimbursement | undefined>(undefined);

  React.useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    services.payments.loadQueue(access).then((queue) => { if (!cancelled) { setState({ loading: false, queue }); } })
      .catch((e: unknown) => { if (!cancelled) { setState({ loading: false, error: messageOf(e, 'Could not load reimbursements.') }); } });
    return () => { cancelled = true; };
  }, [services, access, tick]);

  const refresh = (): void => { setTick((t) => t + 1); data.reload(); };
  const byId = React.useMemo(() => {
    const m: { [id: number]: IExpense } = {};
    data.expenses.forEach((e) => { m[e.id] = e; });
    return m;
  }, [data.expenses]);

  const queue = state.queue;
  const awaiting = queue ? queue.awaiting : [];
  const mayPayExpense = (e: IExpense): boolean => can('schedule', 'reimbursement', { employeeId: e.employee ? e.employee.id : undefined, status: e.status });
  const payable = awaiting.filter(mayPayExpense);
  const selectedPayable = selected.filter((id) => payable.some((e) => e.id === id));
  const selectedTotal = payable.filter((e) => selectedPayable.indexOf(e.id) >= 0).reduce((s, e) => s + e.amount, 0);

  const toggle = (id: number): void => setSelected((s) => (s.indexOf(id) >= 0 ? s.filter((x) => x !== id) : s.concat([id])));
  const allSelected = payable.length > 0 && selectedPayable.length === payable.length;

  const confirmSchedule = (): void => {
    if (!scheduleFor) { return; }
    if (!day) { setDialogError('Choose the payment date.'); return; }
    setBusy(true); setDialogError(undefined);
    services.payments.schedule(access, scheduleFor, method, day, money).then((outcomes) => {
      const failed = outcomes.filter((o) => !o.ok);
      const done = outcomes.length - failed.length;
      if (done > 0) { toast.show(done + ' reimbursement' + (done === 1 ? '' : 's') + ' scheduled.'); }
      setSelected((s) => s.filter((id) => failed.some((f) => f.expenseId === id)));
      if (failed.length === 0) { setScheduleFor(undefined); } else {
        setScheduleFor(failed.map((f) => f.expenseId));
        setDialogError(failed.length + ' could not be scheduled: ' + failed.map((f) => '#' + f.expenseId + ' ' + (f.message || '')).join('; '));
      }
      refresh();
    }).catch((e: unknown) => setDialogError(messageOf(e, 'Could not schedule.')))
      .then(() => setBusy(false), () => setBusy(false));
  };

  const confirmPaid = (): void => {
    const row = payRow;
    if (!row || !user) { return; }
    setBusy(true); setDialogError(undefined);
    services.payments.markPaid(access, user, row.id, money).then((r) => {
      setPayRow(undefined); toast.show('Marked as paid.'); r.warnings.forEach((w) => toast.show(w, 'error')); refresh();
    }).catch((e: unknown) => setDialogError(messageOf(e, 'Could not mark as paid.')))
      .then(() => setBusy(false), () => setBusy(false));
  };

  const confirmCancel = (reason: string): void => {
    const row = cancelRow;
    if (!row) { return; }
    setBusy(true); setDialogError(undefined);
    services.payments.cancelSchedule(access, row.id, reason).then(() => { setCancelRow(undefined); toast.show('Scheduled payment cancelled.'); refresh(); })
      .catch((e: unknown) => setDialogError(messageOf(e, 'Could not cancel.')))
      .then(() => setBusy(false), () => setBusy(false));
  };

  const openLink = (id: number | undefined, text: string): React.ReactNode => (
    id === undefined ? text : <Button variant="ghost" small onClick={() => navigate('details', id)} ariaLabel={'Open expense ' + text}>{text}</Button>
  );

  const awaitingColumns: Array<IColumn<IExpense>> = [
    { key: 'select', header: 'Select', hideHeader: true, render: (e) => (
      <input type="checkbox" aria-label={'Select ' + (e.merchant || e.title)} disabled={!mayPayExpense(e)} checked={selectedPayable.indexOf(e.id) >= 0} onChange={() => toggle(e.id)} />
    ) },
    { key: 'employee', header: 'Employee', render: (e) => (e.employee ? <PersonAvatar name={e.employee.title} /> : '') },
    { key: 'expense', header: 'Expense', render: (e) => openLink(e.id, e.merchant || e.title) },
    { key: 'approved', header: 'Approved', render: (e) => formatDate(e.approvedDate) },
    { key: 'amount', header: 'Amount', align: 'right', render: (e) => money(e.amount) },
    { key: 'act', header: 'Action', render: (e) => (
      <Button small disabled={!mayPayExpense(e)} title={mayPayExpense(e) ? undefined : 'You cannot pay your own expense.'} onClick={() => { setDialogError(undefined); setScheduleFor([e.id]); }}>Schedule</Button>
    ) }
  ];

  const rbRows = queue ? queue.reimbursements : [];
  const open = rbRows.filter((r) => r.status !== 'Paid' && r.status !== 'Cancelled');
  const paid = rbRows.filter((r) => r.status === 'Paid');
  const mayActOn = (r: IReimbursement): boolean => {
    const e = r.expenseId !== undefined ? byId[r.expenseId] : undefined;
    return can('mark_paid', 'reimbursement', { employeeId: r.payee ? r.payee.id : (e && e.employee ? e.employee.id : undefined), status: 'Approved' });
  };
  const rbColumns = (withActions: boolean): Array<IColumn<IReimbursement>> => {
    const cols: Array<IColumn<IReimbursement>> = [
      { key: 'payee', header: 'Payee', render: (r) => (r.payee ? <PersonAvatar name={r.payee.title} /> : '') },
      { key: 'expense', header: 'Expense', render: (r) => openLink(r.expenseId, r.expenseId !== undefined && byId[r.expenseId] ? (byId[r.expenseId].merchant || byId[r.expenseId].title) : 'Expense #' + (r.expenseId || '')) },
      { key: 'amount', header: 'Amount', align: 'right', render: (r) => money(r.amount) },
      { key: 'method', header: 'Method', render: (r) => r.paymentMethod || '' },
      { key: 'date', header: withActions ? 'Scheduled' : 'Paid', render: (r) => formatDate(withActions ? r.scheduledDate : r.paidDate) },
      { key: 'batch', header: 'Batch', render: (r) => r.batchId },
      { key: 'status', header: 'Status', render: (r) => <StatusChip status={r.status} /> }
    ];
    if (withActions) {
      cols.push({ key: 'act', header: 'Action', render: (r) => (
        <span className={styles.rowActions}>
          <Button small variant="primary" disabled={!mayActOn(r)} title={mayActOn(r) ? undefined : 'You cannot pay your own expense.'} onClick={() => { setDialogError(undefined); setPayRow(r); }}>Mark paid</Button>
          {r.status === 'Scheduled' && <Button small disabled={!mayActOn(r)} onClick={() => { setDialogError(undefined); setCancelRow(r); }}>Cancel</Button>}
        </span>
      ) });
    }
    return cols;
  };

  if (state.loading && !queue) { return <Card><Skeleton rows={6} height={30} /></Card>; }
  if (state.error && !queue) { return <ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} />; }

  return (
    <>
      {state.error && <ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} />}

      <div className={styles.section}>
        <Card title="Ready to schedule">
          {awaiting.length === 0 ? <EmptyState title="Nothing to schedule" message="Approved expenses waiting for a payment date will appear here." /> : (
            <>
              <div className={styles.toolbar}>
                <label className={styles.selectAll}>
                  <input type="checkbox" checked={allSelected} disabled={payable.length === 0} onChange={() => setSelected(allSelected ? [] : payable.map((e) => e.id))} />
                  Select all ({payable.length})
                </label>
                <Button variant="primary" disabled={selectedPayable.length === 0} onClick={() => { setDialogError(undefined); setScheduleFor(selectedPayable); }}>
                  {selectedPayable.length === 0 ? 'Schedule selected' : 'Schedule ' + selectedPayable.length + ' selected (' + money(selectedTotal) + ')'}
                </Button>
              </div>
              <DataTable caption="Approved expenses ready to schedule" columns={awaitingColumns} rows={awaiting} rowKey={(e) => e.id} />
            </>
          )}
        </Card>
      </div>

      <div className={styles.section}>
        <Card title="Scheduled and in progress">
          {open.length === 0 ? <EmptyState title="No scheduled payments" /> : <DataTable caption="Scheduled reimbursements" columns={rbColumns(true)} rows={open} rowKey={(r) => r.id} />}
        </Card>
      </div>

      <Card title="Recently paid">
        {paid.length === 0 ? <EmptyState title="No payments yet" /> : <DataTable caption="Paid reimbursements" columns={rbColumns(false)} rows={paid} rowKey={(r) => r.id} />}
      </Card>

      <Dialog
        open={!!scheduleFor} title="Schedule reimbursement"
        subText={scheduleFor ? scheduleFor.length + ' expense' + (scheduleFor.length === 1 ? '' : 's') + ' will be paid in one batch.' : undefined}
        onDismiss={() => { if (!busy) { setScheduleFor(undefined); } }}
        footer={<><Button onClick={() => setScheduleFor(undefined)} disabled={busy}>Back</Button><Button variant="primary" onClick={confirmSchedule} disabled={busy}>{busy ? 'Scheduling...' : 'Schedule'}</Button></>}
      >
        {dialogError && <ErrorBar message={dialogError} />}
        <FormField id="ef-pay-method" label="Payment method" required>
          {(aria, cls) => (
            <select {...aria} className={cls} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          )}
        </FormField>
        <FormField id="ef-pay-date" label="Payment date" required>
          {(aria, cls) => <input {...aria} className={cls} type="date" value={day} onChange={(e) => setDay(e.target.value)} />}
        </FormField>
      </Dialog>

      <Dialog
        open={!!payRow} title="Mark as paid?"
        subText={payRow ? money(payRow.amount) + (payRow.payee ? ' to ' + payRow.payee.title : '') + '. The expense becomes Reimbursed and the employee is notified.' : undefined}
        onDismiss={() => { if (!busy) { setPayRow(undefined); } }}
        footer={<><Button onClick={() => setPayRow(undefined)} disabled={busy}>Back</Button><Button variant="primary" onClick={confirmPaid} disabled={busy}>{busy ? 'Working...' : 'Mark paid'}</Button></>}
      >
        {dialogError && <ErrorBar message={dialogError} />}
      </Dialog>

      <ReasonDialog
        open={!!cancelRow} title="Cancel this scheduled payment?" label="Reason" confirmLabel="Cancel payment" danger busy={busy} error={dialogError}
        subText="The expense stays Approved and returns to the waiting list."
        onDismiss={() => { if (!busy) { setCancelRow(undefined); } }} onConfirm={confirmCancel}
      />
    </>
  );
};
