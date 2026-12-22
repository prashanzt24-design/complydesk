/**
 * Compliance definition validation and normalisation.
 */
import { isIsoDate, validateDueDateRule } from "./dates";
import { APPLICABILITY_FIELD_NAMES } from "./facts";
import { validateRuleGroup } from "./ruleEngine";
import { DefinitionContent, DefinitionStatus, RuleGroup } from "./types";

export interface LookupCodes {
  complianceTypes: string[];
  scopes: string[];
  frequencies: string[];
  criticalities: string[];
  evidenceTypes: string[];
}

export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_\-./]{1,39}$/;

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Lower-case, punctuation-free, single-spaced title used for duplicate detection. */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalised legal reference: act + rule + section, used for duplicate detection. */
export function normalizeLegalReference(c: Pick<DefinitionContent, "actName" | "ruleName" | "section">): string {
  const parts = [c.actName, c.ruleName, c.section].map((p) => normalizeTitle(p ?? "")).filter(Boolean);
  return parts.join("|");
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const bool = (v: unknown) => v === true;

/** Coerces untrusted input into DefinitionContent (without validating business rules). */
export function coerceDefinitionContent(input: Record<string, unknown>): DefinitionContent {
  const reminder = (input.reminderRule ?? {}) as Record<string, unknown>;
  const ints = (v: unknown) =>
    Array.isArray(v) ? Array.from(new Set(v.filter((n) => Number.isInteger(n) && n >= 0 && n <= 365) as number[])).sort((a, b) => b - a) : [];
  const evidenceTypes = Array.isArray(input.evidenceTypes) ? input.evidenceTypes.map((t) => str(t, 20).toUpperCase()).filter(Boolean) : [];
  return {
    code: normalizeCode(str(input.code, 40)),
    title: str(input.title, 200),
    description: str(input.description, 4000),
    complianceType: str(input.complianceType, 60),
    lawName: str(input.lawName, 200),
    actName: str(input.actName, 200),
    ruleName: str(input.ruleName, 200),
    section: str(input.section, 120),
    statutoryReferenceId: str(input.statutoryReferenceId, 128) || null,
    scope: input.scope === "COMPANY" ? "COMPANY" : "ESTABLISHMENT",
    frequency: str(input.frequency, 60),
    criticality: str(input.criticality, 60),
    applicability: (input.applicability as RuleGroup | null) ?? null,
    dueDateRule: (input.dueDateRule ?? null) as DefinitionContent["dueDateRule"],
    evidenceRequired: bool(input.evidenceRequired),
    evidenceTypes: Array.from(new Set(evidenceTypes)),
    makerRequired: bool(input.makerRequired),
    checkerRequired: bool(input.checkerRequired),
    approverRequired: bool(input.approverRequired),
    eventBased: bool(input.eventBased),
    reminderRule: { offsetsDays: ints(reminder.offsetsDays), escalationDays: ints(reminder.escalationDays) },
    effectiveFrom: str(input.effectiveFrom, 10),
    effectiveTo: str(input.effectiveTo, 10) || null,
    department: str(input.department, 100) || null,
  };
}

/** Returns field → message for every validation problem. Empty object = valid. */
export function validateDefinitionContent(c: DefinitionContent, lookups: LookupCodes): Record<string, string> {
  const e: Record<string, string> = {};
  if (!CODE_PATTERN.test(c.code)) e.code = "Code is required: 2–40 characters using A–Z, 0–9, _ - . /";
  if (c.title.length < 3) e.title = "Title is required (at least 3 characters)";
  if (!c.complianceType) e.complianceType = "Compliance type is required";
  else if (!lookups.complianceTypes.includes(c.complianceType)) e.complianceType = "Compliance type is not configured";
  if (!c.actName && !c.lawName) e.actName = "Law or Act name is required";
  if (!lookups.scopes.includes(c.scope)) e.scope = "Scope is not configured";
  if (!c.frequency) e.frequency = "Frequency is required";
  else if (!lookups.frequencies.includes(c.frequency)) e.frequency = "Frequency is not configured";
  if (!c.criticality) e.criticality = "Criticality is required";
  else if (!lookups.criticalities.includes(c.criticality)) e.criticality = "Criticality is not configured";
  const dueErrors = validateDueDateRule(c.dueDateRule);
  if (dueErrors.length) e.dueDateRule = dueErrors.join("; ");
  if (c.eventBased && c.dueDateRule && c.dueDateRule.type !== "DAYS_AFTER_EVENT") {
    e.dueDateRule = "Event-based compliances must use the 'days after event' due date rule";
  }
  if (c.applicability) {
    const ruleErrors = validateRuleGroup(c.applicability, APPLICABILITY_FIELD_NAMES);
    if (c.applicability.kind !== "group") ruleErrors.unshift("Applicability must be a rule group");
    if (ruleErrors.length) e.applicability = ruleErrors.slice(0, 5).join("; ");
  }
  if (c.evidenceRequired && c.evidenceTypes.length === 0) e.evidenceTypes = "Select at least one accepted evidence type";
  const badTypes = c.evidenceTypes.filter((t) => !lookups.evidenceTypes.includes(t));
  if (badTypes.length) e.evidenceTypes = `Unsupported evidence types: ${badTypes.join(", ")}`;
  if (!isIsoDate(c.effectiveFrom)) e.effectiveFrom = "Effective from date is required (YYYY-MM-DD)";
  if (c.effectiveTo !== null) {
    if (!isIsoDate(c.effectiveTo)) e.effectiveTo = "Effective to must be a valid date (YYYY-MM-DD)";
    else if (isIsoDate(c.effectiveFrom) && c.effectiveTo < c.effectiveFrom) e.effectiveTo = "Effective to must be on or after effective from";
  }
  return e;
}

/** Fields that differ between two definition contents (for audit and version history). */
export function changedFields(before: Partial<DefinitionContent> | null, after: DefinitionContent): string[] {
  if (!before) return Object.keys(after);
  return (Object.keys(after) as Array<keyof DefinitionContent>).filter(
    (k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null),
  );
}

// ---------------------------------------------------------------------------
// Definition lifecycle: versions, approval and activation
// ---------------------------------------------------------------------------

/** The definition fields that lifecycle rules depend on. */
export interface DefinitionState {
  status: DefinitionStatus;
  /** Approved version currently in force, or null if none was ever approved. */
  currentVersion: number | null;
  /** Version waiting for approval, or null. */
  pendingVersion: number | null;
  /** Highest version number ever used. */
  latestVersion: number;
}

export type LifecycleDecision<T> = { ok: true; value: T } | { ok: false; code: "INVALID" | "PERMISSION_DENIED" | "CONFLICT"; message: string };

/**
 * Proposing new content (create or edit). A pending version that has not been
 * decided is replaced in place, so there is at most one pending version.
 */
export function planProposal(def: DefinitionState | null): LifecycleDecision<{ version: number; replacesPending: boolean; status: DefinitionStatus }> {
  if (!def) return { ok: true, value: { version: 1, replacesPending: false, status: "PENDING_APPROVAL" } };
  if (def.pendingVersion !== null) {
    return { ok: true, value: { version: def.pendingVersion, replacesPending: true, status: def.status } };
  }
  // A never-approved (rejected) definition goes back to pending approval; an
  // approved one keeps its status while the change awaits approval.
  const status: DefinitionStatus = def.currentVersion === null ? "PENDING_APPROVAL" : def.status;
  return { ok: true, value: { version: def.latestVersion + 1, replacesPending: false, status } };
}

export interface ApprovalContext {
  actorUid: string;
  proposedBy: string;
  selfApprovalAllowed: boolean;
}

export interface ApprovalOutcome {
  status: DefinitionStatus;
  currentVersion: number | null;
  /** Previously approved version that becomes SUPERSEDED, if any. */
  supersedes: number | null;
}

/** Approving or rejecting the pending version. */
export function decidePendingVersion(
  def: DefinitionState,
  version: number,
  decision: "APPROVE" | "REJECT",
  ctx: ApprovalContext,
): LifecycleDecision<ApprovalOutcome> {
  if (def.pendingVersion === null) return { ok: false, code: "CONFLICT", message: "This definition has no version awaiting approval" };
  if (def.pendingVersion !== version) {
    return { ok: false, code: "CONFLICT", message: `Version ${version} is no longer the pending version (pending: ${def.pendingVersion}). Refresh and try again.` };
  }
  if (ctx.proposedBy === ctx.actorUid && !ctx.selfApprovalAllowed) {
    return { ok: false, code: "PERMISSION_DENIED", message: "You proposed this version, so another administrator must approve or reject it" };
  }
  if (decision === "REJECT") {
    return {
      ok: true,
      value: { status: def.currentVersion === null ? "REJECTED" : def.status, currentVersion: def.currentVersion, supersedes: null },
    };
  }
  const status: DefinitionStatus = def.currentVersion === null ? "ACTIVE" : def.status;
  return { ok: true, value: { status, currentVersion: version, supersedes: def.currentVersion } };
}

/** Activating or deactivating an approved definition. */
export function decideStatusChange(def: DefinitionState, to: "ACTIVE" | "INACTIVE"): LifecycleDecision<DefinitionStatus> {
  if (def.currentVersion === null) {
    return { ok: false, code: "INVALID", message: "Only approved definitions can be activated or deactivated" };
  }
  if (def.status === to) return { ok: false, code: "INVALID", message: `The definition is already ${to === "ACTIVE" ? "active" : "inactive"}` };
  return { ok: true, value: to };
}

/** Text a definition can be searched by (lower case, no punctuation). */
export function searchTokens(c: Pick<DefinitionContent, "code" | "title" | "actName" | "lawName">): string[] {
  const words = normalizeTitle(`${c.code} ${c.title} ${c.actName} ${c.lawName}`).split(" ");
  return Array.from(new Set(words.filter((w) => w.length >= 2))).slice(0, 50);
}
