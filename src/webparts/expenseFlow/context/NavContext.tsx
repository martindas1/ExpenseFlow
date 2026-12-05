import * as React from 'react';

export type ViewName = 'home' | 'expenses' | 'approvals' | 'reports' | 'settings' | 'new' | 'details';

export interface INavState { view: ViewName; expenseId?: number; /** The screen we came from, for "Back". */ previous?: ViewName; }
export interface INavApi {
  nav: INavState;
  navigate: (view: ViewName, expenseId?: number) => void;
}

export const NavContext = React.createContext<INavApi>({ nav: { view: 'home' }, navigate: () => undefined });
export function useNav(): INavApi { return React.useContext(NavContext); }

export const NavProvider: React.FC = ({ children }) => {
  const [nav, setNav] = React.useState<INavState>({ view: 'home' });
  const navigate = React.useCallback((view: ViewName, expenseId?: number) => {
    setNav((current) => ({ view, expenseId, previous: current.view }));
  }, []);
  const value = React.useMemo(() => ({ nav, navigate }), [nav, navigate]);
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
};
