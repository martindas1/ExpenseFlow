import * as React from 'react';
import { IServices } from '../services';
import { IAccess, IAppSettings, IPerson, RoleName } from '../models/types';
import { Action, IExpenseFacts, Resource, can as canDo } from '../core/permissions';
import { employeeOnlyAccess } from '../core/roles';

/** The single PnPjs-backed service set, created once in onInit and passed down through context. */
export const ServicesContext = React.createContext<IServices | undefined>(undefined);

export function useServices(): IServices {
  const value = React.useContext(ServicesContext);
  if (!value) { throw new Error('useServices must be used inside <ServicesContext.Provider>.'); }
  return value;
}

export interface IRoleState {
  loading: boolean;
  access: IAccess;
  roles: ReadonlyArray<RoleName>;
  user: IPerson | undefined;
  /** Shown as a small notice when the role lookup failed (Employee-only fallback). */
  notice: string | undefined;
  settings: IAppSettings;
  hasRole: (role: RoleName) => boolean;
  /** can(action, resource, expenseFacts?) for the current user. */
  can: (action: Action, resource: Resource, expense?: IExpenseFacts) => boolean;
  reload: () => void;
}

const DEFAULT_SETTINGS: IAppSettings = { defaultCurrency: 'USD', receiptMaxMB: 10, aiEnabled: false, aiMode: '', aiBlockedActions: [] };

const RoleContext = React.createContext<IRoleState | undefined>(undefined);

export const RoleProvider: React.FC<{ isSiteOwner: boolean }> = ({ isSiteOwner, children }) => {
  const services = useServices();
  const [tick, setTick] = React.useState(0);
  const [state, setState] = React.useState<{ loading: boolean; access: IAccess; user?: IPerson; notice?: string; settings: IAppSettings }>({
    loading: true, access: employeeOnlyAccess(0), settings: DEFAULT_SETTINGS
  });

  React.useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    Promise.all([services.roles.loadAccess(isSiteOwner), services.settings.load()]).then(([result, settings]) => {
      if (!cancelled) { setState({ loading: false, access: result.access, user: result.user, notice: result.notice, settings }); }
    }).catch(() => {
      if (!cancelled) { setState({ loading: false, access: employeeOnlyAccess(0), notice: 'Roles could not be loaded; showing employee access only.', settings: DEFAULT_SETTINGS }); }
    });
    return () => { cancelled = true; };
  }, [services, isSiteOwner, tick]);

  const value = React.useMemo<IRoleState>(() => ({
    loading: state.loading,
    access: state.access,
    roles: state.access.roles,
    user: state.user,
    notice: state.notice,
    settings: state.settings,
    hasRole: (role) => state.access.roles.some((r) => r === role),
    can: (action, resource, expense) => canDo({ userId: state.access.userId, roles: state.access.roles }, action, resource, expense),
    reload: () => setTick((t) => t + 1)
  }), [state]);

  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
};

export function useRole(): IRoleState {
  const value = React.useContext(RoleContext);
  if (!value) { throw new Error('useRole must be used inside <RoleProvider>.'); }
  return value;
}
