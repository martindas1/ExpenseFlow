import * as React from 'react';
import styles from './shell.module.scss';
import { useRole } from '../../context/AppContext';
import { useNav, ViewName } from '../../context/NavContext';
import { canSee } from '../../core/permissions';
import { APP_VERSION } from '../../version';

type Nav = 'nav_approvals' | 'nav_reports' | 'nav_settings';
interface INavItem { view: ViewName; label: string; icon: React.ReactNode; requires?: Nav; }

const svg = (children: React.ReactNode): React.ReactNode => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);

export const NAV_ITEMS: ReadonlyArray<INavItem> = [
  { view: 'home', label: 'Home', icon: svg(<path d="M3 9.5L10 3l7 6.5V17H3z" />) },
  { view: 'expenses', label: 'Expenses', icon: svg(<path d="M5 3h10v14H5zM8 7h4M8 10h4M8 13h3" />) },
  { view: 'approvals', label: 'Approvals', requires: 'nav_approvals', icon: svg(<path d="M4 10.5l4 4 8-9" />) },
  { view: 'reports', label: 'Reports', requires: 'nav_reports', icon: svg(<path d="M4 16V9M10 16V4M16 16v-5" />) },
  { view: 'settings', label: 'Settings', requires: 'nav_settings', icon: svg(<g><circle cx="10" cy="10" r="2.5" /><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" /></g>) }
];

/** Navigation items the given roles may see. Pure, exported for tests. */
export function visibleNav(roles: Parameters<typeof canSee>[0]): ReadonlyArray<INavItem> {
  return NAV_ITEMS.filter((i) => !i.requires || canSee(roles, i.requires));
}

/** Which top-level nav item is highlighted for the current view. */
function activeFor(view: ViewName): ViewName {
  return view === 'new' || view === 'details' ? 'home' : view;
}

export const Sidebar: React.FC<{ companyName: string }> = ({ companyName }) => {
  const { roles } = useRole();
  const { nav, navigate } = useNav();
  const active = activeFor(nav.view);
  return (
    <aside className={styles.sidebar} aria-label="Sidebar">
      <p className={styles.company}>{companyName}</p>
      <nav aria-label="Main">
        <div className={styles.nav}>
          {visibleNav(roles).map((item) => (
            <button
              key={item.view}
              type="button"
              className={item.view === active ? styles.navItem + ' ' + styles.navActive : styles.navItem}
              aria-current={item.view === active ? 'page' : undefined}
              title={item.label}
              onClick={() => navigate(item.view)}
            >
              <span className={styles.navIcon}>{item.icon}</span>
              <span className={styles.navLabel}>{item.label}</span>
            </button>
          ))}
        </div>
      </nav>
      <p className={styles.sidebarFoot}>Built for a smarter way to work.</p>
      <p className={styles.version} title={'ExpenseFlow version ' + APP_VERSION}>Version {APP_VERSION}</p>
    </aside>
  );
};
