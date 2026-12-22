/**
 * Maker–Checker–Approver workflow engine (pure business rules).
 *
 * Every status change in ComplyDesk passes through `decideTransition`. The
 * service layer supplies the obligation, the actor and the action; this module
 * returns either the resulting state change or a precise reason for refusal.
 */
import {
  CompanyRole,
  FINAL_STATUSES,
  ObligationStatus,
  PRE_SUBMISSION_STATUSES,
  WorkflowRequirements,
} from "./types";

export const WORKFLOW_ACTIONS = [
  "START",
  "SAVE_DRAFT",
  "SUBMIT",
  "VERIFY",
  "RETURN",
  "APPROVE",
  "REJECT",
  "CANCEL",
  "REOPEN",
] as const;
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number];

/** The subset of an obligation that workflow rules depend on. */
export interface WorkflowSubject {
  status: ObligationStatus;
  requirements: WorkflowRequirements;
  makerId: string | null;
  checkerId: string | null;
  approverId: string | null;
  /** Who submitted the current submission version. */
  submittedBy: string | null;
  /** Who verified (checked) the current submission version. */
  verifiedBy: string | null;
  evidenceCount: number;
  /** Count of active evidence attached to the current submission. */
  locked: boolean;
}

export interface Actor {
  uid: string;
  roles: readonly CompanyRole[];
  superAdmin: boolean;
}

export interface TransitionRequest {
  action: WorkflowAction;
  remarks?: string;
  /** Status the client saw; a mismatch is reported as a conflict. */
  expectedStatus?: ObligationStatus;
}

export type TransitionDecision =
  | {
      ok: true;
      toStatus: ObligationStatus;
      /** True when this action starts a new submission version. */
      newSubmission: boolean;
      locks: boolean;
      unlocks: boolean;
      roleUsed: CompanyRole | "SUPER_ADMIN";
      setSubmittedBy: boolean;
      setVerifiedBy: boolean;
      clearReviewers: boolean;
    }
  | { ok: false; code: "CONFLICT" | "PERMISSION_DENIED" | "INVALID"; message: string };

const deny = (message: string): TransitionDecision => ({ ok: false, code: "PERMISSION_DENIED", message });
const invalid = (message: string): TransitionDecision => ({ ok: false, code: "INVALID", message });

const has = (actor: Actor, role: CompanyRole) => actor.roles.includes(role);

function base(toStatus: ObligationStatus, roleUsed: CompanyRole | "SUPER_ADMIN") {
  return {
    ok: true as const,
    toStatus,
    newSubmission: false,
    locks: false,
    unlocks: false,
    roleUsed,
    setSubmittedBy: false,
    setVerifiedBy: false,
    clearReviewers: false,
  };
}

/** Can this actor prepare / submit the obligation? */
function canPrepare(o: WorkflowSubject, actor: Actor): { ok: boolean; reason?: string } {
  if (!has(actor, "MAKER")) return { ok: false, reason: "Only a user with the Maker role can prepare or submit this compliance" };
  if (o.requirements.makerRequired) {
    if (!o.makerId) return { ok: false, reason: "A Maker must be assigned before this compliance can be prepared" };
    if (o.makerId !== actor.uid) return { ok: false, reason: "Only the assigned Maker can prepare or submit this compliance" };
  } else if (o.makerId && o.makerId !== actor.uid) {
    return { ok: false, reason: "This compliance is assigned to another Maker" };
  }
  return { ok: true };
}

/** Status after the maker submits, skipping stages that are not required. */
export function statusAfterSubmit(req: WorkflowRequirements): ObligationStatus {
  if (req.checkerRequired) return "SUBMITTED";
  if (req.approverRequired) return "UNDER_REVIEW";
  return "COMPLETED";
}

export function decideTransition(o: WorkflowSubject, actor: Actor, request: TransitionRequest): TransitionDecision {
  if (!WORKFLOW_ACTIONS.includes(request.action)) return invalid(`Unknown workflow action: ${String(request.action)}`);
  if (request.expectedStatus && request.expectedStatus !== o.status) {
    return {
      ok: false,
      code: "CONFLICT",
      message: `This compliance changed to ${o.status} since you last loaded it. Refresh and try again.`,
    };
  }
  const remarks = (request.remarks ?? "").trim();
  const { status } = o;

  switch (request.action) {
    case "START":
    case "SAVE_DRAFT": {
      if (o.locked) return invalid("This compliance is locked. It must be reopened before it can be changed");
      const allowed: ObligationStatus[] =
        request.action === "START" ? ["PENDING", "DUE", "OVERDUE", "RETURNED"] : [...PRE_SUBMISSION_STATUSES];
      if (!allowed.includes(status)) return invalid(`Cannot ${request.action === "START" ? "start" : "save a draft"} while status is ${status}`);
      const p = canPrepare(o, actor);
      if (!p.ok) return deny(p.reason!);
      return base("IN_PROGRESS", "MAKER");
    }

    case "SUBMIT": {
      if (o.locked) return invalid("This compliance is locked. It must be reopened before it can be resubmitted");
      if (!PRE_SUBMISSION_STATUSES.includes(status)) return invalid(`Cannot submit while status is ${status}`);
      const p = canPrepare(o, actor);
      if (!p.ok) return deny(p.reason!);
      if (o.requirements.evidenceRequired && o.evidenceCount < 1) {
        return invalid("Evidence is required. Upload at least one evidence file before submitting");
      }
      const to = statusAfterSubmit(o.requirements);
      return { ...base(to, "MAKER"), newSubmission: true, setSubmittedBy: true, locks: to === "COMPLETED" };
    }

    case "VERIFY": {
      if (status !== "SUBMITTED") return invalid(`Only submitted compliances can be verified (current status: ${status})`);
      if (!o.requirements.checkerRequired) return invalid("This compliance does not use a Checker stage");
      if (!has(actor, "CHECKER")) return deny("Only a user with the Checker role can verify submissions");
      if (o.checkerId && o.checkerId !== actor.uid) return deny("Only the assigned Checker can verify this submission");
      if (o.submittedBy === actor.uid) return deny("A Maker cannot act as Checker for their own submission");
      const to: ObligationStatus = o.requirements.approverRequired ? "UNDER_REVIEW" : "COMPLETED";
      return { ...base(to, "CHECKER"), setVerifiedBy: true, locks: to === "COMPLETED" };
    }

    case "RETURN": {
      if (!remarks) return invalid("Remarks are required when returning a submission for correction");
      if (status === "SUBMITTED") {
        if (!has(actor, "CHECKER")) return deny("Only a Checker can return a submitted compliance");
        if (o.checkerId && o.checkerId !== actor.uid) return deny("Only the assigned Checker can return this submission");
        if (o.submittedBy === actor.uid) return deny("A Maker cannot review their own submission");
        return { ...base("RETURNED", "CHECKER"), clearReviewers: true };
      }
      if (status === "UNDER_REVIEW") {
        if (!has(actor, "APPROVER")) return deny("Only an Approver can return a compliance under review");
        if (o.approverId && o.approverId !== actor.uid) return deny("Only the assigned Approver can return this submission");
        if (o.submittedBy === actor.uid) return deny("A Maker cannot review their own submission");
        if (o.verifiedBy === actor.uid) return deny("The Checker of a submission cannot also act as its Approver");
        return { ...base("RETURNED", "APPROVER"), clearReviewers: true };
      }
      return invalid(`Cannot return a compliance with status ${status}`);
    }

    case "APPROVE":
    case "REJECT": {
      if (status !== "UNDER_REVIEW") return invalid(`Only compliances under review can be ${request.action === "APPROVE" ? "approved" : "rejected"}`);
      if (!o.requirements.approverRequired) return invalid("This compliance does not use an Approver stage");
      if (!has(actor, "APPROVER")) return deny("Only a user with the Approver role can approve or reject");
      if (o.approverId && o.approverId !== actor.uid) return deny("Only the assigned Approver can act on this submission");
      if (o.submittedBy === actor.uid) return deny("A Maker cannot approve their own submission");
      if (o.verifiedBy === actor.uid) return deny("The Checker of a submission cannot also act as its Approver");
      if (request.action === "REJECT") {
        if (!remarks) return invalid("Remarks are required when rejecting a submission");
        return { ...base("REJECTED", "APPROVER"), locks: true };
      }
      return { ...base("APPROVED", "APPROVER"), locks: true };
    }

    case "CANCEL": {
      if (FINAL_STATUSES.includes(status)) return invalid(`Cannot cancel a compliance with status ${status}`);
      if (!remarks) return invalid("A reason is required to cancel a compliance");
      if (actor.superAdmin) return { ...base("CANCELLED", "SUPER_ADMIN"), locks: true };
      if (has(actor, "COMPANY_ADMIN")) return { ...base("CANCELLED", "COMPANY_ADMIN"), locks: true };
      if (has(actor, "COMPLIANCE_MANAGER")) return { ...base("CANCELLED", "COMPLIANCE_MANAGER"), locks: true };
      return deny("Only a Company Admin or Compliance Manager can cancel a compliance");
    }

    case "REOPEN": {
      if (!FINAL_STATUSES.includes(status)) return invalid(`Only approved, completed, rejected or cancelled compliances can be reopened (current: ${status})`);
      if (!remarks) return invalid("A reason is required to reopen a compliance");
      const role: CompanyRole | "SUPER_ADMIN" | null = actor.superAdmin ? "SUPER_ADMIN" : has(actor, "COMPANY_ADMIN") ? "COMPANY_ADMIN" : null;
      if (!role) return deny("Only a Company Admin can reopen a compliance");
      return { ...base("RETURNED", role), unlocks: true, clearReviewers: true };
    }
  }
  return invalid("Unsupported action");
}

/**
 * Time-driven status for obligations nobody has started: PENDING until the
 * reminder window opens, DUE inside it, OVERDUE after the due date. Other
 * statuses are never changed by time; their lateness is the `overdue` flag.
 */
export function timeBasedStatus(
  current: ObligationStatus,
  dueDate: string,
  today: string,
  dueWindowStart: string,
): ObligationStatus {
  if (!["PENDING", "DUE", "OVERDUE"].includes(current)) return current;
  if (today > dueDate) return "OVERDUE";
  if (today >= dueWindowStart) return "DUE";
  return "PENDING";
}

export function isOverdue(status: ObligationStatus, dueDate: string, today: string): boolean {
  if (FINAL_STATUSES.includes(status)) return false;
  return today > dueDate;
}
