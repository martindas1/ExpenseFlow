import * as React from 'react';
import { Card, EmptyState, ErrorBar, KpiTile, Skeleton } from '../../components/common';
import { useRole } from '../../context/AppContext';
import { useExpenseData, useMoney } from '../../context/ExpenseDataContext';
import { financeKpis, monthlySeries, spendBy, weeklyPaid } from '../../utils/finance';
import { headerKpis } from '../../utils/summaries';
import { BarList, DonutChart, MonthlyLineChart, Sparkline } from './Charts';
import styles from './finance.module.scss';

/**
 * Built ONLY from the expenses this user may see (service-layer filtered): Finance sees Approved and
 * Reimbursed, so counts of missing receipts and policy flags are shown only to roles with the full view.
 */
export const FinanceDashboard: React.FC = () => {
  const data = useExpenseData();
  const money = useMoney();
  const { can } = useRole();
  const full = can('view_full', 'dashboard');
  const now = React.useMemo(() => new Date(), []);

  const model = React.useMemo(() => {
    const spendRows = data.expenses.filter((e) => e.status === 'Approved' || e.status === 'Reimbursed');
    return {
      kpis: financeKpis(data.expenses, now),
      header: headerKpis(data.expenses, now),
      byCategory: spendBy(spendRows, 'category'),
      byDepartment: spendBy(spendRows, 'department'),
      monthly: monthlySeries(data.expenses, now, 6),
      weekly: weeklyPaid(data.expenses, now, 8),
      hasSpend: spendRows.length > 0
    };
  }, [data.expenses, now]);

  if (data.error) { return <ErrorBar message={data.error} onRetry={data.reload} />; }
  if (data.loading) { return <Card><Skeleton rows={6} height={32} /></Card>; }
  if (data.expenses.length === 0) { return <Card><EmptyState title="No expenses to report on" message="Approved and reimbursed expenses will appear here." /></Card>; }

  const k = model.kpis;
  return (
    <>
      <div className={styles.tiles} role="group" aria-label="Finance summary">
        <KpiTile label="Approved, awaiting payment" value={k.approvedCount} sub={money(k.approvedTotal)} />
        <KpiTile label="Paid this month" value={k.paidMonthCount} sub={money(k.paidMonthTotal)} />
        <KpiTile label="Average days to reimburse" value={k.avgDaysToPay === undefined ? 'n/a' : k.avgDaysToPay} sub="approval to payment" />
        {full && <KpiTile label="Missing receipts" value={model.header.missingReceipts} />}
        {full && <KpiTile label="Policy flags" value={model.header.policyFlags} />}
      </div>

      <div className={styles.grid}>
        <Card title="Approved spend by category">
          {model.hasSpend ? <DonutChart label="Spend by category" slices={model.byCategory} money={money} /> : <EmptyState title="No approved spend yet" />}
        </Card>
        <Card title="Approved spend by department">
          {model.hasSpend ? <BarList label="Spend by department" slices={model.byDepartment} money={money} /> : <EmptyState title="No approved spend yet" />}
        </Card>
        <Card title="Submitted and reimbursed, last 6 months" className={styles.wide}>
          <MonthlyLineChart series={model.monthly} money={money} />
        </Card>
        <Card title="Paid per week">
          <Sparkline label="Paid per week" values={model.weekly} caption={'Last 8 weeks, newest on the right. This week: ' + money(model.weekly[model.weekly.length - 1])} />
        </Card>
      </div>
    </>
  );
};
