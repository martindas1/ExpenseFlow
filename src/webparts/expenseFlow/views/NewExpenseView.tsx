import * as React from 'react';
import {
  Button, Card, Dialog, EmptyState, ErrorBar, FileUpload, FormField, Notice, Skeleton, useToast
} from '../components/common';
import { useRole, useServices } from '../context/AppContext';
import { useExpenseData, useMoney } from '../context/ExpenseDataContext';
import { useNav } from '../context/NavContext';
import { ICategory, ICostCenter, IExpense, IPolicyRule, IReceiptFile } from '../models/types';
import { IExistingExpense } from '../core/ruleEngine';
import { ISubmissionPlan, planSubmission } from '../core/submission';
import { IRoutingData, ISubmitResult, SubmitRefusedError } from '../services/SubmissionService';
import {
  FormErrors, IExpenseFormValues, hasErrors, parseAmount, todayIso, validateExpenseForm
} from '../utils/expenseForm';
import { LiveChecks } from './newExpense/LiveChecks';
import { SubmitConfirmation } from './newExpense/SubmitConfirmation';
import pageStyles from './views.module.scss';
import styles from './newExpense/newExpense.module.scss';

interface IRefData {
  loading: boolean;
  error: string | undefined;
  categories: ICategory[];
  costCenters: ICostCenter[];
  policyRules: IPolicyRule[];
  routing: IRoutingData | undefined;
}

const emptyValues = (): IExpenseFormValues => ({
  merchant: '', expenseDate: todayIso(), amount: '', taxAmount: '', categoryId: undefined, costCenterId: undefined, notes: ''
});

const messageOf = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);

const NewExpenseView: React.FC = () => {
  const services = useServices();
  const role = useRole();
  const data = useExpenseData();
  const money = useMoney();
  const toast = useToast();
  const { nav, navigate } = useNav();
  const editId = nav.view === 'new' ? nav.expenseId : undefined;
  const { access, user, settings } = role;

  const [ref, setRef] = React.useState<IRefData>({ loading: true, error: undefined, categories: [], costCenters: [], policyRules: [], routing: undefined });
  const [reloadTick, setReloadTick] = React.useState(0);
  const [values, setValues] = React.useState<IExpenseFormValues>(emptyValues);
  const [errors, setErrors] = React.useState<FormErrors>({});
  const [formError, setFormError] = React.useState<string | undefined>(undefined);
  const [expenseId, setExpenseId] = React.useState<number | undefined>(undefined);
  const [uploaded, setUploaded] = React.useState<IReceiptFile[]>([]);
  const [pendingFile, setPendingFile] = React.useState<File | undefined>(undefined);
  const [busy, setBusy] = React.useState<'idle' | 'saving' | 'submitting'>('idle');
  const [dirty, setDirty] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [discardOpen, setDiscardOpen] = React.useState(false);
  const [result, setResult] = React.useState<ISubmitResult | undefined>(undefined);
  const [existing, setExisting] = React.useState<IExpense | undefined>(undefined);
  const [loadState, setLoadState] = React.useState<{ loading: boolean; error?: string }>({ loading: editId !== undefined });
  const defaultsApplied = React.useRef(false);
  const summaryRef = React.useRef<HTMLDivElement>(null);

  /* ---- reference data: categories, cost centers, policy rules, routing ---- */
  React.useEffect(() => {
    if (role.loading || !user) { return undefined; }
    let cancelled = false;
    setRef((r) => ({ ...r, loading: true, error: undefined }));
    Promise.all([
      services.categories.list(true), services.costCenters.list(true), services.policyRules.list(true),
      services.submission.loadRoutingData(user)
    ]).then(([categories, costCenters, policyRules, routing]) => {
      if (!cancelled) { setRef({ loading: false, error: undefined, categories, costCenters, policyRules, routing }); }
    }).catch((e: unknown) => {
      if (!cancelled) { setRef((r) => ({ ...r, loading: false, error: messageOf(e, 'Could not load the form data.') })); }
    });
    return () => { cancelled = true; };
  }, [services, role.loading, user, reloadTick]);

  /* ---- editing an existing draft / returned expense ---- */
  React.useEffect(() => {
    if (editId === undefined || role.loading) { return undefined; }
    let cancelled = false;
    setLoadState({ loading: true });
    Promise.all([services.expenses.getById(access, editId), services.receipts.forExpense(editId)]).then(([found, files]) => {
      if (cancelled) { return; }
      if (!found || !found.employee || found.employee.id !== access.userId || (found.status !== 'Draft' && found.status !== 'Returned for Changes')) {
        setLoadState({ loading: false, error: 'This expense cannot be edited. Only your own drafts and returned expenses can be changed.' });
        return;
      }
      defaultsApplied.current = true;
      setExisting(found);
      setExpenseId(found.id);
      setUploaded(files);
      setValues({
        merchant: found.merchant || found.title, expenseDate: found.expenseDate ? found.expenseDate.slice(0, 10) : '',
        amount: found.amount ? String(found.amount) : '', taxAmount: found.taxAmount ? String(found.taxAmount) : '',
        categoryId: found.category ? found.category.id : undefined, costCenterId: found.costCenter ? found.costCenter.id : undefined, notes: found.notes
      });
      setLoadState({ loading: false });
    }).catch((e: unknown) => {
      if (!cancelled) { setLoadState({ loading: false, error: messageOf(e, 'Could not load the expense.') }); }
    });
    return () => { cancelled = true; };
  }, [services, access, editId, role.loading]);

  // Default the cost center from the employee profile, once.
  React.useEffect(() => {
    const profile = ref.routing ? ref.routing.profile : undefined;
    if (!defaultsApplied.current && profile && profile.defaultCostCenter) {
      defaultsApplied.current = true;
      const id = profile.defaultCostCenter.id;
      setValues((v) => (v.costCenterId === undefined ? { ...v, costCenterId: id } : v));
    }
  }, [ref.routing]);

  const profile = ref.routing ? ref.routing.profile : undefined;
  const category = ref.categories.filter((c) => c.id === values.categoryId)[0];
  const costCenters = React.useMemo(() => {
    const deptId = profile && profile.department ? profile.department.id : undefined;
    const inDept = deptId === undefined ? [] : ref.costCenters.filter((c) => c.department && c.department.id === deptId);
    return inDept.length > 0 ? inDept : ref.costCenters;
  }, [ref.costCenters, profile]);

  const amount = parseAmount(values.amount);
  const receiptCount = uploaded.length + (pendingFile ? 1 : 0);

  /* ---- live checks (same pure function the real submit uses) ---- */
  const plan: ISubmissionPlan | undefined = React.useMemo(() => {
    if (!ref.routing || !user) { return undefined; }
    const existing: IExistingExpense[] = data.expenses
      .filter((e) => !!e.employee && e.employee.id === access.userId)
      .map((e) => ({ id: e.id, employeeId: e.employee ? e.employee.id : undefined, merchant: e.merchant, amount: e.amount, expenseDate: e.expenseDate, status: e.status }));
    return planSubmission({
      expenseId, employee: user, merchant: values.merchant, amount: amount === undefined ? 0 : amount,
      expenseDate: values.expenseDate || undefined, categoryId: values.categoryId, notes: values.notes,
      receiptCount, receiptWaived: false, policyOverridden: false,
      categories: ref.categories, policyRules: ref.policyRules, routingRules: ref.routing.rules, routing: ref.routing.context,
      existing, today: new Date()
    });
  }, [ref, user, data.expenses, access.userId, expenseId, values, amount, receiptCount]);

  /* ---- editing ---- */
  const set = <K extends keyof IExpenseFormValues>(key: K, value: IExpenseFormValues[K]): void => {
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
    setFormError(undefined);
    if (errors[key as keyof FormErrors]) { setErrors((e) => { const next = { ...e }; delete next[key as keyof FormErrors]; return next; }); }
  };

  /** Saves the draft (creating it on first save) and uploads a pending receipt. Returns the expense id. */
  const persist = async (): Promise<number> => {
    if (!user) { throw new Error('Could not identify you.'); }
    const saved = await services.submission.saveDraft(access, expenseId, {
      merchant: values.merchant, expenseDate: values.expenseDate, amount, taxAmount: parseAmount(values.taxAmount),
      categoryId: values.categoryId, costCenterId: values.costCenterId,
      departmentId: profile && profile.department ? profile.department.id : undefined, notes: values.notes
    });
    setExpenseId(saved.id);
    if (saved.warning) { toast.show(saved.warning, 'error'); }
    if (pendingFile) {
      try {
        const file = await services.submission.attachReceipt(access, saved.id, pendingFile);
        setUploaded((u) => u.concat([file]));
        setPendingFile(undefined);
      } catch (e) {
        throw new Error('Your draft was saved, but the receipt could not be uploaded: ' + messageOf(e, 'unknown error') + ' Choose the file again to retry.');
      }
    }
    setDirty(false);
    return saved.id;
  };

  const fail = (e: unknown, fallback: string): void => {
    setFormError(messageOf(e, fallback));
    data.reload();
  };

  const showErrors = (found: FormErrors): void => {
    setErrors(found);
    window.setTimeout(() => { if (summaryRef.current) { summaryRef.current.focus(); } }, 0);
  };

  const onSaveDraft = (): void => {
    const found = validateExpenseForm(values, 'draft', category);
    if (hasErrors(found)) { showErrors(found); return; }
    setBusy('saving');
    persist().then(() => { toast.show('Draft saved.'); data.reload(); })
      .catch((e: unknown) => fail(e, 'Could not save the draft.'))
      .then(() => setBusy('idle'), () => setBusy('idle'));
  };

  const onSubmitClick = (): void => {
    const found = validateExpenseForm(values, 'submit', category);
    if (hasErrors(found)) { showErrors(found); return; }
    if (plan && plan.refusal) { setFormError(plan.refusal); return; }
    setErrors({});
    setConfirmOpen(true);
  };

  const onConfirmSubmit = (): void => {
    setConfirmOpen(false);
    if (!user) { return; }
    setBusy('submitting');
    persist()
      .then((id) => services.submission.submit(access, user, id, money))
      .then((r) => { setResult(r); data.reload(); })
      .catch((e: unknown) => {
        fail(e instanceof SubmitRefusedError ? new Error(e.message + ' Your draft is saved.') : e, 'Could not submit the expense.');
      })
      .then(() => setBusy('idle'), () => setBusy('idle'));
  };

  const onRemoveUploaded = (file: IReceiptFile): void => {
    if (expenseId === undefined) { return; }
    services.receipts.remove(access, expenseId, file.id)
      .then(() => setUploaded((u) => u.filter((x) => x.id !== file.id)))
      .catch((e: unknown) => setFormError(messageOf(e, 'Could not remove the receipt.')));
  };

  const leave = (): void => { if (editId !== undefined) { navigate('details', editId); } else { navigate('home'); } };

  const onCancel = (): void => {
    if (dirty || pendingFile) { setDiscardOpen(true); } else { leave(); }
  };

  const startAnother = (): void => {
    setValues(emptyValues()); setErrors({}); setFormError(undefined); setExpenseId(undefined); setUploaded([]);
    setPendingFile(undefined); setDirty(false); setResult(undefined); setExisting(undefined); defaultsApplied.current = false;
    setRef((r) => ({ ...r }));
    // re-apply the profile defaults for the new form
    if (profile && profile.defaultCostCenter) { const id = profile.defaultCostCenter.id; setValues((v) => ({ ...v, costCenterId: id })); defaultsApplied.current = true; }
  };

  /* ---- render ---- */
  if (!role.can('create', 'expense')) {
    return <div className={pageStyles.page}><EmptyState title="You cannot create expenses" message="Your account does not have permission to create expenses." /></div>;
  }
  if (editId !== undefined && loadState.loading) {
    return <div className={pageStyles.page}><Card><Skeleton rows={7} height={34} /></Card></div>;
  }
  if (editId !== undefined && loadState.error) {
    return <div className={pageStyles.page}><ErrorBar message={loadState.error} onRetry={() => navigate('details', editId)} /></div>;
  }
  if (result) {
    return (
      <div className={pageStyles.page}>
        <SubmitConfirmation
          result={result}
          onView={() => navigate('details', result.expense.id)}
          onAnother={startAnother}
          onHome={() => navigate('home')}
        />
      </div>
    );
  }

  const disabled = busy !== 'idle';
  const errorList = Object.keys(errors).map((k) => errors[k as keyof FormErrors] as string);
  const outcomeText = plan && plan.resultingStatus === 'Awaiting Approval'
    ? 'It will be sent to ' + (plan.chain[0].approver ? plan.chain[0].approver.title : 'your approver') + ' for approval.'
    : plan && plan.resultingStatus === 'Missing Receipt' ? 'It will be held until you add a receipt.'
    : plan && plan.resultingStatus === 'Policy Flag' ? 'It will be held for a policy review by a Finance Manager.' : '';

  return (
    <div className={pageStyles.page}>
      <div className={pageStyles.pageHeader}>
        <h1 className={pageStyles.pageTitle}>{existing ? (existing.status === 'Returned for Changes' ? 'Edit and resubmit' : 'Edit expense') : 'New Expense'}</h1>
      </div>

      {existing && existing.status === 'Returned for Changes' && existing.returnReason && (
        <Notice>Returned for changes: {existing.returnReason}</Notice>
      )}
      {!user && !role.loading && <ErrorBar message="We could not identify you, so a new expense cannot be created. Reload the page and try again." />}
      {ref.error && <ErrorBar message={ref.error} onRetry={() => setReloadTick((t) => t + 1)} />}
      {!ref.loading && !ref.error && ref.routing && !ref.routing.profile && (
        <Notice>No employee profile was found for you, so your department, cost center and manager are unknown. You can save drafts, but submitting needs an administrator to set up your profile.</Notice>
      )}

      <div className={styles.layout}>
        <form onSubmit={(e) => e.preventDefault()} noValidate aria-label={existing ? 'Edit expense' : 'New expense'}>
          <Card title="Expense details">
            {ref.loading ? <Skeleton rows={7} height={34} /> : (
              <>
                {errorList.length > 0 && (
                  <div className={styles.summary} role="alert" tabIndex={-1} ref={summaryRef}>
                    <h2>Please fix these before continuing</h2>
                    <ul>{errorList.map((m) => <li key={m}>{m}</li>)}</ul>
                  </div>
                )}
                {formError && <ErrorBar message={formError} />}

                <FormField id="ef-merchant" label="Merchant" required error={errors.merchant}>
                  {(aria, cls) => (
                    <input {...aria} className={cls} type="text" value={values.merchant} maxLength={200} autoComplete="off"
                      onChange={(e) => set('merchant', e.target.value)} />
                  )}
                </FormField>

                <div className={styles.row}>
                  <FormField id="ef-date" label="Expense date" required error={errors.expenseDate}>
                    {(aria, cls) => (
                      <input {...aria} className={cls} type="date" value={values.expenseDate}
                        onChange={(e) => set('expenseDate', e.target.value)} />
                    )}
                  </FormField>
                  <FormField id="ef-category" label="Category" required error={errors.categoryId}>
                    {(aria, cls) => (
                      <select {...aria} className={cls} value={values.categoryId === undefined ? '' : String(values.categoryId)}
                        onChange={(e) => set('categoryId', e.target.value === '' ? undefined : parseInt(e.target.value, 10))}>
                        <option value="">Choose a category</option>
                        {ref.categories.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                      </select>
                    )}
                  </FormField>
                </div>

                <div className={styles.row}>
                  <FormField id="ef-amount" label={'Amount (' + settings.defaultCurrency + ')'} required error={errors.amount}
                    hint={category ? 'Receipt needed above ' + money(category.receiptRequiredAbove) + '.' : undefined}>
                    {(aria, cls) => (
                      <input {...aria} className={cls} type="text" inputMode="decimal" value={values.amount} autoComplete="off"
                        onChange={(e) => set('amount', e.target.value)} />
                    )}
                  </FormField>
                  <FormField id="ef-tax" label="Tax included" error={errors.taxAmount}>
                    {(aria, cls) => (
                      <input {...aria} className={cls} type="text" inputMode="decimal" value={values.taxAmount} autoComplete="off"
                        onChange={(e) => set('taxAmount', e.target.value)} />
                    )}
                  </FormField>
                </div>

                <div className={styles.row}>
                  <FormField id="ef-cc" label="Cost center">
                    {(aria, cls) => (
                      <select {...aria} className={cls} value={values.costCenterId === undefined ? '' : String(values.costCenterId)}
                        onChange={(e) => set('costCenterId', e.target.value === '' ? undefined : parseInt(e.target.value, 10))}>
                        <option value="">None</option>
                        {costCenters.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                      </select>
                    )}
                  </FormField>
                  <div className={styles.deptField}>
                    <span id="ef-dept-label" className={styles.deptLabel}>Department</span>
                    <span className={styles.readonly} aria-labelledby="ef-dept-label">
                      {profile && profile.department ? profile.department.title : 'Not set'}
                    </span>
                  </div>
                </div>

                <FormField id="ef-notes" label="Business purpose / notes" required={!!category && category.requiresBusinessPurpose} error={errors.notes}>
                  {(aria, cls) => (
                    <textarea {...aria} className={cls} rows={3} value={values.notes} onChange={(e) => set('notes', e.target.value)} />
                  )}
                </FormField>
              </>
            )}
          </Card>

          <Card title="Receipt">
            {uploaded.length > 0 && (
              <ul className={styles.receipts} aria-label="Uploaded receipts">
                {uploaded.map((f) => (
                  <li key={f.id} className={styles.receiptRow}>
                    <span className={styles.receiptName}>{f.name}</span>
                    <Button small onClick={() => onRemoveUploaded(f)} ariaLabel={'Remove ' + f.name}>Remove</Button>
                  </li>
                ))}
              </ul>
            )}
            <FileUpload id="ef-receipt" label={uploaded.length > 0 ? 'Add another file' : 'Receipt file'} file={pendingFile}
              onChange={(f) => { setPendingFile(f); setDirty(true); }} maxMB={settings.receiptMaxMB} />
            <p className={styles.muted}>The file is uploaded when you save the draft or submit.</p>
          </Card>

          <div className={styles.actions}>
            <Button variant="ghost" onClick={onCancel} disabled={disabled}>Cancel</Button>
            <Button onClick={onSaveDraft} disabled={disabled || ref.loading || !user}>{busy === 'saving' ? 'Saving...' : 'Save draft'}</Button>
            <Button variant="primary" onClick={onSubmitClick} disabled={disabled || ref.loading || !user || !!ref.error}>
              {busy === 'submitting' ? 'Submitting...' : existing && existing.status === 'Returned for Changes' ? 'Resubmit' : 'Submit for approval'}
            </Button>
          </div>
        </form>

        <div className={styles.checks}>
          <LiveChecks
            plan={ref.loading ? undefined : plan} hasAmount={amount !== undefined && amount > 0} money={money}
            receiptThreshold={category ? category.receiptRequiredAbove : undefined} hasReceipt={receiptCount > 0}
          />
        </div>
      </div>

      <Dialog
        open={confirmOpen} title="Submit this expense?"
        subText={(values.merchant.trim() || 'Expense') + ' for ' + money(amount === undefined ? 0 : amount) + '. ' + outcomeText}
        onDismiss={() => setConfirmOpen(false)}
        footer={<><Button onClick={() => setConfirmOpen(false)}>Keep editing</Button><Button variant="primary" onClick={onConfirmSubmit}>Submit</Button></>}
      />
      <Dialog
        open={discardOpen} title="Discard this expense?" subText="Changes that are not saved as a draft will be lost."
        onDismiss={() => setDiscardOpen(false)}
        footer={<><Button onClick={() => setDiscardOpen(false)}>Keep editing</Button><Button variant="danger" onClick={leave}>Discard</Button></>}
      />
    </div>
  );
};

export default NewExpenseView;
