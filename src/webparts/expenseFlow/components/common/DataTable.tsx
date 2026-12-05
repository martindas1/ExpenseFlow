import * as React from 'react';
import styles from './ui.module.scss';

export interface IColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  align?: 'left' | 'right';
  /** Hide the header text visually (kept for screen readers). */
  hideHeader?: boolean;
}

export interface IDataTableProps<T> {
  /** Accessible table name. */
  caption: string;
  columns: ReadonlyArray<IColumn<T>>;
  rows: ReadonlyArray<T>;
  rowKey: (row: T) => string | number;
  /** Makes rows clickable and keyboard-activatable (Enter / Space). */
  onRowClick?: (row: T) => void;
  rowLabel?: (row: T) => string;
}

export function DataTable<T>(props: IDataTableProps<T>): React.ReactElement {
  const { caption, columns, rows, rowKey, onRowClick, rowLabel } = props;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className={styles.srOnly}>{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.align === 'right' ? styles.right : undefined}>
                {c.hideHeader ? <span className={styles.srOnly}>{c.header}</span> : c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className={onRowClick ? styles.clickRow : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              aria-label={onRowClick && rowLabel ? rowLabel(row) : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e: React.KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(row); }
              } : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} className={c.align === 'right' ? styles.right : undefined}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
