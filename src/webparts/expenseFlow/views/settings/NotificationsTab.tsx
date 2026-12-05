import * as React from 'react';
import { Button, Card, EmptyState, ErrorBar, Skeleton, useToast } from '../../components/common';
import { useRole, useServices } from '../../context/AppContext';
import { useNav } from '../../context/NavContext';
import { INotification } from '../../models/types';
import { formatDateTime } from '../../utils/format';
import styles from './settings.module.scss';

const SHOW = 100;

/** The signed-in user's OWN notifications. A person only ever reads their own (filtered by recipient in the query). */
export const NotificationsTab: React.FC = () => {
  const services = useServices();
  const { access } = useRole();
  const toast = useToast();
  const { navigate } = useNav();
  const [state, setState] = React.useState<{ loading: boolean; error?: string; items: INotification[] }>({ loading: true, items: [] });
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    services.notifications.forUser(access.userId).then((items) => { if (!cancelled) { setState({ loading: false, items: items.slice(0, SHOW) }); } })
      .catch((e: unknown) => { if (!cancelled) { setState({ loading: false, items: [], error: e instanceof Error ? e.message : 'Could not load notifications.' }); } });
    return () => { cancelled = true; };
  }, [services, access.userId, tick]);

  const unread = state.items.filter((n) => !n.isRead);
  const markAll = (): void => {
    services.notifications.markManyRead(access.userId, unread.map((n) => n.id)).then(() => { toast.show('All marked as read.'); setTick((t) => t + 1); })
      .catch(() => toast.show('Could not mark them as read.', 'error'));
  };
  const open = (n: INotification): void => {
    if (!n.isRead) { services.notifications.markRead(access.userId, n.id).catch(() => undefined); }
    if (n.expenseId !== undefined) { navigate('details', n.expenseId); } else { setTick((t) => t + 1); }
  };

  return (
    <Card title="My notifications" actions={<Button small disabled={unread.length === 0} onClick={markAll}>Mark all as read</Button>}>
      {state.error && <ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} />}
      {state.loading && <Skeleton rows={4} height={44} />}
      {!state.loading && !state.error && state.items.length === 0 && <EmptyState title="No notifications" message="You will be told here when an expense needs you or its status changes." />}
      {!state.loading && state.items.length > 0 && (
        <>
          <p className={styles.muted} role="status">{unread.length} unread</p>
          <ul className={styles.list} aria-label="Notifications">
            {state.items.map((n) => (
              <li key={n.id} className={n.isRead ? styles.notice : styles.notice + ' ' + styles.noticeUnread}>
                <div>
                  <div className={styles.noticeTitle}>{!n.isRead && <span className={styles.tag + ' ' + styles.tagOn}>Unread</span>} {n.title || n.type}</div>
                  <div>{n.message}</div>
                  <div className={styles.noticeMeta}>{n.type}, {formatDateTime(n.sentDate)}</div>
                </div>
                <Button small onClick={() => open(n)} ariaLabel={(n.actionLabel || 'Open') + ': ' + (n.title || n.type)}>{n.actionLabel || 'Open'}</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
};
