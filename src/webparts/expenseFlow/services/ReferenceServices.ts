/* eslint-disable @rushstack/no-new-null -- raw SharePoint REST payloads use null for empty fields */
import { SPFI } from '@pnp/sp';
import {
  IApprovalRoutingRule, ICategory, ICostCenter, IDepartment, IEmployeeProfile, IPolicyRule,
  ApproverType, PolicyRuleType, Severity
} from '../models/types';
import { SPECS } from './listSpecs';
import {
  IRawLookup, IRawPerson, bool, num, optNum, readAll, str, toLookup, toPerson
} from './query';

/* Reference data: departments, cost centers, categories, employee profiles, routing and policy rules.
   Read-only here; Administrator editors arrive in Phase 7. */

interface IRawDepartment { Id: number; Title: string; DepartmentCode?: string; IsActive?: boolean; DepartmentHead?: IRawPerson | null; }
export class DepartmentService {
  public constructor(private sp: SPFI) {}
  public async list(activeOnly: boolean = true): Promise<IDepartment[]> {
    const rows = await readAll<IRawDepartment>(this.sp, SPECS.departments, { filter: activeOnly ? 'IsActive eq 1' : undefined, orderBy: 'Title' });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), code: str(r.DepartmentCode), head: toPerson(r.DepartmentHead), isActive: bool(r.IsActive)
    }));
  }
}

interface IRawCostCenter { Id: number; Title: string; CostCenterCode?: string; IsActive?: boolean; CostCenterOwner?: IRawPerson | null; Department?: IRawLookup | null; }
export class CostCenterService {
  public constructor(private sp: SPFI) {}
  public async list(activeOnly: boolean = true): Promise<ICostCenter[]> {
    const rows = await readAll<IRawCostCenter>(this.sp, SPECS.costCenters, { filter: activeOnly ? 'IsActive eq 1' : undefined, orderBy: 'Title' });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), code: str(r.CostCenterCode), department: toLookup(r.Department),
      owner: toPerson(r.CostCenterOwner), isActive: bool(r.IsActive)
    }));
  }
}

interface IRawCategory {
  Id: number; Title: string; CategoryCode?: string; SortOrder?: number; GLCode?: string;
  ReceiptRequiredAbove?: number | null; PerExpenseLimit?: number | null; RequiresBusinessPurpose?: boolean; IsActive?: boolean;
}
export class CategoryService {
  public constructor(private sp: SPFI) {}
  /** IsActive is indexed: filter on it. */
  public async list(activeOnly: boolean = true): Promise<ICategory[]> {
    const rows = await readAll<IRawCategory>(this.sp, SPECS.categories, { filter: activeOnly ? 'IsActive eq 1' : undefined, orderBy: 'SortOrder' });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), code: str(r.CategoryCode), sortOrder: num(r.SortOrder), glCode: str(r.GLCode),
      receiptRequiredAbove: num(r.ReceiptRequiredAbove), perExpenseLimit: optNum(r.PerExpenseLimit),
      requiresBusinessPurpose: bool(r.RequiresBusinessPurpose), isActive: bool(r.IsActive)
    }));
  }
}

interface IRawProfile {
  Id: number; Title: string; JobTitle?: string; IsActive?: boolean;
  Employee?: IRawPerson | null; Manager?: IRawPerson | null; Department?: IRawLookup | null; DefaultCostCenter?: IRawLookup | null;
}
export class EmployeeProfileService {
  public constructor(private sp: SPFI) {}
  public async list(activeOnly: boolean = true): Promise<IEmployeeProfile[]> {
    const rows = await readAll<IRawProfile>(this.sp, SPECS.employeeProfiles, { filter: activeOnly ? 'IsActive eq 1' : undefined });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), employee: toPerson(r.Employee), employeeNumber: '', manager: toPerson(r.Manager),
      department: toLookup(r.Department), defaultCostCenter: toLookup(r.DefaultCostCenter), jobTitle: str(r.JobTitle), isActive: bool(r.IsActive)
    }));
  }
  /**
   * The profile of one person. Matching is done on the person id after loading active profiles:
   * the list's own "EmployeeId" text column clashes with the person field's hidden id column,
   * so a server-side filter on EmployeeId is not trustworthy here.
   */
  public async getForUser(userId: number): Promise<IEmployeeProfile | undefined> {
    const all = await this.list(true);
    return all.filter((p) => p.employee && p.employee.id === userId)[0];
  }
}

interface IRawRouting {
  Id: number; Title: string; MinAmount?: number | null; MaxAmount?: number | null; RuleOrder?: number | null; IsActive?: boolean;
  Level1Approver?: string; Level2Approver?: string; Level3Approver?: string;
}
const APPROVER_TYPES: ReadonlyArray<ApproverType> = ['None', 'Direct Manager', 'Department Head', 'Finance Manager', 'Administrator'];
function approverType(v: string | undefined): ApproverType {
  return APPROVER_TYPES.filter((t) => t === v)[0] || 'None';
}
export class ApprovalRoutingService {
  public constructor(private sp: SPFI) {}
  public async list(activeOnly: boolean = true): Promise<IApprovalRoutingRule[]> {
    const rows = await readAll<IRawRouting>(this.sp, SPECS.approvalRouting, { filter: activeOnly ? 'IsActive eq 1' : undefined, orderBy: 'RuleOrder' });
    return rows.map((r) => ({
      id: r.Id, title: str(r.Title), minAmount: num(r.MinAmount), maxAmount: optNum(r.MaxAmount), ruleOrder: num(r.RuleOrder),
      levels: [approverType(r.Level1Approver), approverType(r.Level2Approver), approverType(r.Level3Approver)] as IApprovalRoutingRule['levels'],
      isActive: bool(r.IsActive)
    }));
  }
}

interface IRawPolicyRule {
  Id: number; Title: string; RuleType?: string; ThresholdAmount?: number | null; ThresholdDays?: number | null;
  Severity?: string; IsActive?: boolean; Description?: string; Category?: IRawLookup | null;
}
const RULE_TYPES: ReadonlyArray<PolicyRuleType> = [
  'Receipt Required', 'Amount Limit', 'Advance Booking', 'Business Purpose Required', 'Duplicate Check', 'Weekend Spend'
];
export class PolicyRuleService {
  public constructor(private sp: SPFI) {}
  public async list(activeOnly: boolean = true): Promise<IPolicyRule[]> {
    const rows = await readAll<IRawPolicyRule>(this.sp, SPECS.policyRules, { filter: activeOnly ? 'IsActive eq 1' : undefined });
    const out: IPolicyRule[] = [];
    rows.forEach((r) => {
      const ruleType = RULE_TYPES.filter((t) => t === r.RuleType)[0];
      if (!ruleType) { return; } // an unknown rule type is ignored rather than guessed at
      out.push({
        id: r.Id, title: str(r.Title), ruleType, category: toLookup(r.Category),
        thresholdAmount: optNum(r.ThresholdAmount), thresholdDays: optNum(r.ThresholdDays),
        severity: (r.Severity === 'Block' ? 'Block' : 'Flag') as Severity, isActive: bool(r.IsActive), description: str(r.Description)
      });
    });
    return out;
  }
}
