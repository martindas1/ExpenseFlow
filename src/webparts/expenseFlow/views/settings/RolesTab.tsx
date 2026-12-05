import * as React from 'react';
import {
  Button, Card, DataTable, Dialog, EmptyState, ErrorBar, FormField, IColumn, Notice, PersonAvatar, Skeleton, useToast
} from '../../components/common';
import { useRole, useServices } from '../../context/AppContext';
import { ALL_ROLES, IDepartment, IPerson, IRoleAssignment, RoleName } from '../../models/types';
import styles from './settings.module.scss';

const messageOf = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);

/** Expense Roles: who holds which role. Everyone is an Employee by default; a Site Owner is an Administrator without a row. */
export const RolesTab: React.FC = () => {
  const services = useServices();
  const { access, reload } = useRole();
  const toast = useToast();
  const [state, setState] = React.useState<{ loading: boolean; error?: string; rows: IRoleAssignment[]; departments: IDepartment[] }>({ loading: true, rows: [], departments: [] });
  const [tick, setTick] = React.useState(0);
  const [adding, setAdding] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<IPerson[]>([]);
  const [searched, setSearched] = React.useState(false);
  const [person, setPerson] = React.useState<IPerson | undefined>(undefined);
  const [role, setRole] = React.useState<RoleName>('Approver');
  const [dept, setDept] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [formError, setFormError] = React.useState<string | undefined>(undefined);

  React.useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    Promise.all([services.roles.listAll(), services.departments.list(false)]).then(([rows, departments]) => {
      if (!cancelled) { setState({ loading: false, rows, departments }); }
    }).catch((e: unknown) => { if (!cancelled) { setState({ loading: false, rows: [], departments: [], error: messageOf(e, 'Could not load roles.') }); } });
    return () => { cancelled = true; };
  }, [services, tick]);

  const deptName = (id: number | undefined): string => {
    const d = id === undefined ? undefined : state.departments.filter((x) => x.id === id)[0];
    return d ? d.title : id === undefined ? 'All departments' : 'Department #' + id;
  };

  const search = (): void => {
    setFormError(undefined);
    services.roles.searchUsers(access, query).then((r) => { setResults(r); setSearched(true); }).catch((e: unknown) => setFormError(messageOf(e, 'Search failed.')));
  };
  const openAdd = (): void => { setAdding(true); setQuery(''); setResults([]); setSearched(false); setPerson(undefined); setRole('Approver'); setDept(''); setFormError(undefined); };
  const add = (): void => {
    if (!person) { setFormError('Search for a person and choose them.'); return; }
    setBusy(true); setFormError(undefined);
    services.roles.assign(access, person, role, dept ? parseInt(dept, 10) : undefined).then(() => {
      setAdding(false); toast.show('Role added.'); setTick((t) => t + 1); reload();
    }).catch((e: unknown) => setFormError(messageOf(e, 'Could not add the role.')))
      .then(() => setBusy(false), () => setBusy(false));
  };
  const toggle = (r: IRoleAssignment): void => {
    services.roles.setActive(access, r.id, !r.isActive).then(() => { toast.show(r.isActive ? 'Role switched off.' : 'Role switched on.'); setTick((t) => t + 1); reload(); })
      .catch((e: unknown) => toast.show(messageOf(e, 'Could not change the role.'), 'error'));
  };

  const columns: Array<IColumn<IRoleAssignment>> = [
    { key: 'user', header: 'Person', render: (r) => (r.user ? <PersonAvatar name={r.user.title} subtitle={r.user.email} /> : <span className={styles.muted}>Unknown</span>) },
    { key: 'role', header: 'Role', render: (r) => r.role },
    { key: 'scope', header: 'Scope', render: (r) => deptName(r.departmentId) },
    { key: 'active', header: 'Status', render: (r) => (r.isActive ? 'Active' : 'Inactive') },
    { key: 'act', header: 'Action', render: (r) => (
      <Button small onClick={() => toggle(r)} ariaLabel={(r.isActive ? 'Switch off ' : 'Switch on ') + r.role + ' for ' + (r.user ? r.user.title : 'this person')}>{r.isActive ? 'Switch off' : 'Switch on'}</Button>
    ) }
  ];

  return (
    <Card title="Roles" actions={<Button small variant="primary" onClick={openAdd}>Add role</Button>}>
      <p className={styles.help}>Roles add up: someone with Approver and Finance has both. Only active rows count. A department limits a role to that department.</p>
      <Notice>Hiding screens and filtering queries is not real security. Item-level SharePoint permissions are the hardening step (see docs/ROLES.md).</Notice>
      {state.error && <ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} />}
      {state.loading && <Skeleton rows={5} height={28} />}
      {!state.loading && !state.error && state.rows.length === 0 && <EmptyState title="No role assignments" message="Everyone is an Employee. Add roles for approvers, Finance and administrators." />}
      {!state.loading && state.rows.length > 0 && <DataTable caption="Role assignments" columns={columns} rows={state.rows} rowKey={(r) => r.id} />}

      <Dialog
        open={adding} title="Add a role" onDismiss={() => { if (!busy) { setAdding(false); } }}
        footer={<><Button onClick={() => setAdding(false)} disabled={busy}>Cancel</Button><Button variant="primary" onClick={add} disabled={busy || !person}>{busy ? 'Adding...' : 'Add role'}</Button></>}
      >
        {formError && <ErrorBar message={formError} />}
        <FormField id="ef-role-search" label="Find a person" hint="Searches everyone in your organisation (Microsoft Entra). Type at least two letters of their name or email.">
          {(aria, cls) => (
            <div style={{ display: 'flex', gap: 8 }}>
              <input {...aria} className={cls} type="text" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
              <Button onClick={search}>Search</Button>
            </div>
          )}
        </FormField>
        {searched && results.length === 0 && <p role="status">No one found in the directory. Try part of their name or their full email.</p>}
        {results.length > 0 && (
          <ul className={styles.results} aria-label="Search results">
            {results.map((p) => (
              <li key={p.loginName || p.id}><Button small variant={person && (person.loginName || person.id) === (p.loginName || p.id) ? 'primary' : 'secondary'} onClick={() => setPerson(p)}>{p.title} ({p.email})</Button></li>
            ))}
          </ul>
        )}
        {person && <p role="status">Selected: <strong>{person.title}</strong></p>}
        <FormField id="ef-role-name" label="Role" required>
          {(aria, cls) => (
            <select {...aria} className={cls} value={role} onChange={(e) => setRole(e.target.value as RoleName)}>
              {ALL_ROLES.filter((r) => r !== 'Employee').map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          )}
        </FormField>
        <FormField id="ef-role-dept" label="Limit to a department (optional)">
          {(aria, cls) => (
            <select {...aria} className={cls} value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">All departments</option>
              {state.departments.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </select>
          )}
        </FormField>
      </Dialog>
    </Card>
  );
};
