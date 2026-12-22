import { describe, expect, it } from "vitest";
import { Actor, decideTransition, timeBasedStatus, WorkflowSubject } from "../../src/domain/workflow";

const full = { makerRequired: true, checkerRequired: true, approverRequired: true, evidenceRequired: true };
const subject = (over: Partial<WorkflowSubject> = {}): WorkflowSubject => ({
  status: "DUE", requirements: full, makerId: "maker", checkerId: null, approverId: null,
  submittedBy: null, verifiedBy: null, evidenceCount: 1, locked: false, ...over,
});
const actor = (uid: string, ...roles: any[]): Actor => ({ uid, roles, superAdmin: false });
const maker = actor("maker", "MAKER");
const checker = actor("checker", "CHECKER");
const approver = actor("approver", "APPROVER");
const admin = actor("admin", "COMPANY_ADMIN");

describe("workflow engine", () => {
  it("runs the full maker → checker → approver path", () => {
    const s1 = decideTransition(subject(), maker, { action: "SUBMIT" });
    expect(s1).toMatchObject({ ok: true, toStatus: "SUBMITTED", newSubmission: true, setSubmittedBy: true });
    const s2 = decideTransition(subject({ status: "SUBMITTED", submittedBy: "maker" }), checker, { action: "VERIFY" });
    expect(s2).toMatchObject({ ok: true, toStatus: "UNDER_REVIEW", setVerifiedBy: true });
    const s3 = decideTransition(subject({ status: "UNDER_REVIEW", submittedBy: "maker", verifiedBy: "checker" }), approver, { action: "APPROVE" });
    expect(s3).toMatchObject({ ok: true, toStatus: "APPROVED", locks: true });
  });

  it("skips stages that are not required", () => {
    const noChecker = { ...full, checkerRequired: false };
    expect(decideTransition(subject({ requirements: noChecker }), maker, { action: "SUBMIT" })).toMatchObject({ toStatus: "UNDER_REVIEW" });
    const none = { makerRequired: true, checkerRequired: false, approverRequired: false, evidenceRequired: false };
    expect(decideTransition(subject({ requirements: none, evidenceCount: 0 }), maker, { action: "SUBMIT" })).toMatchObject({ toStatus: "COMPLETED", locks: true });
    const checkerOnly = { ...full, approverRequired: false };
    expect(decideTransition(subject({ requirements: checkerOnly, status: "SUBMITTED", submittedBy: "maker" }), checker, { action: "VERIFY" })).toMatchObject({ toStatus: "COMPLETED" });
  });

  it("enforces segregation of duties", () => {
    const multi = actor("maker", "MAKER", "CHECKER", "APPROVER");
    expect(decideTransition(subject({ status: "SUBMITTED", submittedBy: "maker" }), multi, { action: "VERIFY" })).toMatchObject({ ok: false, code: "PERMISSION_DENIED" });
    expect(decideTransition(subject({ status: "UNDER_REVIEW", submittedBy: "maker", verifiedBy: "x" }), multi, { action: "APPROVE" })).toMatchObject({ ok: false });
    const checkerApprover = actor("checker", "CHECKER", "APPROVER");
    expect(decideTransition(subject({ status: "UNDER_REVIEW", submittedBy: "maker", verifiedBy: "checker" }), checkerApprover, { action: "APPROVE" })).toMatchObject({ ok: false, code: "PERMISSION_DENIED" });
  });

  it("cannot bypass required stages", () => {
    expect(decideTransition(subject({ status: "SUBMITTED", submittedBy: "maker" }), approver, { action: "APPROVE" })).toMatchObject({ ok: false });
    expect(decideTransition(subject(), checker, { action: "VERIFY" })).toMatchObject({ ok: false });
    expect(decideTransition(subject(), approver, { action: "APPROVE" })).toMatchObject({ ok: false });
  });

  it("only the assigned maker can submit and evidence is enforced", () => {
    expect(decideTransition(subject(), actor("other", "MAKER"), { action: "SUBMIT" })).toMatchObject({ ok: false, code: "PERMISSION_DENIED" });
    expect(decideTransition(subject({ makerId: null }), maker, { action: "SUBMIT" })).toMatchObject({ ok: false });
    expect(decideTransition(subject({ evidenceCount: 0 }), maker, { action: "SUBMIT" })).toMatchObject({ ok: false, code: "INVALID" });
    expect(decideTransition(subject(), admin, { action: "SUBMIT" })).toMatchObject({ ok: false, code: "PERMISSION_DENIED" });
  });

  it("requires remarks to return or reject, and returns go back to the maker", () => {
    const sub = subject({ status: "SUBMITTED", submittedBy: "maker" });
    expect(decideTransition(sub, checker, { action: "RETURN" })).toMatchObject({ ok: false, code: "INVALID" });
    expect(decideTransition(sub, checker, { action: "RETURN", remarks: "Wrong challan" })).toMatchObject({ ok: true, toStatus: "RETURNED", clearReviewers: true });
    const rev = subject({ status: "UNDER_REVIEW", submittedBy: "maker", verifiedBy: "checker" });
    expect(decideTransition(rev, approver, { action: "REJECT" })).toMatchObject({ ok: false });
    expect(decideTransition(rev, approver, { action: "REJECT", remarks: "Not filed" })).toMatchObject({ ok: true, toStatus: "REJECTED", locks: true });
    expect(decideTransition(subject({ status: "RETURNED" }), maker, { action: "SUBMIT" })).toMatchObject({ ok: true, toStatus: "SUBMITTED", newSubmission: true });
  });

  it("locks final versions and requires an admin with a reason to reopen", () => {
    const done = subject({ status: "APPROVED", locked: true });
    expect(decideTransition(done, maker, { action: "SAVE_DRAFT" })).toMatchObject({ ok: false });
    expect(decideTransition(done, maker, { action: "REOPEN", remarks: "x" })).toMatchObject({ ok: false, code: "PERMISSION_DENIED" });
    expect(decideTransition(done, admin, { action: "REOPEN" })).toMatchObject({ ok: false, code: "INVALID" });
    expect(decideTransition(done, admin, { action: "REOPEN", remarks: "Revised return" })).toMatchObject({ ok: true, toStatus: "RETURNED", unlocks: true });
  });

  it("detects stale client state as a conflict", () => {
    expect(decideTransition(subject({ status: "APPROVED" }), maker, { action: "SUBMIT", expectedStatus: "DUE" })).toMatchObject({ ok: false, code: "CONFLICT" });
  });

  it("cancellation requires a manager and a reason", () => {
    expect(decideTransition(subject(), maker, { action: "CANCEL", remarks: "x" })).toMatchObject({ ok: false });
    expect(decideTransition(subject(), admin, { action: "CANCEL" })).toMatchObject({ ok: false });
    expect(decideTransition(subject(), actor("m", "COMPLIANCE_MANAGER"), { action: "CANCEL", remarks: "Closed unit" })).toMatchObject({ ok: true, toStatus: "CANCELLED" });
  });

  it("derives time-based statuses", () => {
    expect(timeBasedStatus("PENDING", "2026-05-15", "2026-05-01", "2026-05-08")).toBe("PENDING");
    expect(timeBasedStatus("PENDING", "2026-05-15", "2026-05-10", "2026-05-08")).toBe("DUE");
    expect(timeBasedStatus("DUE", "2026-05-15", "2026-05-16", "2026-05-08")).toBe("OVERDUE");
    expect(timeBasedStatus("IN_PROGRESS", "2026-05-15", "2026-05-16", "2026-05-08")).toBe("IN_PROGRESS");
  });
});
