/**
 * Daily maintenance (06:00 IST) and its manual trigger:
 *  - generate obligations inside the horizon,
 *  - move untouched obligations between PENDING / DUE / OVERDUE,
 *  - maintain the `overdue` flag on open obligations,
 *  - send reminders, overdue notices and escalations (each at most once).
 */
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { diffDays, todayInIndia } from "../domain/dates";
import { CompanyRole, ObligationStatus } from "../domain/types";
import { timeBasedStatus } from "../domain/workflow";
import { loadMembers, membersWithRole, requireCompanyCaller } from "../services/access";
import { SYSTEM_ACTOR, writeAudit } from "../services/audit";
import { chunk, db, Input, REGION } from "../services/common";
import { loadNotificationSettings } from "../services/config";
import { generateForCompany, historyEntry } from "../services/generation";
import { NotificationInput, sendNotificationsOnce } from "../services/notify";
import { RAZORPAY_SECRETS } from "../services/razorpay";
import { maintainAccounts } from "./billing";

const OPEN_STATUSES: ObligationStatus[] = ["PENDING", "DUE", "IN_PROGRESS", "SUBMITTED", "UNDER_REVIEW", "RETURNED", "OVERDUE"];

export interface MaintenanceResult {
  companyId: string;
  created: number;
  statusChanges: number;
  notifications: number;
  error?: string;
}

export async function maintainCompany(companyId: string, actor = SYSTEM_ACTOR): Promise<MaintenanceResult> {
  const today = todayInIndia();
  const generation = await generateForCompany(companyId, actor);
  const [open, members, settings] = await Promise.all([
    db.collection(`companies/${companyId}/obligations`).where("status", "in", OPEN_STATUSES).get(),
    loadMembers(companyId),
    loadNotificationSettings(),
  ]);

  let statusChanges = 0;
  const notes: Array<{ uid: string; n: NotificationInput & { dedupeKey: string } }> = [];
  const roleHolders = (roles: string[], est: string | null) =>
    Array.from(new Set(roles.flatMap((r) => membersWithRole(members, r as CompanyRole, est).map((m) => m.uid))));

  for (const group of chunk(open.docs, 150)) {
    const batch = db.batch();
    let writes = 0;
    for (const d of group) {
      const o = d.data();
      const status = o.status as ObligationStatus;
      const due = String(o.dueDate);
      const est = (o.establishmentId as string | null) ?? null;
      const next = timeBasedStatus(status, due, today, String(o.dueWindowStart ?? due));
      const overdue = today > due;
      if (next !== status || overdue !== (o.overdue === true)) {
        batch.update(d.ref, { status: next, overdue, updatedAt: FieldValue.serverTimestamp() });
        writes++;
        if (next !== status) {
          statusChanges++;
          batch.create(d.ref.collection("history").doc(), historyEntry(actor, "STATUS_BY_DATE", status, next, `Status changed automatically on ${today}`));
          writes++;
        }
      }
      if (!settings.enabled) continue;
      const title = String(o.title ?? "Compliance");
      const base = { companyId, obligationId: d.id, title };
      // Whoever is expected to act next.
      const nextActor = status === "SUBMITTED" ? o.checkerId : status === "UNDER_REVIEW" ? o.approverId : o.makerId;
      const recipients: string[] = nextActor ? [nextActor] : roleHolders(["COMPLIANCE_MANAGER"], est);
      const daysLeft = diffDays(today, due);
      const offsets: number[] = o.reminderRule?.offsetsDays ?? settings.defaultReminderRule.offsetsDays;
      if (daysLeft >= 0 && offsets.includes(daysLeft)) {
        for (const uid of recipients) {
          notes.push({ uid, n: { ...base, type: "REMINDER", body: daysLeft === 0 ? `Due today (${due}).` : `Due in ${daysLeft} day${daysLeft === 1 ? "" : "s"} (${due}).`, dedupeKey: `rem_${companyId}_${d.id}_${daysLeft}` } });
        }
      }
      if (overdue) {
        const overdueTo = Array.from(new Set([...recipients, ...roleHolders(settings.overdueNotifyRoles, est)]));
        for (const uid of overdueTo) {
          notes.push({ uid, n: { ...base, type: "OVERDUE", body: `Overdue since ${due}.`, dedupeKey: `ovd_${companyId}_${d.id}` } });
        }
        const daysLate = -daysLeft;
        const escalations: number[] = o.reminderRule?.escalationDays ?? settings.defaultReminderRule.escalationDays;
        if (escalations.includes(daysLate)) {
          for (const uid of roleHolders(settings.overdueNotifyRoles, est)) {
            notes.push({ uid, n: { ...base, type: "ESCALATION", body: `${daysLate} day${daysLate === 1 ? "" : "s"} overdue (due ${due}).`, dedupeKey: `esc_${companyId}_${d.id}_${daysLate}` } });
          }
        }
      }
    }
    if (writes > 0) await batch.commit();
  }
  const notifications = await sendNotificationsOnce(notes);
  return { companyId, created: generation.created, statusChanges, notifications };
}

/** Scheduled daily run for every active company. One company's failure does not stop the others. */
export const dailyMaintenance = onSchedule({ schedule: "0 6 * * *", timeZone: "Asia/Kolkata", region: REGION, timeoutSeconds: 540, memory: "512MiB", secrets: RAZORPAY_SECRETS }, async () => {
  const companies = await db.collection("companies").where("status", "==", "ACTIVE").get();
  const results: MaintenanceResult[] = [];
  for (const c of companies.docs) {
    // Nothing is generated or sent for a customer whose plan has ended.
    const accessUntil = c.get("billing.accessUntil") as Timestamp | undefined;
    if (accessUntil && accessUntil.toMillis() <= Date.now()) continue;
    try {
      results.push(await maintainCompany(c.id));
    } catch (e) {
      logger.error("Maintenance failed for company", { companyId: c.id, error: String(e) });
      results.push({ companyId: c.id, created: 0, statusChanges: 0, notifications: 0, error: String(e) });
    }
  }
  await maintainAccounts().catch((e) => logger.error("Plan reminders failed", { error: String(e) }));
  const batch = db.batch();
  writeAudit(batch, SYSTEM_ACTOR, { action: "DAILY_MAINTENANCE", recordType: "system", recordId: todayInIndia(), companyId: null, next: { results } });
  await batch.commit();
  logger.info("Daily maintenance finished", { companies: results.length, failed: results.filter((r) => r.error).length });
});

/** Company Admin: run maintenance for one company now. */
export const runMaintenance = onCall({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  const companyId = Input.of(request.data).id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  return maintainCompany(companyId, caller);
});
