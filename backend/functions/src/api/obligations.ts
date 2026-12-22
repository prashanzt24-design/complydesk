/**
 * Applicability evaluation, obligation generation, event-based obligations and
 * assignment of Maker / Checker / Approver.
 */
import { FieldValue } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { todayInIndia } from "../domain/dates";
import { planEventObligation } from "../domain/obligations";
import { CompanyRole, FINAL_STATUSES, ObligationStatus } from "../domain/types";
import { loadMembers, MemberDoc, membersWithRole, requireCompanyCaller, requireEstablishmentAccess } from "../services/access";
import { writeAudit } from "../services/audit";
import { db, fail, Input, REGION } from "../services/common";
import { loadCompanyContext, targetsForScope } from "../services/companyData";
import { loadNotificationSettings, loadSystemSettings } from "../services/config";
import {
  createIfAbsent,
  dueWindowDays,
  evaluateAndStore,
  evaluateDefinition,
  generateForCompany,
  historyEntry,
  loadActiveDefinitions,
  obligationDoc,
} from "../services/generation";
import { commitAndPush, queueNotification } from "../services/notify";

const opts = { region: REGION, timeoutSeconds: 300 };

/** Company Admin: evaluate (and store) applicability of active definitions. */
export const evaluateApplicability = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const definitionId = input.optId("definitionId") ?? undefined;
  const [ctx, defs] = await Promise.all([loadCompanyContext(companyId), loadActiveDefinitions(companyId, todayInIndia(), definitionId)]);
  if (definitionId && defs.length === 0) throw fail.conflict("Applicability can only be evaluated for approved, active definitions");
  const records = await evaluateAndStore(ctx, defs, caller);
  const batch = db.batch();
  writeAudit(batch, caller, {
    action: "APPLICABILITY_EVALUATED",
    recordType: definitionId ? "definition" : "company",
    recordId: definitionId ?? companyId,
    companyId,
    next: { evaluated: records.length, applicable: records.filter((r) => r.applicable).length },
  });
  await batch.commit();
  return { records };
});

/** Company Admin: generate obligations now (the daily job does the same automatically). */
export const generateObligations = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const fromDate = input.optDate("fromDate") ?? undefined;
  const toDate = input.optDate("toDate") ?? undefined;
  if (fromDate && toDate && toDate < fromDate) throw fail.invalid("To date must be on or after from date");
  if (fromDate && toDate && Date.parse(toDate) - Date.parse(fromDate) > 400 * 86_400_000) throw fail.invalid("Generate at most about 13 months at a time");
  const definitionId = input.optId("definitionId") ?? undefined;
  return generateForCompany(companyId, caller, { fromDate, toDate, definitionId });
});

/** Company Admin or Compliance Manager: record an event that triggers an event-based obligation. */
export const createEventObligation = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN", "COMPLIANCE_MANAGER"]);
  const definitionId = input.id("definitionId");
  const establishmentId = input.optId("establishmentId");
  const eventDate = input.date("eventDate");
  const eventReference = input.string("eventReference", { max: 60 });
  const eventDescription = input.optString("eventDescription", 2000);
  const today = todayInIndia();
  if (eventDate > today) throw fail.invalid("Event date cannot be in the future");
  requireEstablishmentAccess(caller, establishmentId);

  const [defs, ctx, system, notifications] = await Promise.all([
    loadActiveDefinitions(companyId, today, definitionId),
    loadCompanyContext(companyId),
    loadSystemSettings(),
    loadNotificationSettings(),
  ]);
  const def = defs[0];
  if (!def) throw fail.conflict("The definition must be approved and active");
  if (!def.content.eventBased) throw fail.invalid("This definition is not event based");
  const target = targetsForScope(ctx, def.content.scope).find((t) => t.establishmentId === establishmentId);
  if (!target) throw fail.invalid(def.content.scope === "COMPANY" ? "This compliance applies at company level; do not select an establishment" : "Select an active establishment");
  const [applicability] = evaluateDefinition(def, [target]);
  if (!applicability.applicable) throw fail.conflict(`This compliance does not apply to ${target.name}: ${applicability.unmatchedConditions.join("; ")}`);

  const plan = planEventObligation(def, { establishmentId, establishmentName: establishmentId ? target.name : null }, eventDate, eventReference, new Set(system.holidays));
  const data = obligationDoc(ctx, def, plan, today, dueWindowDays(ctx, system), notifications.defaultReminderRule.offsetsDays, {
    eventReference,
    eventDescription: eventDescription ?? null,
  });
  const created = await createIfAbsent([
    {
      path: `companies/${companyId}/obligations/${plan.id}`,
      data,
      history: historyEntry(caller, "EVENT_RECORDED", null, data.status, eventDescription ?? `Event ${eventReference} on ${eventDate}`),
    },
  ]);
  if (created === 0) throw fail.exists("An obligation for this event already exists");
  const batch = db.batch();
  writeAudit(batch, caller, {
    action: "EVENT_OBLIGATION_CREATED",
    recordType: "obligation",
    recordId: plan.id,
    companyId,
    establishmentId,
    next: { definitionId, eventDate, eventReference, dueDate: plan.dueDate },
  });
  await batch.commit();
  return { obligationId: plan.id, dueDate: plan.dueDate };
});

function pickMember(members: MemberDoc[], uid: string | null, role: CompanyRole, establishmentId: string | null, label: string): MemberDoc | null {
  if (!uid) return null;
  const m = membersWithRole(members, role, establishmentId).find((x) => x.uid === uid);
  if (!m) throw fail.invalid(`${label} must be an active member with the ${role} role and access to this establishment`);
  return m;
}

/** Company Admin or Compliance Manager: assign Maker, Checker and Approver. */
export const assignObligation = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN", "COMPLIANCE_MANAGER"]);
  const obligationIds = input.stringList("obligationIds", 200, 300);
  if (obligationIds.length === 0) throw fail.invalid("Select at least one obligation");
  const makerId = input.optId("makerId");
  const checkerId = input.optId("checkerId");
  const approverId = input.optId("approverId");
  if ((makerId && (makerId === checkerId || makerId === approverId)) || (checkerId && checkerId === approverId)) {
    throw fail.invalid("Maker, Checker and Approver must be different people");
  }
  const members = await loadMembers(companyId);
  const results: Array<{ obligationId: string; ok: boolean; error?: string }> = [];
  for (const obligationId of obligationIds) {
    const ref = db.doc(`companies/${companyId}/obligations/${obligationId}`);
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw fail.notFound("Obligation");
        const o = snap.data()!;
        requireEstablishmentAccess(caller, (o.establishmentId as string | null) ?? null);
        const status = o.status as ObligationStatus;
        if (o.locked || FINAL_STATUSES.includes(status)) throw fail.conflict("Completed, approved, rejected or cancelled obligations cannot be reassigned");
        const est = (o.establishmentId as string | null) ?? null;
        const maker = pickMember(members, makerId, "MAKER", est, "Maker");
        const checker = pickMember(members, checkerId, "CHECKER", est, "Checker");
        const approver = pickMember(members, approverId, "APPROVER", est, "Approver");
        const req = o.requirements ?? {};
        if (req.makerRequired && !maker) throw fail.invalid("This compliance requires a Maker");
        if (req.checkerRequired && !checker) throw fail.invalid("This compliance requires a Checker");
        if (req.approverRequired && !approver) throw fail.invalid("This compliance requires an Approver");
        // People who already acted on the current submission cannot take a later stage.
        if (o.submittedBy && (o.submittedBy === checkerId || o.submittedBy === approverId)) throw fail.invalid("The person who submitted cannot be the Checker or Approver");
        if (o.verifiedBy && o.verifiedBy === approverId) throw fail.invalid("The Checker of the current submission cannot be the Approver");
        const next = {
          makerId: maker?.uid ?? null,
          checkerId: checker?.uid ?? null,
          approverId: approver?.uid ?? null,
          makerName: maker?.displayName ?? null,
          checkerName: checker?.displayName ?? null,
          approverName: approver?.displayName ?? null,
        };
        const previous = { makerId: o.makerId ?? null, checkerId: o.checkerId ?? null, approverId: o.approverId ?? null };
        tx.update(ref, { ...next, updatedAt: FieldValue.serverTimestamp() });
        tx.create(ref.collection("history").doc(), historyEntry(caller, "ASSIGNED", status, status, null, { assignment: next }));
        writeAudit(tx, caller, { action: "OBLIGATION_ASSIGNED", recordType: "obligation", recordId: obligationId, companyId, establishmentId: est, previous, next });
      });
      results.push({ obligationId, ok: true });
    } catch (e) {
      results.push({ obligationId, ok: false, error: e instanceof Error ? e.message : "Could not assign" });
    }
  }
  // Tell newly assigned people.
  const assigned = results.filter((r) => r.ok).length;
  if (assigned > 0) {
    const batch = db.batch();
    const queued = [];
    for (const uid of [makerId, checkerId, approverId].filter((x): x is string => !!x)) {
      queued.push(queueNotification(batch, uid, {
        type: "ASSIGNMENT",
        title: "Compliance assigned to you",
        body: assigned === 1 ? "1 compliance was assigned to you." : `${assigned} compliances were assigned to you.`,
        companyId,
        obligationId: assigned === 1 ? results.find((r) => r.ok)!.obligationId : null,
      }));
    }
    await commitAndPush(batch, queued);
  }
  return { assigned, failed: results.length - assigned, results };
});
