import * as React from 'react';
import { Card, DataTable, EmptyState, ErrorBar, IColumn, PersonAvatar, Skeleton } from '../components/common';
import { useExpenseData, useMoney } from '../context/ExpenseDataContext';
import { useNav } from '../context/NavContext';
import { IExpense } from '../models/types';
import { expenseColumns } from './HomeView';
import styles from './views.module.scss';

/** Every expense this user may see (own, their reports', or the Finance / admin scope). */
const ExpensesView: React.FC = () => {
  const data = useExpenseData();
  const money = useMoney();
  const { navigate } = useNav();

  const employeeColumn: IColumn<IExpense> =
    { key: 'employee', header: 'Employee', render: (e) => <PersonAvatar name={e.employee ? e.employee.title : 'Unknown'} subtitle={e.department ? e.department.title : undefined} /> };
  const columns: Array<IColumn<IExpense>> = [employeeColumn].concat(expenseColumns(money));

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}><h1 className={styles.pageTitle}>Expenses</h1></div>
      {data.error && <ErrorBar message={data.error} onRetry={data.reload} />}
      <Card>
        {data.loading && <Skeleton rows={6} height={28} />}
        {!data.loading && data.expenses.length === 0 && !data.error && <EmptyState title="No expenses to show" message="Expenses you are allowed to see will appear here." />}
        {!data.loading && data.expenses.length > 0 && (
          <DataTable
            caption="Expenses"
            columns={columns}
            rows={data.expenses}
            rowKey={(e) => e.id}
            onRowClick={(e) => navigate('details', e.id)}
            rowLabel={(e) => 'Open expense ' + (e.merchant || e.title)}
          />
        )}
      </Card>
    </div>
  );
};

export default ExpensesView;
