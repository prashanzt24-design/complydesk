/**
 * The single entry point for obligation status changes. Clients never write
 * obligation status; they call `transitionObligation`, which validates the
 * action with the workflow engine inside a transaction and records history,
 * a submission snapshot (on submit) and an audit entry.
 *
 * Requests carry a client-generated `clientRequestId`. A repeated request
 * (for example an offline retry) returns the stored result instead of acting
 * twice, so synchronisation can never submit the same work twice.
 */
import { FieldValue } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { isIsoDate, todayInIndia } from "../domain/dates";
import { ObligationStatus, OBLIGATION_STATUSES } from "../domain/types";
import { decideTransition, WORKFLOW_ACTIONS, WorkflowAction, WorkflowSubject } from "../domain/workflow";
import { requireCompanyCaller, requireEstablishmentAccess } from "../services/access";
import { writeAudit } from "../services/audit";
import { db, fail, Input, REGION } from "../services/common";
import { loadNotificationSettings } from "../services/config";
import { historyEntry } from "../services/generation";
import { commitAndPush, NotificationInput, queueNotification } from "../services/notify";

const opts = { region: REGION };

interface Draft {
  completedOn: string | null;
  referenceNumber: string;
  details: string;
}

function parseDraft(raw: unknown): Draft | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw fail.invalid("draft must be an object");
  const d = raw as Record<string, unknown>;
  const text = (v: unknown, max: number, name: string) => {
    if (v === undefined || v === null) return "";
    if (typeof v !== "string") throw fail.invalid(`${name} must be text`);
    if (v.length > max) throw fail.invalid(`${name} is too long (max ${max} characters)`);
    return v.trim();
  };
  const completedOn = d.completedOn === undefined || d.completedOn === null || d.completedOn === "" ? null : d.completedOn;
  if (completedOn !== null && !isIsoDate(completedOn)) throw fail.invalid("Completion date must be a date (YYYY-MM-DD)");
  return {
    completedOn: completedOn as string | null,
    referenceNumber: text(d.referenceNumber, 120, "Reference number"),
    details: text(d.details, 4000, "Completion details"),
  };
}

export const transitionObligation = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId);
  const obligationId = input.id("obligationId");
  const action = input.oneOf("action", WORKFLOW_ACTIONS) as WorkflowAction;
  const remarks = input.optString("remarks", 2000);
  const expectedStatus = input.raw("expectedStatus") === undefined ? undefined : input.oneOf("expectedStatus", OBLIGATION_STATUSES);
  const clientRequestId = input.id("clientRequestId");
  const draft = parseDraft(input.raw("draft"));
  const today = todayInIndia();
  if (draft?.completedOn && draft.completedOn > today) throw fail.invalid("Completion date cannot be in the future");

  const ref = db.doc(`companies/${companyId}/obligations/${obligationId}`);
  const requestRef = ref.collection("requests").doc(clientRequestId);

  const outcome = await db.runTransaction(async (tx) => {
    const [snap, prior] = await Promise.all([tx.get(ref), tx.get(requestRef)]);
    if (prior.exists) {
      if (prior.get("actorId") !== caller.uid || prior.get("action") !== action) throw fail.conflict("This request id was already used for a different action");
      return { replay: true as const, status: prior.get("toStatus") as ObligationStatus, notify: [] as Array<{ uid: string; n: NotificationInput }> };
    }
    if (!snap.exists) throw fail.notFound("Obligation");
    const o = snap.data()!;
    requireEstablishmentAccess(caller, (o.establishmentId as string | null) ?? null);

    const subject: WorkflowSubject = {
      status: o.status,
      requirements: o.requirements,
      makerId: o.makerId ?? null,
      checkerId: o.checkerId ?? null,
      approverId: o.approverId ?? null,
      submittedBy: o.submittedBy ?? null,
      verifiedBy: o.verifiedBy ?? null,
      evidenceCount: o.evidenceCount ?? 0,
      locked: o.locked === true,
    };
    const decision = decideTransition(subject, { uid: caller.uid, roles: caller.roles, superAdmin: caller.superAdmin }, { action, remarks: remarks ?? undefined, expectedStatus });
    if (!decision.ok) {
      if (decision.code === "CONFLICT") throw fail.conflict(decision.message);
      if (decision.code === "PERMISSION_DENIED") throw fail.denied(decision.message);
      throw fail.invalid(decision.message);
    }

    const fromStatus = o.status as ObligationStatus;
    const toStatus = decision.toStatus;
    const update: Record<string, unknown> = { status: toStatus, updatedAt: FieldValue.serverTimestamp(), lastRemarks: remarks ?? o.lastRemarks ?? null };
    let submissionVersion = (o.submissionVersion as number) ?? 0;

    if (action === "START" || action === "SAVE_DRAFT" || action === "SUBMIT") {
      const mergedDraft = draft ?? (o.draft as Draft | null) ?? { completedOn: null, referenceNumber: "", details: "" };
      update.draft = { ...mergedDraft, savedBy: caller.uid, savedAt: FieldValue.serverTimestamp() };
      if (action === "SUBMIT" && !mergedDraft.completedOn) throw fail.invalid("Enter the completion date before submitting");
      if (action === "SUBMIT" && !mergedDraft.details && !mergedDraft.referenceNumber) throw fail.invalid("Enter completion details or a reference number before submitting");
      if (!o.makerId && action !== "SUBMIT") {
        // A maker picks up an unassigned compliance that does not require pre-assignment.
        update.makerId = caller.uid;
        update.makerName = caller.displayName || caller.email;
      }
    }
    if (decision.newSubmission) {
      submissionVersion += 1;
      update.submissionVersion = submissionVersion;
      update.verifiedBy = null;
      if (!o.makerId) {
        update.makerId = caller.uid;
        update.makerName = caller.displayName || caller.email;
      }
    }
    if (decision.setSubmittedBy) {
      update.submittedBy = caller.uid;
      update.submittedAt = FieldValue.serverTimestamp();
    }
    if (decision.setVerifiedBy) {
      update.verifiedBy = caller.uid;
      update.verifiedAt = FieldValue.serverTimestamp();
    }
    if (decision.clearReviewers) update.verifiedBy = null;
    if (decision.locks) update.locked = true;
    if (decision.unlocks) {
      update.locked = false;
      update.completedAt = null;
      update.approvedBy = null;
    }
    if (toStatus === "APPROVED") update.approvedBy = caller.uid;
    if (toStatus === "APPROVED" || toStatus === "COMPLETED") update.completedAt = FieldValue.serverTimestamp();
    update.overdue = !["APPROVED", "COMPLETED", "REJECTED", "CANCELLED"].includes(toStatus) && today > String(o.dueDate);

    // Snapshot of what was submitted: the draft and the evidence active at that moment.
    if (decision.newSubmission) {
      const evidence = await tx.get(ref.collection("evidence").where("status", "==", "ACTIVE"));
      const finalDraft = (update.draft ?? o.draft) as Record<string, unknown>;
      tx.set(ref.collection("submissions").doc(String(submissionVersion)), {
        version: submissionVersion,
        draft: { completedOn: finalDraft.completedOn ?? null, referenceNumber: finalDraft.referenceNumber ?? "", details: finalDraft.details ?? "" },
        evidenceIds: evidence.docs.map((d) => d.id),
        submittedBy: caller.uid,
        submittedByName: caller.displayName || caller.email,
        submittedAt: FieldValue.serverTimestamp(),
        outcome: toStatus,
      });
      // Evidence attached to a submission can no longer be withdrawn.
      for (const e of evidence.docs) {
        if (e.get("submissionVersion") == null) tx.update(e.ref, { submissionVersion });
      }
    } else if (["VERIFY", "RETURN", "APPROVE", "REJECT"].includes(action) && submissionVersion > 0) {
      tx.update(ref.collection("submissions").doc(String(submissionVersion)), {
        outcome: toStatus,
        [`reviews.${action.toLowerCase()}`]: { by: caller.uid, byName: caller.displayName || caller.email, remarks: remarks ?? null, at: FieldValue.serverTimestamp() },
      });
    }

    tx.update(ref, update);
    tx.create(ref.collection("history").doc(), historyEntry(caller, action, fromStatus, toStatus, remarks ?? null, { roleUsed: decision.roleUsed, submissionVersion }));
    tx.set(requestRef, { actorId: caller.uid, action, fromStatus, toStatus, at: FieldValue.serverTimestamp() });
    writeAudit(tx, caller, {
      action: `WORKFLOW_${action}`,
      recordType: "obligation",
      recordId: obligationId,
      companyId,
      establishmentId: (o.establishmentId as string | null) ?? null,
      previous: { status: fromStatus, locked: o.locked === true },
      next: { status: toStatus, locked: (update.locked as boolean | undefined) ?? o.locked === true, submissionVersion },
      reason: remarks,
    });

    // Who should hear about it.
    const title = String(o.title ?? "Compliance");
    const notify: Array<{ uid: string; n: NotificationInput }> = [];
    const tell = (uid: unknown, text: string) => {
      if (typeof uid === "string" && uid && uid !== caller.uid) {
        notify.push({ uid, n: { type: "WORKFLOW", title, body: text, companyId, obligationId } });
      }
    };
    const maker = (update.makerId as string | undefined) ?? o.makerId;
    if (toStatus === "SUBMITTED") tell(o.checkerId, "Submitted for checking.");
    if (toStatus === "UNDER_REVIEW") tell(o.approverId, "Ready for your approval.");
    if (toStatus === "RETURNED") tell(maker, `Returned for correction: ${remarks ?? ""}`.trim());
    if (toStatus === "APPROVED") tell(maker, "Approved.");
    if (toStatus === "REJECTED") tell(maker, `Rejected: ${remarks ?? ""}`.trim());
    if (toStatus === "COMPLETED") tell(maker, "Completed.");
    if (toStatus === "CANCELLED") tell(maker, `Cancelled: ${remarks ?? ""}`.trim());
    return { replay: false as const, status: toStatus, notify };
  });

  if (!outcome.replay && outcome.notify.length) {
    const settings = await loadNotificationSettings();
    if (settings.enabled && settings.notifyOnWorkflowEvents) {
      const batch = db.batch();
      const queued = outcome.notify.map(({ uid, n }) => queueNotification(batch, uid, n));
      await commitAndPush(batch, queued);
    }
  }
  return { status: outcome.status, replayed: outcome.replay };
});
