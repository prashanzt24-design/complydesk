/**
 * Super Admin configuration: lookups (types, scopes, frequencies, criticality,
 * statuses …), system and notification settings, statutory references and
 * compliance templates used by the recommendation engine.
 */
import { FieldValue } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { isIsoDate } from "../domain/dates";
import { coerceDefinitionContent, normalizeCode, validateDefinitionContent } from "../domain/definitions";
import { APPLICABILITY_FIELD_NAMES } from "../domain/facts";
import { validateRuleGroup } from "../domain/ruleEngine";
import { RuleGroup } from "../domain/types";
import { requireSuperAdmin } from "../services/access";
import { writeAudit } from "../services/audit";
import { db, fail, Input, REGION } from "../services/common";
import { DEFAULT_NOTIFICATIONS, DEFAULT_SYSTEM, loadLookups, lookupCodes, LOOKUP_KEYS, validateLookups } from "../services/config";
import { loadComplianceLibrary } from "../services/library";

const opts = { region: REGION };

export const saveLookups = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const lookups = Input.of(request.data).object("lookups");
  const errors = validateLookups(lookups);
  if (errors.length) throw fail.invalid(errors.slice(0, 10).join("; "), { errors });
  const clean = Object.fromEntries(LOOKUP_KEYS.map((k) => [k, lookups[k]]));
  const ref = db.doc("config/lookups");
  await db.runTransaction(async (tx) => {
    const before = await tx.get(ref);
    tx.set(ref, { ...clean, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid });
    writeAudit(tx, caller, { action: "LOOKUPS_UPDATED", recordType: "config", recordId: "lookups", companyId: null, previous: before.data() ?? null, next: clean });
  });
  return { ok: true };
});

export const saveSystemSettings = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const holidays = input.stringList("holidays", 500, 10);
  const bad = holidays.find((h) => !isIsoDate(h));
  if (bad) throw fail.invalid(`Holiday ${bad} is not a valid date`);
  const settings = {
    defaultDueWindowDays: input.int("defaultDueWindowDays", 0, 90),
    generationHorizonMonths: input.int("generationHorizonMonths", 1, 24),
    maxEvidenceSizeMb: input.int("maxEvidenceSizeMb", 1, 100),
    holidays: holidays.sort(),
    allowDefinitionSelfApproval: input.bool("allowDefinitionSelfApproval"),
  };
  await saveConfigDoc(caller, "system", settings);
  return { ok: true };
});

export const saveNotificationSettings = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const rule = input.object("defaultReminderRule");
  const ints = (v: unknown, name: string) => {
    if (!Array.isArray(v) || v.some((n) => !Number.isInteger(n) || n < 0 || n > 365)) throw fail.invalid(`${name} must be a list of days (0–365)`);
    return Array.from(new Set(v as number[])).sort((a, b) => b - a);
  };
  const settings = {
    enabled: input.bool("enabled"),
    notifyOnWorkflowEvents: input.bool("notifyOnWorkflowEvents"),
    defaultReminderRule: { offsetsDays: ints(rule.offsetsDays, "Reminder days"), escalationDays: ints(rule.escalationDays, "Escalation days") },
    overdueNotifyRoles: input.stringList("overdueNotifyRoles", 10),
  };
  await saveConfigDoc(caller, "notifications", settings);
  return { ok: true };
});

async function saveConfigDoc(caller: { uid: string; email: string }, id: "system" | "notifications", next: object) {
  const ref = db.doc(`config/${id}`);
  await db.runTransaction(async (tx) => {
    const before = await tx.get(ref);
    tx.set(ref, { ...next, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid });
    writeAudit(tx, caller, {
      action: id === "system" ? "SYSTEM_SETTINGS_UPDATED" : "NOTIFICATION_SETTINGS_UPDATED",
      recordType: "config",
      recordId: id,
      companyId: null,
      previous: before.data() ?? (id === "system" ? DEFAULT_SYSTEM : DEFAULT_NOTIFICATIONS),
      next,
    });
  });
}

export const saveStatutoryReference = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const id = input.optId("referenceId");
  const data = {
    lawName: input.string("lawName", { max: 200 }),
    actName: input.string("actName", { max: 200 }),
    ruleName: input.optString("ruleName", 200) ?? "",
    section: input.optString("section", 120) ?? "",
    jurisdiction: input.string("jurisdiction", { max: 60 }),
    description: input.optString("description", 4000) ?? "",
    sourceUrl: input.optString("sourceUrl", 500) ?? "",
    active: input.optBool("active", true),
  };
  if (data.sourceUrl && !/^https:\/\//.test(data.sourceUrl)) throw fail.invalid("Source URL must start with https://");
  data.jurisdiction = data.jurisdiction.trim().toUpperCase();
  await requireJurisdiction(data.jurisdiction);
  const ref = id ? db.doc(`statutoryReferences/${id}`) : db.collection("statutoryReferences").doc();
  await db.runTransaction(async (tx) => {
    const before = id ? await tx.get(ref) : null;
    if (id && !before?.exists) throw fail.notFound("Statutory reference");
    // customized: a later library reload leaves this reference as the Super Admin saved it.
    tx.set(ref, { ...data, customized: true, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid }, { merge: true });
    writeAudit(tx, caller, { action: before ? "STATUTORY_REFERENCE_UPDATED" : "STATUTORY_REFERENCE_CREATED", recordType: "statutoryReference", recordId: ref.id, companyId: null, previous: before?.data() ?? null, next: data });
  });
  return { referenceId: ref.id };
});

/** Create or update a compliance template. Every save increments the template version. */
export const saveTemplate = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const id = input.optId("templateId");
  const lookups = await loadLookups();
  const content = coerceDefinitionContent(input.object("content"));
  const errors = validateDefinitionContent(content, lookupCodes(lookups));
  const conditions = input.object("conditions") as unknown as RuleGroup;
  const ruleErrors = validateRuleGroup(conditions, APPLICABILITY_FIELD_NAMES);
  if (conditions.kind !== "group") ruleErrors.unshift("Conditions must be a rule group");
  if (ruleErrors.length) errors.conditions = ruleErrors.slice(0, 5).join("; ");
  if (Object.keys(errors).length) throw fail.invalid("Please correct the highlighted fields", { fieldErrors: errors });
  const active = input.optBool("active", true);
  const jurisdiction = (input.optString("jurisdiction", 60) ?? "CENTRAL").trim().toUpperCase();
  if (!jurisdictionCodes(lookups).includes(jurisdiction)) errors.jurisdiction = "Jurisdiction must be CENTRAL or a configured state";
  if (Object.keys(errors).length) throw fail.invalid("Please correct the highlighted fields", { fieldErrors: errors });
  const col = db.collection("complianceTemplates");
  const ref = id ? col.doc(id) : col.doc();
  await db.runTransaction(async (tx) => {
    const dupe = await tx.get(col.where("content.code", "==", normalizeCode(content.code)).limit(2));
    if (dupe.docs.some((d) => d.id !== ref.id)) throw fail.exists(`A template with code ${content.code} already exists`);
    const before = id ? await tx.get(ref) : null;
    if (id && !before?.exists) throw fail.notFound("Template");
    const version = ((before?.get("version") as number | undefined) ?? 0) + 1;
    tx.set(ref, {
      content,
      conditions,
      active,
      version,
      jurisdiction,
      // Kept for history; customized stops a library reload from overwriting this template.
      library: before?.get("library") ?? null,
      customized: true,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: caller.uid,
    });
    writeAudit(tx, caller, {
      action: before ? "TEMPLATE_UPDATED" : "TEMPLATE_CREATED",
      recordType: "complianceTemplate",
      recordId: ref.id,
      companyId: null,
      previous: before?.data() ?? null,
      next: { content, conditions, active, version, jurisdiction },
    });
  });
  return { templateId: ref.id };
});

/** "CENTRAL" plus every configured state code. */
function jurisdictionCodes(lookups: Awaited<ReturnType<typeof loadLookups>>): string[] {
  return ["CENTRAL", ...lookups.states.map((s) => s.code)];
}

async function requireJurisdiction(code: string): Promise<void> {
  if (!jurisdictionCodes(await loadLookups()).includes(code)) throw fail.invalid("Jurisdiction must be CENTRAL or a configured state code");
}

/**
 * Super Admin: load the built-in factory compliance library (Labour Codes,
 * other central laws, Gujarat and Maharashtra rules) into the statutory
 * references and compliance templates. With update=true, items not edited
 * since they were loaded are refreshed; edited items are never overwritten.
 */
export const loadFactoryLibrary = onCall({ ...opts, timeoutSeconds: 300 }, async (request) => {
  const caller = await requireSuperAdmin(request);
  const update = Input.of(request.data ?? {}).optBool("update", false);
  return loadComplianceLibrary(caller, { update });
});
