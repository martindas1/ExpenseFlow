import * as React from 'react';
import { Button, Card, IColumn, Notice, useToast } from '../../components/common';
import { useRole, useServices } from '../../context/AppContext';
import { useMoney } from '../../context/ExpenseDataContext';
import { classifyAutomation } from '../../core/automation';
import { AutomationRuleType } from '../../models/types';
import { IAdminRow } from '../../services/AdminEditService';
import { IRunReport } from '../../services/AutomationRunner';
import { formatDateTime } from '../../utils/format';
import { EntityEditor } from './EntityEditor';
import styles from './settings.module.scss';

const howItRuns = (r: IAdminRow): string => {
  const cls = classifyAutomation({
    id: r.id, title: String(r.values.Title), ruleType: (String(r.values.RuleType) || 'Notification') as AutomationRuleType,
    triggerEvent: String(r.values.TriggerEvent || ''), actionType: '', thresholdAmount: undefined, category: undefined,
    delayHours: undefined, ruleOrder: 0, isActive: r.values.IsActive === true, conditionJson: '', actionConfig: ''
  });
  return cls.mode === 'on-demand' ? 'On demand (Run now)' : 'Not run: ' + cls.note;
};

export const AutomationsTab: React.FC = () => {
  const services = useServices();
  const { access } = useRole();
  const money = useMoney();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [report, setReport] = React.useState<IRunReport | undefined>(undefined);
  const [error, setError] = React.useState<string | undefined>(undefined);

  const run = (): void => {
    setBusy(true); setError(undefined);
    services.automationRunner.run(access, money).then((r) => { setReport(r); toast.show('Automations ran.'); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'The run failed.'))
      .then(() => setBusy(false), () => setBusy(false));
  };

  const columns: Array<IColumn<IAdminRow>> = [{ key: 'how', header: 'How it runs', render: (r) => howItRuns(r) }];

  return (
    <>
      <div className={styles.section}>
        <Card title="Run automations now" actions={<Button variant="primary" onClick={run} disabled={busy}>{busy ? 'Running...' : 'Run automations now'}</Button>}>
          <Notice>This web part only works while a page showing it is open. Nothing here runs by itself or on a timer: reminders and re-routing happen when you press this button.</Notice>
          <p className={styles.help}>It routes expenses stuck in &quot;Submitted&quot; and sends the reminders that active Reminder rules say are due (up to 50 per run).</p>
          {error && <Notice>{error}</Notice>}
          {report && (
            <div role="status">
              <p><strong>Last run:</strong> {formatDateTime(report.ranAt)}</p>
              <ul className={styles.report}>
                <li>{report.routed} stuck expense{report.routed === 1 ? '' : 's'} routed.</li>
                <li>{report.remindersSent} reminder{report.remindersSent === 1 ? '' : 's'} sent.</li>
                {report.idsFixed > 0 && <li>{report.idsFixed} ExpenseID value{report.idsFixed === 1 ? '' : 's'} corrected.</li>}
                {report.routeFailures.map((f) => <li key={f.expenseId}>Expense #{f.expenseId} could not be routed: {f.reason}</li>)}
                {report.skippedRules.map((s) => <li key={s.title}>Rule &quot;{s.title}&quot; was not run: {s.note}</li>)}
                {report.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </div>
          )}
        </Card>
      </div>
      <EntityEditor entity="automations" extraColumns={columns} />
    </>
  );
};
