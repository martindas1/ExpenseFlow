import * as React from 'react';
import styles from './ui.module.scss';
import { initials } from '../../utils/format';

const cx = (...names: Array<string | false | undefined>): string => names.filter((n) => !!n).join(' ');

/* ------------------------------------------------------------------ Card */
export interface ICardProps { title?: string; actions?: React.ReactNode; className?: string; }
export const Card: React.FC<ICardProps> = ({ title, actions, className, children }) => (
  <section className={cx(styles.card, className)}>
    {(title || actions) && (
      <div className={styles.cardHeader}>
        {title && <h2 className={styles.cardTitle}>{title}</h2>}
        {actions}
      </div>
    )}
    {children}
  </section>
);

/* ------------------------------------------------------------------ KpiTile */
export interface IKpiTileProps { label: string; value: string | number; sub?: string; compact?: boolean; }
export const KpiTile: React.FC<IKpiTileProps> = ({ label, value, sub, compact }) => (
  <div className={cx(styles.kpi, compact && styles.kpiCompact)}>
    <span className={styles.kpiLabel}>{label}</span>
    <span className={styles.kpiValue}>{value}</span>
    {sub && <span className={styles.kpiSub}>{sub}</span>}
  </div>
);

/* ------------------------------------------------------------------ Button */
export interface IButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  small?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
  title?: string;
  ariaLabel?: string;
  onClick?: () => void;
}
export const Button: React.FC<IButtonProps> = ({ variant = 'secondary', small, disabled, type = 'button', title, ariaLabel, onClick, children }) => (
  <button
    type={type}
    className={cx(styles.button, styles[variant], small && styles.small)}
    disabled={disabled}
    title={title}
    aria-label={ariaLabel}
    onClick={onClick}
  >
    {children}
  </button>
);

/* ------------------------------------------------------------------ StatusChip */
const CHIP_CLASS: { [status: string]: string } = {
  Draft: styles.chipGrey,
  Submitted: styles.chipBlue,
  'Awaiting Approval': styles.chipAmber,
  Approved: styles.chipGreen,
  Reimbursed: styles.chipTeal,
  Rejected: styles.chipRed,
  'Returned for Changes': styles.chipOrange,
  'Missing Receipt': styles.chipRedOutline,
  'Policy Flag': styles.chipAmberOutline,
  Scheduled: styles.chipBlue,
  Processing: styles.chipAmber,
  Paid: styles.chipTeal,
  Failed: styles.chipRed,
  Cancelled: styles.chipGrey,
  Pending: styles.chipGrey,
  Delegated: styles.chipBlue
};
export const StatusChip: React.FC<{ status: string }> = ({ status }) => (
  <span className={cx(styles.chip, CHIP_CLASS[status] || styles.chipGrey)}>{status}</span>
);

/* ------------------------------------------------------------------ StatusIcon */
export type StatusIconKind = 'ok' | 'warning' | 'fail';
const ICON_TEXT: { [k in StatusIconKind]: string } = { ok: 'OK', warning: 'Warning', fail: 'Failed' };
/** Tick, warning triangle or cross: three different shapes, plus an accessible name. */
export const StatusIcon: React.FC<{ kind: StatusIconKind; label?: string }> = ({ kind, label }) => {
  const name = label ? label + ': ' + ICON_TEXT[kind] : ICON_TEXT[kind];
  const cls = kind === 'ok' ? styles.iconOk : kind === 'warning' ? styles.iconWarn : styles.iconFail;
  return (
    <span className={cx(styles.statusIcon, cls)} role="img" aria-label={name} title={name}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
        {kind === 'ok' && <path d="M3 9.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
        {kind === 'warning' && (<g><path d="M9 2.5L16.5 15.5H1.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><path d="M9 7v4M9 13v.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></g>)}
        {kind === 'fail' && <path d="M4 4l10 10M14 4L4 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}
      </svg>
    </span>
  );
};

/* ------------------------------------------------------------------ PersonAvatar */
export interface IPersonAvatarProps { name: string; subtitle?: string; hideName?: boolean; }
export const PersonAvatar: React.FC<IPersonAvatarProps> = ({ name, subtitle, hideName }) => (
  <span className={styles.person}>
    <span className={styles.avatar} aria-hidden={!hideName} role={hideName ? 'img' : undefined} aria-label={hideName ? name : undefined}>{initials(name)}</span>
    {!hideName && (
      <span className={styles.personText}>
        <span className={styles.personName}>{name}</span>
        {subtitle && <span className={styles.personSub}>{subtitle}</span>}
      </span>
    )}
  </span>
);

const range = (n: number): number[] => { const out: number[] = []; for (let i = 0; i < n; i++) { out.push(i); } return out; };

/* ------------------------------------------------------------------ Skeleton */
export const Skeleton: React.FC<{ rows?: number; height?: number }> = ({ rows = 3, height = 20 }) => (
  <div role="status" aria-live="polite" aria-busy="true">
    <span className={styles.srOnly}>Loading</span>
    {range(rows).map((i) => (
      <div key={i} className={styles.skeleton} style={{ height, marginBottom: 10, width: i % 3 === 2 ? '70%' : '100%' }} />
    ))}
  </div>
);

/* ------------------------------------------------------------------ EmptyState */
export const EmptyState: React.FC<{ title: string; message?: string; action?: React.ReactNode }> = ({ title, message, action }) => (
  <div className={styles.empty}>
    <h3 className={styles.emptyTitle}>{title}</h3>
    {message && <p>{message}</p>}
    {action}
  </div>
);

/* ------------------------------------------------------------------ ErrorBar */
export const ErrorBar: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className={styles.errorBar} role="alert">
    <span>{message}</span>
    {onRetry && <Button small onClick={onRetry}>Retry</Button>}
  </div>
);

/** Small amber notice (e.g. role lookup fell back to Employee). */
export const Notice: React.FC = ({ children }) => <div className={styles.notice} role="status">{children}</div>;
