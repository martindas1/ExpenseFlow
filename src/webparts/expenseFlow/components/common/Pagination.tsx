import * as React from 'react';
import styles from './ui.module.scss';
import { Button } from './Primitives';

export interface IPaginationProps {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  onPage: (page: number) => void;
  /** Names the list for screen readers, e.g. "expenses". */
  label?: string;
}

/** Previous / Next with a "Showing 1-5 of 12" summary. Renders nothing when everything fits on one page. */
export const Pagination: React.FC<IPaginationProps> = ({ page, pages, from, to, total, onPage, label }) => {
  if (pages <= 1) { return null; }
  const noun = label || 'items';
  const numbers: number[] = [];
  for (let i = 1; i <= pages; i++) { numbers.push(i); }
  return (
    <nav className={styles.pager} aria-label={'Pagination for ' + noun}>
      <span className={styles.pagerSummary} role="status" aria-live="polite">Showing {from}-{to} of {total}</span>
      <div className={styles.pagerButtons}>
        <Button small variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)} ariaLabel={'Previous page of ' + noun}>Previous</Button>
        {numbers.length <= 7 && numbers.map((n) => (
          <button
            key={n} type="button" className={n === page ? styles.pagerNumber + ' ' + styles.pagerCurrent : styles.pagerNumber}
            aria-label={'Page ' + n} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}
          >{n}</button>
        ))}
        {numbers.length > 7 && <span className={styles.pagerSummary}>Page {page} of {pages}</span>}
        <Button small variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)} ariaLabel={'Next page of ' + noun}>Next</Button>
      </div>
    </nav>
  );
};
