import * as React from 'react';
import { Tabs } from '../components/common';
import { useRole } from '../context/AppContext';
import { FinanceDashboard } from './finance/FinanceDashboard';
import { ReimbursementsPanel } from './finance/ReimbursementsPanel';
import styles from './views.module.scss';

/** Finance Dashboard + Reimbursements. Reached only through nav_reports (Finance, Finance Manager, Administrator). */
const ReportsView: React.FC = () => {
  const { can } = useRole();
  const tabs = [{ key: 'dashboard', label: 'Dashboard' }].concat(can('schedule', 'reimbursement') ? [{ key: 'reimbursements', label: 'Reimbursements' }] : []);
  const [tab, setTab] = React.useState('dashboard');
  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}><h1 className={styles.pageTitle}>Finance</h1></div>
      <Tabs tabs={tabs} selected={tab} onChange={setTab} label="Finance sections" />
      <div role="tabpanel" aria-labelledby={'tab-' + tab} style={{ paddingTop: 16 }}>
        {tab === 'dashboard' ? <FinanceDashboard /> : <ReimbursementsPanel />}
      </div>
    </div>
  );
};

export default ReportsView;
