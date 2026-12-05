import * as React from 'react';
import { Button, Card, DataTable, Dialog, EmptyState, ErrorBar, FormField, IColumn, Skeleton, useToast } from '../../components/common';
import { useServices } from '../../context/AppContext';
import {
  EntityKey, FieldErrors, FormValues, IFieldDef, defaultValues, entityDef, validateEntity
} from '../../core/adminEntities';
import { useRole } from '../../context/AppContext';
import { IAdminRow } from '../../services/AdminEditService';
import styles from './settings.module.scss';

export interface IEntityEditorProps {
  entity: EntityKey;
  extraColumns?: ReadonlyArray<IColumn<IAdminRow>>;
  onSaved?: () => void;
}

const show = (f: IFieldDef, v: string | boolean | undefined): React.ReactNode => {
  if (f.kind === 'bool') { return f.key === 'IsActive' ? (v === true ? 'Active' : 'Inactive') : (v === true ? 'Yes' : 'No'); }
  return typeof v === 'string' && v !== '' ? v : <span className={styles.muted}>Not set</span>;
};

/** One table-driven editor for the configuration lists. Items are switched off with Active, never deleted. */
export const EntityEditor: React.FC<IEntityEditorProps> = ({ entity, extraColumns, onSaved }) => {
  const services = useServices();
  const { access } = useRole();
  const toast = useToast();
  const def = entityDef(entity);
  const [state, setState] = React.useState<{ loading: boolean; error?: string; rows: IAdminRow[] }>({ loading: true, rows: [] });
  const [tick, setTick] = React.useState(0);
  const [editing, setEditing] = React.useState<{ id: number | undefined; values: FormValues } | undefined>(undefined);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    services.adminEdit.list(access, entity).then((rows) => { if (!cancelled) { setState({ loading: false, rows }); } })
      .catch((e: unknown) => { if (!cancelled) { setState({ loading: false, rows: [], error: e instanceof Error ? e.message : 'Could not load ' + def.title.toLowerCase() + '.' }); } });
    return () => { cancelled = true; };
  }, [services, access, entity, tick, def.title]);

  const open = (row: IAdminRow | undefined): void => {
    setErrors({}); setFormError(undefined);
    setEditing(row ? { id: row.id, values: { ...row.values } } : { id: undefined, values: defaultValues(def) });
  };
  const set = (key: string, value: string | boolean): void => {
    setEditing((e) => (e ? { ...e, values: { ...e.values, [key]: value } } : e));
    setErrors((e) => { const n = { ...e }; delete n[key]; return n; });
  };
  const save = (): void => {
    if (!editing) { return; }
    const found = validateEntity(def, editing.values, editing.id === undefined);
    if (Object.keys(found).length > 0) { setErrors(found); return; }
    setBusy(true); setFormError(undefined);
    services.adminEdit.save(access, entity, editing.id, editing.values).then(() => {
      setEditing(undefined); toast.show(def.title + ' saved.'); setTick((t) => t + 1); if (onSaved) { onSaved(); }
    }).catch((e: unknown) => setFormError(e instanceof Error ? e.message : 'Could not save.'))
      .then(() => setBusy(false), () => setBusy(false));
  };

  const columns: Array<IColumn<IAdminRow>> = def.fields.filter((f) => f.table).map((f) => ({
    key: f.key, header: f.label, render: (r: IAdminRow) => show(f, r.values[f.key])
  }));
  (extraColumns || []).forEach((c) => columns.push(c));
  columns.push({ key: 'edit', header: 'Edit', render: (r) => <Button small onClick={() => open(r)} ariaLabel={'Edit ' + String(r.values.Title)}>Edit</Button> });

  const isNew = !!editing && editing.id === undefined;
  const renderField = (f: IFieldDef, values: FormValues): React.ReactNode => {
    if (f.readOnly) { return null; }
    const locked = !!f.lockedOnEdit && !isNew;
    const id = 'ef-ent-' + f.key;
    const value = values[f.key];
    if (f.kind === 'bool') {
      return (
        <label key={f.key} className={styles.check}>
          <input type="checkbox" checked={value === true} onChange={(e) => set(f.key, e.target.checked)} /> {f.label}
        </label>
      );
    }
    return (
      <div key={f.key} className={f.kind === 'longtext' ? styles.formWide : undefined}>
        <FormField id={id} label={f.label} required={f.required && !locked} hint={locked ? 'Cannot be changed.' : f.hint} error={errors[f.key]}>
          {(aria, cls) => f.kind === 'choice' ? (
            <select {...aria} className={cls} disabled={locked} value={String(value || '')} onChange={(e) => set(f.key, e.target.value)}>
              <option value="">{f.required ? 'Choose' : 'None'}</option>
              {(f.choices || []).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          ) : f.kind === 'longtext' ? (
            <textarea {...aria} className={cls} rows={3} value={String(value || '')} onChange={(e) => set(f.key, e.target.value)} />
          ) : (
            <input {...aria} className={cls} type="text" inputMode={f.kind === 'number' ? 'decimal' : undefined} disabled={locked} value={String(value || '')} onChange={(e) => set(f.key, e.target.value)} />
          )}
        </FormField>
      </div>
    );
  };

  return (
    <Card title={def.title} actions={def.canCreate ? <Button small variant="primary" onClick={() => open(undefined)}>Add</Button> : undefined}>
      <p className={styles.help}>{def.help}</p>
      {state.error && <ErrorBar message={state.error} onRetry={() => setTick((t) => t + 1)} />}
      {state.loading && <Skeleton rows={5} height={28} />}
      {!state.loading && !state.error && state.rows.length === 0 && <EmptyState title={'No ' + def.title.toLowerCase() + ' yet'} />}
      {!state.loading && state.rows.length > 0 && <DataTable caption={def.title} columns={columns} rows={state.rows} rowKey={(r) => r.id} />}

      <Dialog
        open={!!editing} title={(isNew ? 'Add ' : 'Edit ') + def.title.toLowerCase()} onDismiss={() => { if (!busy) { setEditing(undefined); } }}
        footer={<><Button onClick={() => setEditing(undefined)} disabled={busy}>Cancel</Button><Button variant="primary" onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button></>}
      >
        {formError && <ErrorBar message={formError} />}
        {editing && <div className={styles.formGrid}>{def.fields.map((f) => renderField(f, editing.values))}</div>}
      </Dialog>
    </Card>
  );
};
