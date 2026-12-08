/* eslint-disable @rushstack/no-new-null -- raw SharePoint REST payloads use null for empty fields */
import { saveWithExpenseKey } from './expenseKey';
import { SPFI } from '@pnp/sp';
import type { PrincipalSource, PrincipalType } from '@pnp/sp';
import '@pnp/sp/site-users/web';
import '@pnp/sp/profiles';
import {
  ALL_ROLES, AiDecision, AiSuggestionType, AutomationRuleType, IAccess, IAiSuggestion, IAppSettings, IAutomation,
  IPerson, IRoleAssignment, ISettingEntry, RoleName
} from '../models/types';
import { SPECS } from './listSpecs';
import { can } from '../core/permissions';
import { AccessDeniedError } from './ExpenseService';
import { IRawLookup, IRawPerson, bool, num, odataString, optNum, readAll, str, toLookup, toPerson } from './query';
import { employeeOnlyAccess, resolveAccess } from '../core/roles';
import { IAiSuggestionDraft, assertAiAllowed, AiAdvisoryAction } from '../core/aiGuard';
import { HistoryService } from './ChildServices';

interface IRawAutomation {
  Id: number; Title?: string; RuleType?: string; TriggerEvent?: string; ActionType?: string; ThresholdAmount?: number | null;
  DelayHours?: number | null; RuleOrder?: number | null; IsActive?: boolean; ConditionJson?: string; ActionConfig?: string; Category?: IRawLookup | null;
}
export class AutomationService {
  public constructor(private sp: SPFI) {}
  public async list(activeOnly: boolean = false): Promise<IAutomation[]> {
    const rows = await readAll<IRawAutomation>(this.sp, SPECS.automations, { filter: activeOnly ? 'IsActive eq 1' : undefined, orderBy: 'RuleOrder' });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), ruleType: (r.RuleType || 'Notification') as AutomationRuleType, triggerEvent: str(r.TriggerEvent),
      actionType: str(r.ActionType), thresholdAmount: optNum(r.ThresholdAmount), category: toLookup(r.Category),
      delayHours: optNum(r.DelayHours), ruleOrder: num(r.RuleOrder), isActive: bool(r.IsActive),
      conditionJson: str(r.ConditionJson), actionConfig: str(r.ActionConfig)
    }));
  }
}

interface IRawRole { Id: number; Title?: string; RoleName?: string; IsActive?: boolean; AssignedUser?: IRawPerson | null; DepartmentId?: number | null; }
function mapRole(r: IRawRole): IRoleAssignment {
  return {
    id: r.Id, note: str(r.Title), user: toPerson(r.AssignedUser), role: (r.RoleName || 'Employee') as RoleName,
    departmentId: r.DepartmentId || undefined, isActive: bool(r.IsActive)
  };
}

export interface IAccessResult { access: IAccess; notice?: string; user?: IPerson; }

export class RoleService {
  public constructor(private sp: SPFI) {}

  /** Active holders of a role (AssignedUser, RoleName, IsActive are indexed / small). */
  public async holdersOf(role: RoleName): Promise<IPerson[]> {
    const rows = await readAll<IRawRole>(this.sp, SPECS.roles, { filter: 'RoleName eq ' + odataString(role) + ' and IsActive eq 1' });
    const people: IPerson[] = [];
    rows.forEach((r) => {
      const p = toPerson(r.AssignedUser);
      if (p && !people.some((x) => x.id === p.id)) { people.push(p); }
    });
    return people;
  }

  public async listAll(): Promise<IRoleAssignment[]> {
    return (await readAll<IRawRole>(this.sp, SPECS.roles, {})).map(mapRole);
  }

  /**
   * Resolves who the current user is and what they may do. If anything fails the answer is
   * Employee (with a notice), never a higher role.
   */
  public async loadAccess(isSiteOwner: boolean): Promise<IAccessResult> {
    let userId = 0;
    let user: IPerson | undefined;
    try {
      const me: { Id: number; Title: string; Email: string } = await this.sp.web.currentUser.select('Id', 'Title', 'Email')();
      userId = me.Id;
      user = { id: me.Id, title: me.Title, email: me.Email };
    } catch {
      return { access: employeeOnlyAccess(0), notice: 'Could not identify you, so only basic employee access is available.' };
    }
    try {
      const rows = await readAll<IRawRole>(this.sp, SPECS.roles, { filter: 'AssignedUserId eq ' + userId + ' and IsActive eq 1' });
      return { access: resolveAccess({ userId, assignments: rows.map(mapRole), isSiteOwner }), user };
    } catch {
      return {
        access: employeeOnlyAccess(userId), user,
        notice: 'Your roles could not be loaded, so you are shown employee access only. Try again later.'
      };
    }
  }

  private assertManage(access: IAccess): void {
    if (!can({ userId: access.userId, roles: access.roles }, 'manage_roles', 'config')) {
      throw new AccessDeniedError('Only an Administrator can manage roles.');
    }
  }

  /** People in the site (for the role editor's search box). */
  /**
   * Searches the whole directory (Microsoft Entra) with SharePoint's people picker, not just people already on this site.
   * People not yet on the site come back with id 0 and are added to the site when a role is assigned.
   */
  public async searchUsers(access: IAccess, query: string): Promise<IPerson[]> {
    this.assertManage(access);
    const q = query.trim();
    if (q.length < 2) { return []; }
    const hits = await this.sp.profiles.clientPeoplePickerSearchUser({
      QueryString: q, MaximumEntitySuggestions: 10, AllowEmailAddresses: true, AllowMultipleEntities: false,
      PrincipalSource: 15 as PrincipalSource, // all sources: this site's users plus the whole directory (Entra)
      PrincipalType: 1 as PrincipalType // users only, no groups
    });
    return hits.filter((h) => !!h.Key && h.EntityType !== 'FormsBasedAuthenticationGroup' && (!h.EntityData || h.EntityData.PrincipalType === undefined || h.EntityData.PrincipalType === 'User'))
      .map((h) => ({
        id: h.EntityData && h.EntityData.SPUserID ? parseInt(h.EntityData.SPUserID, 10) || 0 : 0,
        title: h.DisplayText || (h.EntityData && h.EntityData.Title) || h.Key,
        email: (h.EntityData && h.EntityData.Email) || '',
        loginName: h.Key
      }));
  }

  private async siteUserId(person: IPerson): Promise<number> {
    if (!person.loginName) { throw new AccessDeniedError('Could not identify ' + person.title + '. Search again and choose them from the list.'); }
    return (await this.sp.web.ensureUser(person.loginName)).Id;
  }

  /** Gives a person a role (optionally limited to one department). Does nothing if they already hold it actively. */
  public async assign(access: IAccess, person: IPerson, role: RoleName, departmentId?: number): Promise<void> {
    this.assertManage(access);
    // A person found in the directory may not be on this site yet: add them (SharePoint returns the site user id).
    const userId = person.id ? person.id : await this.siteUserId(person);
    const existing = await this.listAll();
    if (existing.some((r) => r.isActive && r.role === role && !!r.user && r.user.id === userId && (r.departmentId || 0) === (departmentId || 0))) {
      throw new AccessDeniedError(person.title + ' already has this role.');
    }
    const payload: Record<string, string | number | boolean> = { Title: person.title + ' - ' + role, AssignedUserId: userId, RoleName: role, IsActive: true };
    if (departmentId !== undefined) { payload.DepartmentId = departmentId; }
    await this.sp.web.lists.getByTitle(SPECS.roles.title).items.add(payload);
  }

  /** Turns a role assignment on or off. You cannot switch off your own Administrator assignment (lock-out guard). */
  public async setActive(access: IAccess, id: number, active: boolean): Promise<void> {
    this.assertManage(access);
    const row = (await this.listAll()).filter((r) => r.id === id)[0];
    if (!row) { throw new AccessDeniedError('Role assignment not found.'); }
    if (!active && row.role === 'Administrator' && row.user && row.user.id === access.userId) {
      throw new AccessDeniedError('You cannot switch off your own Administrator role. Ask another administrator.');
    }
    await this.sp.web.lists.getByTitle(SPECS.roles.title).items.getById(id).update({ IsActive: active });
  }

  /** Roles known to the app (for editors). */
  public get roleNames(): ReadonlyArray<RoleName> { return ALL_ROLES; }
}

interface IRawSetting { Id: number; Title?: string; SettingValue?: string; Description?: string; }
export class SettingsService {
  public constructor(private sp: SPFI) {}
  public async listEntries(): Promise<ISettingEntry[]> {
    const rows = await readAll<IRawSetting>(this.sp, SPECS.settings, {});
    return rows.map((r) => ({ id: r.Id, key: str(r.Title), value: str(r.SettingValue), description: str(r.Description) }));
  }
  /** Defaults are safe: AI off, USD, 10 MB. */
  public async load(): Promise<IAppSettings> {
    const defaults: IAppSettings = { defaultCurrency: 'USD', receiptMaxMB: 10, aiEnabled: false, aiMode: '', aiBlockedActions: [] };
    try {
      const map: { [key: string]: string } = {};
      (await this.listEntries()).forEach((e) => { map[e.key] = e.value; });
      return {
        defaultCurrency: map.DefaultCurrency || defaults.defaultCurrency,
        receiptMaxMB: optNum(map.ReceiptMaxMB) || defaults.receiptMaxMB,
        aiEnabled: /^(true|yes|1|on)$/i.test((map.AIEnabled || '').trim()),
        aiMode: map.AIMode || '',
        aiBlockedActions: (map.AIBlockedActions || '').split(/[,;]/).map((s) => s.trim()).filter((s) => s.length > 0)
      };
    } catch {
      return defaults;
    }
  }
}

interface IRawAi {
  Id: number; Title?: string; ExpenseId?: number | null; SuggestionType?: string; SuggestedValue?: string;
  Confidence?: number | null; Decision?: string; ReviewedDate?: string | null; ReviewedBy?: IRawPerson | null;
}

/**
 * The ONLY thing AI output can reach. It writes to "AI Suggestions" and to Expense History
 * (ActorType AI). It has no method that touches an expense, an approval or a reimbursement.
 */
export class AiSuggestionService {
  public constructor(private sp: SPFI, private history: HistoryService) {}

  public async forExpense(expenseId: number): Promise<IAiSuggestion[]> {
    const rows = await readAll<IRawAi>(this.sp, SPECS.aiSuggestions, { filter: 'ExpenseId eq ' + expenseId });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), expenseId: r.ExpenseId || undefined, type: (r.SuggestionType || 'Summary') as AiSuggestionType,
      suggestedValue: str(r.SuggestedValue), confidence: num(r.Confidence), decision: (r.Decision || 'Pending') as AiDecision,
      reviewedBy: toPerson(r.ReviewedBy), reviewedDate: r.ReviewedDate || undefined
    }));
  }

  /** Stores a provider's draft as a Pending suggestion. */
  public async record(expenseId: number, action: AiAdvisoryAction, draft: IAiSuggestionDraft): Promise<void> {
    assertAiAllowed('AI', action);
    const list = this.sp.web.lists.getByTitle(SPECS.aiSuggestions.title);
    await saveWithExpenseKey(this.sp, {
      Title: draft.type + ' suggestion', ExpenseId: expenseId, SuggestionType: draft.type,
      SuggestedValue: draft.suggestedValue, Confidence: draft.confidence, Decision: 'Pending'
    }, expenseId, (d) => list.items.add(d));
    await this.history.add({
      expenseId, eventType: 'AI Suggestion', actorType: 'AI', details: draft.type + ': ' + draft.suggestedValue
    });
  }

  /** A person accepts or dismisses. Accepting does nothing else: the caller fills a form field. */
  public async decide(reviewerId: number, id: number, decision: 'Accepted' | 'Dismissed'): Promise<void> {
    await this.sp.web.lists.getByTitle(SPECS.aiSuggestions.title).items.getById(id).update({
      Decision: decision, ReviewedById: reviewerId, ReviewedDate: new Date().toISOString()
    });
  }
}
