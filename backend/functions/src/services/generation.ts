/**
 * Applicability evaluation and obligation generation for one company.
 *
 * Used by the callable API (manual runs by a Company Admin) and by the daily
 * maintenance job. Generation is idempotent: obligation ids are deterministic
 * (definition + establishment + period) and documents are only ever created,
 * never overwritten, so repeated runs cannot duplicate or reset obligations.
 */
import { FieldValue } from "firebase-admin/firestore";
import { addMonths, todayInIndia, ymd, daysInMonth, addDays } from "../domain/dates";
import { dueWindowStart, PlannedObligation, planObligations, PlannableDefinition } from "../domain/obligations";
import { evaluateRules } from "../domain/ruleEngine";
import { DefinitionContent, ObligationStatus } from "../domain/types";
import { timeBasedStatus } from "../domain/workflow";
import { writeAudit } from "./audit";
import { chunk, db } from "./common";
import { CompanyContext, EvaluationTarget, loadCompanyContext, targetsForScope } from "./companyData";
import { findFrequency, loadLookups, loadNotificationSettings, loadSystemSettings, Lookups, SystemSettings } from "./config";

export interface Actor {
  uid: string;
  email: string;
}

export interface ActiveDefinition extends PlannableDefinition {
  status: string;
}

export interface ApplicabilityRecord {
  definitionId: string;
  definitionVersion: number;
  establishmentId: string | null;
  establishmentName: string;
  applicable: boolean;
  matchedConditions: string[];
  unmatchedConditions: string[];
}

/** Approved, active definitions whose effective window has not ended. */
export async function loadActiveDefinitions(companyId: string, today: string, onlyId?: string): Promise<ActiveDefinition[]> {
  const col = db.collection(`companies/${companyId}/definitions`);
  const docs = onlyId ? [await col.doc(onlyId).get()].filter((d) => d.exists) : (await col.where("status", "==", "ACTIVE").get()).docs;
  return docs
    .filter((d) => d.get("status") === "ACTIVE" && d.get("current") && d.get("currentVersion"))
    .map((d) => ({ id: d.id, version: d.get("currentVersion") as number, content: d.get("current") as DefinitionContent, status: "ACTIVE" }))
    .filter((d) => !d.content.effectiveTo || d.content.effectiveTo >= today);
}

export function applicabilityId(definitionId: string, establishmentId: string | null): string {
  return `${definitionId}__${establishmentId ?? "COMPANY"}`;
}

export function evaluateDefinition(def: ActiveDefinition, targets: EvaluationTarget[]): ApplicabilityRecord[] {
  return targets.map((t) => {
    const r = evaluateRules(def.content.applicability, t.facts);
    return {
      definitionId: def.id,
      definitionVersion: def.version,
      establishmentId: t.establishmentId,
      establishmentName: t.name,
      applicable: r.matched,
      matchedConditions: r.matchedConditions.map((m) => m.description).slice(0, 50),
      unmatchedConditions: r.unmatchedConditions.map((m) => m.description).slice(0, 50),
    };
  });
}

/** Evaluates and stores applicability for the given definitions. */
export async function evaluateAndStore(ctx: CompanyContext, defs: ActiveDefinition[], actor: Actor): Promise<ApplicabilityRecord[]> {
  const records = defs.flatMap((d) => evaluateDefinition(d, targetsForScope(ctx, d.content.scope)));
  for (const group of chunk(records, 400)) {
    const batch = db.batch();
    for (const r of group) {
      batch.set(db.doc(`companies/${ctx.companyId}/applicability/${applicabilityId(r.definitionId, r.establishmentId)}`), {
        ...r,
        ruleVersion: r.definitionVersion,
        evaluatedAt: FieldValue.serverTimestamp(),
        evaluatedBy: actor.uid,
      });
    }
    await batch.commit();
  }
  return records;
}

export interface GenerationOptions {
  fromDate?: string;
  toDate?: string;
  definitionId?: string;
}

export interface GenerationResult {
  evaluated: number;
  applicable: number;
  planned: number;
  created: number;
  fromDate: string;
  toDate: string;
}

function horizonEnd(today: string, months: number): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const end = addMonths(y, m, months);
  return ymd(end.year, end.month, daysInMonth(end.year, end.month));
}

export function dueWindowDays(ctx: CompanyContext, system: SystemSettings): number {
  const d = ctx.company.settings?.dueWindowDays;
  return typeof d === "number" ? d : system.defaultDueWindowDays;
}

/** Builds the stored obligation document for a planned obligation. */
export function obligationDoc(
  ctx: CompanyContext,
  def: ActiveDefinition,
  p: PlannedObligation,
  today: string,
  windowDays: number,
  defaultReminderOffsets: number[],
  extra: Record<string, unknown> = {},
) {
  const c = def.content;
  const offsets = c.reminderRule.offsetsDays.length ? c.reminderRule.offsetsDays : defaultReminderOffsets;
  const windowStart = dueWindowStart(p.dueDate, offsets.length ? [Math.max(...offsets, windowDays)] : [], windowDays);
  const status: ObligationStatus = timeBasedStatus("PENDING", p.dueDate, today, windowStart);
  return {
    obligationId: p.id,
    companyId: ctx.companyId,
    definitionId: def.id,
    definitionVersion: def.version,
    code: c.code,
    title: c.title,
    complianceType: c.complianceType,
    criticality: c.criticality,
    frequency: c.frequency,
    department: c.department,
    legalReference: [c.actName || c.lawName, c.ruleName, c.section].filter(Boolean).join(", "),
    establishmentId: p.establishmentId,
    establishmentName: p.establishmentName,
    period: p.period,
    periodKey: p.period.key,
    eventDate: p.eventDate,
    dueDate: p.dueDate,
    dueWindowStart: windowStart,
    requirements: {
      makerRequired: c.makerRequired,
      checkerRequired: c.checkerRequired,
      approverRequired: c.approverRequired,
      evidenceRequired: c.evidenceRequired,
    },
    evidenceTypes: c.evidenceTypes,
    reminderRule: { offsetsDays: offsets, escalationDays: c.reminderRule.escalationDays },
    status,
    overdue: today > p.dueDate,
    makerId: null,
    checkerId: null,
    approverId: null,
    makerName: null,
    checkerName: null,
    approverName: null,
    submittedBy: null,
    verifiedBy: null,
    approvedBy: null,
    submissionVersion: 0,
    evidenceCount: 0,
    locked: false,
    draft: null,
    lastRemarks: null,
    completedAt: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    ...extra,
  };
}

/** Creates documents (with their first history entry) that do not exist yet. Returns the number created. */
export async function createIfAbsent(docs: Array<{ path: string; data: Record<string, unknown>; history: Record<string, unknown> }>): Promise<number> {
  let created = 0;
  const createOne = async (d: (typeof docs)[number]) => {
    const ref = db.doc(d.path);
    const batch = db.batch();
    batch.create(ref, d.data);
    batch.create(ref.collection("history").doc(), d.history);
    await batch.commit();
  };
  const isAlreadyExists = (e: unknown) => (e as { code?: number }).code === 6;
  for (const group of chunk(docs, 200)) {
    const snaps = await db.getAll(...group.map((d) => db.doc(d.path)));
    const fresh = group.filter((_, i) => !snaps[i].exists);
    if (fresh.length === 0) continue;
    const batch = db.batch();
    for (const d of fresh) {
      const ref = db.doc(d.path);
      batch.create(ref, d.data);
      batch.create(ref.collection("history").doc(), d.history);
    }
    try {
      await batch.commit();
      created += fresh.length;
    } catch (e) {
      if (!isAlreadyExists(e)) throw e;
      // A concurrent run created some of them first: create the rest one by one.
      for (const d of fresh) {
        try {
          await createOne(d);
          created++;
        } catch (inner) {
          if (!isAlreadyExists(inner)) throw inner;
        }
      }
    }
  }
  return created;
}

/** Evaluates applicability and generates missing obligations for one company. */
export async function generateForCompany(companyId: string, actor: Actor, opts: GenerationOptions = {}): Promise<GenerationResult> {
  const today = todayInIndia();
  const [ctx, lookups, system, notifications] = await Promise.all([
    loadCompanyContext(companyId),
    loadLookups(),
    loadSystemSettings(),
    loadNotificationSettings(),
  ]);
  const fromDate = opts.fromDate ?? addDays(today, -31);
  const toDate = opts.toDate ?? horizonEnd(today, system.generationHorizonMonths);
  const defs = await loadActiveDefinitions(companyId, today, opts.definitionId);
  const records = await evaluateAndStore(ctx, defs, actor);
  const holidays = new Set(system.holidays);
  const windowDays = dueWindowDays(ctx, system);
  const docs: Array<{ path: string; data: Record<string, unknown>; history: Record<string, unknown> }> = [];
  let planned = 0;
  for (const def of defs) {
    if (def.content.eventBased) continue;
    const frequency = safeFrequency(lookups, def.content.frequency);
    if (!frequency) continue;
    const targets = records
      .filter((r) => r.definitionId === def.id && r.applicable)
      .map((r) => ({ establishmentId: r.establishmentId, establishmentName: r.establishmentId ? r.establishmentName : null }));
    if (targets.length === 0) continue;
    // Never generate obligations due before the definition became effective.
    const from = def.content.effectiveFrom > fromDate ? def.content.effectiveFrom : fromDate;
    const plans = planObligations(def, targets, frequency, { fromDate: from, toDate, holidays });
    planned += plans.length;
    for (const p of plans) {
      docs.push({
        path: `companies/${companyId}/obligations/${p.id}`,
        data: obligationDoc(ctx, def, p, today, windowDays, notifications.defaultReminderRule.offsetsDays),
        history: historyEntry(actor, "GENERATED", null, "PENDING", `Generated from ${def.content.code} v${def.version}`),
      });
    }
  }
  const created = await createIfAbsent(docs);
  const result: GenerationResult = {
    evaluated: records.length,
    applicable: records.filter((r) => r.applicable).length,
    planned,
    created,
    fromDate,
    toDate,
  };
  const batch = db.batch();
  writeAudit(batch, actor, {
    action: "OBLIGATIONS_GENERATED",
    recordType: "company",
    recordId: companyId,
    companyId,
    next: { ...result, definitionId: opts.definitionId ?? null },
  });
  await batch.commit();
  return result;
}

function safeFrequency(lookups: Lookups, code: string) {
  try {
    return findFrequency(lookups, code);
  } catch {
    return null;
  }
}

/** A workflow history entry (obligations/{id}/history). History entries are never updated. */
export function historyEntry(
  actor: Actor & { displayName?: string },
  action: string,
  fromStatus: ObligationStatus | null,
  toStatus: ObligationStatus,
  remarks: string | null,
  extra: Record<string, unknown> = {},
) {
  return {
    action,
    fromStatus,
    toStatus,
    remarks,
    actorId: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName ?? actor.email,
    at: FieldValue.serverTimestamp(),
    ...extra,
  };
}
