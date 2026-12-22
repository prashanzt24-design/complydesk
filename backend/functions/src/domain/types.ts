/**
 * Core ComplyDesk domain types.
 *
 * This file contains no Firebase imports so the business rules can be unit
 * tested in isolation. All business dates are ISO calendar dates ("YYYY-MM-DD")
 * interpreted in Indian Standard Time; audit timestamps are server timestamps.
 */

/** Company-level roles. SUPER_ADMIN is a platform flag on the user, not a membership role. */
export const COMPANY_ROLES = [
  "COMPANY_ADMIN",
  "COMPLIANCE_MANAGER",
  "MAKER",
  "CHECKER",
  "APPROVER",
  "AUDITOR",
] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

/**
 * Obligation workflow statuses. The codes are fixed because the workflow engine
 * depends on their meaning; their display labels and colours are admin-configured
 * in `config/lookups.obligationStatuses`.
 */
export const OBLIGATION_STATUSES = [
  "PENDING",
  "DUE",
  "IN_PROGRESS",
  "SUBMITTED",
  "UNDER_REVIEW",
  "RETURNED",
  "APPROVED",
  "OVERDUE",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
] as const;
export type ObligationStatus = (typeof OBLIGATION_STATUSES)[number];

/** Statuses in which the submitted version is final and locked. */
export const FINAL_STATUSES: readonly ObligationStatus[] = ["APPROVED", "COMPLETED", "REJECTED", "CANCELLED"];

/** Statuses in which the maker has not yet submitted. */
export const PRE_SUBMISSION_STATUSES: readonly ObligationStatus[] = [
  "PENDING",
  "DUE",
  "OVERDUE",
  "IN_PROGRESS",
  "RETURNED",
];

/** Definition lifecycle statuses (codes fixed; labels configurable). */
export const DEFINITION_STATUSES = ["DRAFT", "PENDING_APPROVAL", "ACTIVE", "INACTIVE", "REJECTED"] as const;
export type DefinitionStatus = (typeof DEFINITION_STATUSES)[number];

export const VERSION_STATUSES = ["PENDING_APPROVAL", "APPROVED", "REJECTED", "SUPERSEDED"] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

// ---------------------------------------------------------------------------
// Applicability rules
// ---------------------------------------------------------------------------

export const RULE_OPERATORS = [
  "EQUALS",
  "NOT_EQUALS",
  "GREATER_THAN",
  "GREATER_THAN_OR_EQUAL",
  "LESS_THAN",
  "LESS_THAN_OR_EQUAL",
  "CONTAINS",
  "IS_PRESENT",
  "IS_ABSENT",
] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

export interface RuleCondition {
  kind: "condition";
  field: string;
  operator: RuleOperator;
  /** Not used by IS_PRESENT / IS_ABSENT. */
  value?: string | number | boolean | null;
}

export interface RuleGroup {
  kind: "group";
  combinator: "AND" | "OR";
  children: Array<RuleCondition | RuleGroup>;
}

export type RuleNode = RuleCondition | RuleGroup;

/** Facts describe the company / establishment being evaluated. */
export type FactValue = string | number | boolean | string[] | null | undefined;
export type Facts = Record<string, FactValue>;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface FrequencyConfig {
  code: string;
  label: string;
  /**
   * Length of each period in months. 0 = one-time (single obligation),
   * -1 = event based (never auto-generated).
   */
  periodMonths: number;
  /** Month (1-12) a cycle is aligned to. 4 = Indian financial year (April). */
  anchorMonth: number;
  active: boolean;
}

export type DueDateRuleType = "DAYS_AFTER_PERIOD_END" | "DAY_OF_MONTH_AFTER_PERIOD_END" | "DAYS_AFTER_EVENT";

export interface DueDateRule {
  type: DueDateRuleType;
  /** DAYS_AFTER_PERIOD_END / DAYS_AFTER_EVENT: may be negative (before). */
  days?: number;
  /** DAY_OF_MONTH_AFTER_PERIOD_END: day of month (clamped to month length). */
  day?: number;
  /** DAY_OF_MONTH_AFTER_PERIOD_END: months after the month in which the period ends (0 = same month). */
  monthOffset?: number;
  /** What to do when the due date falls on a Sunday or configured holiday. */
  holidayAdjustment?: "NONE" | "PREVIOUS_WORKING_DAY" | "NEXT_WORKING_DAY";
}

export interface ReminderRule {
  /** Days before the due date on which reminders are sent (0 = on the due date). */
  offsetsDays: number[];
  /** Days after the due date on which escalations are sent. */
  escalationDays: number[];
}

export interface WorkflowRequirements {
  makerRequired: boolean;
  checkerRequired: boolean;
  approverRequired: boolean;
  evidenceRequired: boolean;
}

/** The editable content of a compliance definition (one version). */
export interface DefinitionContent {
  code: string;
  title: string;
  description: string;
  complianceType: string;
  lawName: string;
  actName: string;
  ruleName: string;
  section: string;
  statutoryReferenceId: string | null;
  scope: "COMPANY" | "ESTABLISHMENT";
  frequency: string;
  criticality: string;
  applicability: RuleGroup | null;
  dueDateRule: DueDateRule;
  evidenceRequired: boolean;
  evidenceTypes: string[];
  makerRequired: boolean;
  checkerRequired: boolean;
  approverRequired: boolean;
  eventBased: boolean;
  reminderRule: ReminderRule;
  effectiveFrom: string;
  effectiveTo: string | null;
  department: string | null;
}

export interface ComplianceTemplate {
  id: string;
  version: number;
  active: boolean;
  /** Applicability conditions evaluated against company / establishment facts. */
  conditions: RuleGroup;
  content: DefinitionContent;
}

export interface Period {
  key: string;
  start: string;
  end: string;
}
