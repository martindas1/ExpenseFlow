import * as React from 'react';
import { Button, Card, DataTable, EmptyState, ErrorBar, IColumn, KpiTile, Pagination, Skeleton, StatusChip } from '../components/common';
import { useRole } from '../context/AppContext';
import { useExpenseData, useMoney } from '../context/ExpenseDataContext';
import { useNav } from '../context/NavContext';
import { IExpense } from '../models/types';
import { HOME_BUCKETS, bucketOf } from '../utils/summaries';
import { formatDate } from '../utils/format';
import { pageSlice } from '../utils/paging';
import styles from './views.module.scss';

/** Rows per page on Home: small enough that the screen does not scroll. */
export const HOME_PAGE_SIZE = 5;

export function expenseColumns(money: (n: number) => string): Array<IColumn<IExpense>> {
  return [
    { key: 'date', header: 'Date', render: (e) => formatDate(e.expenseDate) },
    { key: 'merchant', header: 'Merchant', render: (e) => e.merchant || e.title },
    { key: 'category', header: 'Category', render: (e) => (e.category ? e.category.title : '') },
    { key: 'amount', header: 'Amount', align: 'right', render: (e) => money(e.amount) },
    { key: 'status', header: 'Status', render: (e) => <StatusChip status={e.status} /> }
  ];
}

const HomeView: React.FC = () => {
  const { access, can } = useRole();
  const data = useExpenseData();
  const money = useMoney();
  const { navigate } = useNav();

  const mine = React.useMemo(
    () => data.expenses.filter((e) => !!e.employee && e.employee.id === access.userId),
    [data.expenses, access.userId]
  );
  const [page, setPage] = React.useState(1);
  const view = pageSlice(mine, page, HOME_PAGE_SIZE);
  const recent = view.rows;

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>My Expenses</h1>
        {can('create', 'expense') && <Button variant="primary" onClick={() => navigate('new')}>New expense</Button>}
      </div>

      {data.error && <ErrorBar message={data.error} onRetry={data.reload} />}

      <div className={styles.tiles} role="group" aria-label="My expenses by status">
        {HOME_BUCKETS.map((b) => {
          const bucket = bucketOf(mine, b.statuses);
          return data.loading
            ? <div key={b.key} className={styles.tileSkeleton}><Skeleton rows={2} /></div>
            : <KpiTile key={b.key} label={b.key} value={bucket.count} sub={money(bucket.total)} />;
        })}
      </div>

      <Card
        title="Recent Expenses"
        actions={<Button variant="ghost" small onClick={() => navigate('expenses')}>View all</Button>}
      >
        {data.loading && <Skeleton rows={5} height={28} />}
        {!data.loading && recent.length === 0 && !data.error && (
          <EmptyState
            title="No expenses yet"
            message="When you create an expense it will appear here."
            action={can('create', 'expense') ? <Button variant="primary" onClick={() => navigate('new')}>Create your first expense</Button> : undefined}
          />
        )}
        {!data.loading && recent.length > 0 && (
          <DataTable
            caption="Recent expenses"
            columns={expenseColumns(money)}
            rows={recent}
            rowKey={(e) => e.id}
            onRowClick={(e) => navigate('details', e.id)}
            rowLabel={(e) => 'Open expense ' + (e.merchant || e.title)}
          />
        )}
        {!data.loading && <Pagination page={view.page} pages={view.pages} from={view.from} to={view.to} total={view.total} onPage={setPage} label="recent expenses" />}
      </Card>
    </div>
  );
};

export default HomeView;
