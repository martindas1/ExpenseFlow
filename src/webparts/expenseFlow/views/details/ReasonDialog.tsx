import * as React from 'react';
import { Button, Dialog, ErrorBar, FormField } from '../../components/common';

export interface IReasonDialogProps {
  open: boolean;
  title: string;
  subText?: string;
  label: string;
  confirmLabel: string;
  danger?: boolean;
  /** A reason is optional (e.g. approving). Default: required. */
  optional?: boolean;
  /** Shown inside the dialog when the action failed. */
  error?: string;
  busy?: boolean;
  onConfirm: (reason: string) => void;
  onDismiss: () => void;
}

/** A dialog that needs a written reason (cancel, waive a receipt, override a policy). */
export const ReasonDialog: React.FC<IReasonDialogProps> = ({ open, title, subText, label, confirmLabel, danger, optional, error: failure, busy, onConfirm, onDismiss }) => {
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState<string | undefined>(undefined);
  React.useEffect(() => { if (open) { setReason(''); setError(undefined); } }, [open]);

  const confirm = (): void => {
    if (!optional && reason.replace(/\s+/g, '').length === 0) { setError('A reason is required.'); return; }
    onConfirm(reason.trim());
  };
  return (
    <Dialog
      open={open} title={title} subText={subText} onDismiss={onDismiss}
      footer={<><Button onClick={onDismiss} disabled={busy}>Back</Button><Button variant={danger ? 'danger' : 'primary'} onClick={confirm} disabled={busy}>{busy ? 'Working...' : confirmLabel}</Button></>}
    >
      {failure && <ErrorBar message={failure} />}
      <FormField id="ef-reason" label={label} required={!optional} error={error}>
        {(aria, cls) => <textarea {...aria} className={cls} rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setError(undefined); }} />}
      </FormField>
    </Dialog>
  );
};
