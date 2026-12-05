import { SPFI } from '@pnp/sp';
import { IAccess } from '../models/types';
import { EntityKey, FormValues, entityDef, fromRaw, toPayload, validateEntity } from '../core/adminEntities';
import { can } from '../core/permissions';
import { SPECS } from './listSpecs';
import { readAll } from './query';
import { AccessDeniedError } from './ExpenseService';

export interface IAdminRow { id: number; values: FormValues; }

type RawItem = { Id: number } & { [key: string]: unknown };

/**
 * Edits ITEMS of the existing configuration lists (routing, policy, categories, cost centers, automations,
 * settings). It never touches a list definition or a column. Every call re-checks the matching manage_* permission
 * and re-validates, so the UI is not the only guard.
 */
export class AdminEditService {
  public constructor(private sp: SPFI) {}

  private guard(access: IAccess, key: EntityKey): void {
    const def = entityDef(key);
    if (!can({ userId: access.userId, roles: access.roles }, def.action, 'config')) {
      throw new AccessDeniedError('You do not have permission to change ' + def.title.toLowerCase() + '.');
    }
  }

  public async list(access: IAccess, key: EntityKey): Promise<IAdminRow[]> {
    this.guard(access, key);
    const def = entityDef(key);
    const rows = await readAll<RawItem>(this.sp, SPECS[def.spec], { orderBy: def.orderBy });
    return rows.map((r) => ({ id: r.Id, values: fromRaw(def, r) }));
  }

  public async save(access: IAccess, key: EntityKey, id: number | undefined, values: FormValues): Promise<void> {
    this.guard(access, key);
    const def = entityDef(key);
    const isNew = id === undefined;
    if (isNew && !def.canCreate) { throw new AccessDeniedError('New ' + def.title.toLowerCase() + ' cannot be added here.'); }
    const errors = validateEntity(def, values, isNew);
    const first = Object.keys(errors)[0];
    if (first) { throw new Error(errors[first]); }
    const payload = toPayload(def, values, isNew);
    const list = this.sp.web.lists.getByTitle(SPECS[def.spec].title);
    if (id === undefined) { await list.items.add(payload); } else { await list.items.getById(id).update(payload); }
  }
}
