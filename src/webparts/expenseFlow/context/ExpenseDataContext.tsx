import * as React from 'react';
import { IExpense } from '../models/types';
import { useRole, useServices } from './AppContext';
import { formatMoney } from '../utils/format';

export interface IExpenseData {
  loading: boolean;
  error: string | undefined;
  /** ONLY expenses this user may see (filtered in the service layer). */
  expenses: ReadonlyArray<IExpense>;
  reload: () => void;
}

const ExpenseDataContext = React.createContext<IExpenseData>({ loading: true, error: undefined, expenses: [], reload: () => undefined });
export function useExpenseData(): IExpenseData { return React.useContext(ExpenseDataContext); }

/** One shared fetch for the header tiles and the screens. Waits until the role is resolved. */
export const ExpenseDataProvider: React.FC = ({ children }) => {
  const services = useServices();
  const role = useRole();
  const [state, setState] = React.useState<{ loading: boolean; error?: string; expenses: IExpense[] }>({ loading: true, expenses: [] });
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    if (role.loading) { return undefined; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    services.expenses.listVisible(role.access, { lite: true }).then((expenses) => {
      if (!cancelled) { setState({ loading: false, expenses }); }
    }).catch((e: unknown) => {
      if (!cancelled) { setState({ loading: false, expenses: [], error: e instanceof Error ? e.message : 'Could not load expenses.' }); }
    });
    return () => { cancelled = true; };
  }, [services, role.loading, role.access, tick]);

  const value = React.useMemo<IExpenseData>(() => ({
    loading: state.loading || role.loading, error: state.error, expenses: state.expenses, reload: () => setTick((t) => t + 1)
  }), [state, role.loading]);
  return <ExpenseDataContext.Provider value={value}>{children}</ExpenseDataContext.Provider>;
};

/** Money / date helpers bound to the DefaultCurrency setting. */
export function useMoney(): (amount: number) => string {
  const role = useRole();
  const currency = role.settings.defaultCurrency;
  return React.useCallback((amount: number) => formatMoney(amount, currency), [currency]);
}
