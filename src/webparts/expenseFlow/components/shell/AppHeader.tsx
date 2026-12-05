import * as React from 'react';
import { Icon } from '@fluentui/react/lib/Icon';
import styles from './shell.module.scss';
import { KpiTile } from '../common';
import { useExpenseData, useMoney } from '../../context/ExpenseDataContext';
import { headerKpis } from '../../utils/summaries';

export interface IAppHeaderProps {
  height: number;
  /** Fixed to the window (view mode) or in normal flow (edit mode). */
  inFlow?: boolean;
  isSiteOwner: boolean;
  editBarOpen: boolean;
  onEditPage: () => void;
}

export const AppHeader: React.FC<IAppHeaderProps> = ({ height, inFlow, isSiteOwner, editBarOpen, onEditPage }) => {
  const data = useExpenseData();
  const money = useMoney();
  // Counts come only from expenses this user is allowed to see.
  const kpis = React.useMemo(() => headerKpis(data.expenses), [data.expenses]);
  const dash = '\u2013';
  const v = (value: string | number): string | number => (data.loading ? dash : value);

  return (
    <header className={inFlow ? styles.header + ' ' + styles.headerFlow : styles.header} style={{ height }}>
      <div className={styles.brand}>
        <span className={styles.logo} aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 6h16v14H5zM5 10h16M9 15h4" /></svg>
        </span>
        <div className={styles.brandText}>
          <h1 className={styles.brandName}>ExpenseFlow</h1>
          <span className={styles.brandSub}>Employee Expense Management</span>
          <span className={styles.tagline}>Submit fast. Approve faster. Get reimbursed.</span>
        </div>
      </div>
      <div className={styles.kpis} role="group" aria-label="Summary">
        <KpiTile compact label="Awaiting Approval" value={v(kpis.awaitingApproval)} />
        <KpiTile compact label="Submitted This Month" value={v(money(kpis.submittedThisMonth))} />
        <KpiTile compact label="Missing Receipts" value={v(kpis.missingReceipts)} />
        <KpiTile compact label="Policy Flags" value={v(kpis.policyFlags)} />
      </div>
      {isSiteOwner && (
        <button type="button" className={styles.headerButton} aria-pressed={editBarOpen} onClick={onEditPage}>
          <Icon iconName="Edit" aria-hidden="true" /> Edit page
        </button>
      )}
    </header>
  );
};
