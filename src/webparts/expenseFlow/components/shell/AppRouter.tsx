import * as React from 'react';
import { useRole } from '../../context/AppContext';
import { useNav } from '../../context/NavContext';
import { canSee } from '../../core/permissions';
import HomeView from '../../views/HomeView';
import ExpensesView from '../../views/ExpensesView';
import NewExpenseView from '../../views/NewExpenseView';
import DetailsView from '../../views/DetailsView';
import ApprovalsView from '../../views/ApprovalsView';
import ReportsView from '../../views/ReportsView';
import SettingsView from '../../views/SettingsView';
import { Notice } from '../common';

/** Picks the screen. A view the user's roles do not allow falls back to Home. */
export const AppRouter: React.FC = () => {
  const { nav } = useNav();
  const { roles, notice } = useRole();

  let view: React.ReactNode;
  switch (nav.view) {
    case 'expenses': view = <ExpensesView />; break;
    case 'new': view = <NewExpenseView />; break;
    case 'details': view = <DetailsView />; break;
    case 'approvals': view = canSee(roles, 'nav_approvals') ? <ApprovalsView /> : <HomeView />; break;
    case 'reports': view = canSee(roles, 'nav_reports') ? <ReportsView /> : <HomeView />; break;
    case 'settings': view = canSee(roles, 'nav_settings') ? <SettingsView /> : <HomeView />; break;
    default: view = <HomeView />;
  }
  return (
    <>
      {notice && <div style={{ padding: '16px 32px 0' }}><Notice>{notice}</Notice></div>}
      {view}
    </>
  );
};
