/**
 * Company compliance definitions: create / edit (as pending versions),
 * approve / reject, activate / deactivate, duplicate and import.
 *
 * Firestore layout (all writes happen here; clients only read):
 *   companies/{cid}/definitions/{defId}
 *     code, status, currentVersion, pendingVersion, latestVersion,
 *     current (approved content or null), pending (pending content or null),
 *     lastProposed (most recent proposed content, kept after rejection),
 *     title, titleNormalized, searchTokens, complianceType, frequency,
 *     criticality, scope, createdBy, createdAt, approvedBy, approvedAt, updatedAt
 *   companies/{cid}/definitions/{defId}/versions/{n}
 *     version, content, status (PENDING_APPROVAL|APPROVED|REJECTED|SUPERSEDED),
 *     changedFields, proposedBy, proposedAt, decidedBy, decidedAt, remarks
 *   companies/{cid}/definitionCodes/{CODE}  → { definitionId }  (code uniqueness)
 *
 * Previous versions are never modified except for their status, so history is
 * preserved. Obligations store the definition version they were generated from.
 */
import { FieldValue, Transaction } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import {
  changedFields,
  coerceDefinitionContent,
  decidePendingVersion,
  decideStatusChange,
  DefinitionState,
  LifecycleDecision,
  normalizeCode,
  normalizeTitle,
  planProposal,
  searchTokens,
  validateDefinitionContent,
} from "../domain/definitions";
import { detectDuplicate, ExistingDefinition } from "../domain/recommendations";
import { DefinitionContent, DefinitionStatus } from "../domain/types";
import { CompanyCaller, loadMembers, requireCompanyCaller } from "../services/access";
import { writeAudit } from "../services/audit";
import { db, fail, Input, REGION } from "../services/common";
import { loadLookups, loadSystemSettings, lookupCodes } from "../services/config";

const opts = { region: REGION };
const MAX_IMPORT_ROWS = 200;

const defsCol = (companyId: string) => db.collection(`companies/${companyId}/definitions`);
const codeRef = (companyId: string, code: string) => db.doc(`companies/${companyId}/definitionCodes/${encodeURIComponent(code)}`);

function unwrap<T>(d: LifecycleDecision<T>): T {
  if (d.ok) return d.value;
  if (d.code === "PERMISSION_DENIED") throw fail.denied(d.message);
  if (d.code === "CONFLICT") throw fail.conflict(d.message);
  throw fail.invalid(d.message);
}

function stateOf(data: FirebaseFirestore.DocumentData): DefinitionState {
  return {
    status: data.status as DefinitionStatus,
    currentVersion: (data.currentVersion as number | null) ?? null,
    pendingVersion: (data.pendingVersion as number | null) ?? null,
    latestVersion: (data.latestVersion as number) ?? 0,
  };
}

/** Denormalised fields used for listing, filtering and searching. */
function listingFields(c: DefinitionContent) {
  return {
    code: c.code,
    title: c.title,
    titleNormalized: normalizeTitle(c.title),
    searchTokens: searchTokens(c),
    complianceType: c.complianceType,
    frequency: c.frequency,
    criticality: c.criticality,
    scope: c.scope,
    department: c.department,
    eventBased: c.eventBased,
  };
}

/** Validates content against configured lookups and the statutory reference, throwing field errors. */
export async function validateOrThrow(content: DefinitionContent): Promise<void> {
  const lookups = await loadLookups();
  const errors = validateDefinitionContent(content, lookupCodes(lookups));
  if (content.statutoryReferenceId) {
    const ref = await db.doc(`statutoryReferences/${content.statutoryReferenceId}`).get();
    if (!ref.exists || ref.get("active") === false) errors.statutoryReferenceId = "Statutory reference was not found or is inactive";
  }
  if (Object.keys(errors).length) throw fail.invalid("Please correct the highlighted fields", { fieldErrors: errors });
}

/** Title / legal-reference duplicates among the company's other definitions (warnings only). */
async function duplicateWarnings(companyId: string, content: DefinitionContent, ignoreId?: string): Promise<string[]> {
  const snap = await defsCol(companyId).select("code", "current", "pending", "lastProposed").get();
  const existing: ExistingDefinition[] = snap.docs.map((d) => {
    const c = (d.get("current") ?? d.get("pending") ?? d.get("lastProposed") ?? {}) as Partial<DefinitionContent>;
    return { id: d.id, code: String(d.get("code") ?? ""), title: c.title ?? "", actName: c.actName ?? "", ruleName: c.ruleName ?? "", section: c.section ?? "" };
  });
  // Code uniqueness is enforced separately; here we only warn about lookalikes.
  const dup = detectDuplicate({ ...content, code: `\u0000${content.code}` }, existing, ignoreId);
  if (dup.status === "DUPLICATE_TITLE") return [`Another definition already has the same title (${dup.definitionId})`];
  if (dup.status === "DUPLICATE_REFERENCE") return [`Another definition already cites the same legal reference (${dup.definitionId})`];
  return [];
}

/** Creates a new definition with version 1 pending approval, reserving its code. Runs inside a transaction. */
export async function createInTx(tx: Transaction, caller: CompanyCaller, content: DefinitionContent, auditAction: string, extra: Record<string, unknown> = {}): Promise<string> {
  const codeDoc = codeRef(caller.companyId, content.code);
  const taken = await tx.get(codeDoc);
  if (taken.exists) throw fail.exists(`A compliance definition with code ${content.code} already exists`);
  const ref = defsCol(caller.companyId).doc();
  const plan = unwrap(planProposal(null));
  tx.set(codeDoc, { definitionId: ref.id, createdAt: FieldValue.serverTimestamp() });
  tx.set(ref, {
    ...listingFields(content),
    status: plan.status,
    currentVersion: null,
    pendingVersion: plan.version,
    latestVersion: plan.version,
    current: null,
    pending: content,
    lastProposed: content,
    createdBy: caller.uid,
    createdByName: caller.displayName || caller.email,
    createdAt: FieldValue.serverTimestamp(),
    approvedBy: null,
    approvedAt: null,
    updatedAt: FieldValue.serverTimestamp(),
    ...extra,
  });
  tx.set(ref.collection("versions").doc(String(plan.version)), {
    version: plan.version,
    content,
    status: "PENDING_APPROVAL",
    changedFields: changedFields(null, content),
    proposedBy: caller.uid,
    proposedByName: caller.displayName || caller.email,
    proposedAt: FieldValue.serverTimestamp(),
    decidedBy: null,
    decidedAt: null,
    remarks: null,
  });
  writeAudit(tx, caller, { action: auditAction, recordType: "definition", recordId: ref.id, companyId: caller.companyId, next: { version: plan.version, content, ...extra } });
  return ref.id;
}

/**
 * Company Admin: create a definition, or propose a change to an existing one.
 * The code of an existing definition cannot be changed (duplicate it instead).
 */
export const saveDefinition = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const definitionId = input.optId("definitionId");
  const content = coerceDefinitionContent(input.object("content"));
  const remarks = input.optString("remarks", 1000);
  await validateOrThrow(content);
  const warnings = await duplicateWarnings(companyId, content, definitionId ?? undefined);

  if (!definitionId) {
    const id = await db.runTransaction((tx) => createInTx(tx, caller, content, "DEFINITION_CREATED"));
    return { definitionId: id, version: 1, warnings };
  }

  const ref = defsCol(companyId).doc(definitionId);
  const version = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw fail.notFound("Compliance definition");
    const data = snap.data()!;
    if (data.code !== content.code) throw fail.invalid("The code of an existing definition cannot be changed. Duplicate the definition to use a new code.", { fieldErrors: { code: "Code cannot be changed" } });
    const state = stateOf(data);
    const expected = input.raw("expectedVersion");
    if (expected !== undefined && expected !== state.latestVersion) throw fail.conflict("This definition was changed by someone else. Refresh and try again.");
    const plan = unwrap(planProposal(state));
    const base = (data.current ?? data.pending ?? data.lastProposed ?? null) as DefinitionContent | null;
    const fields = changedFields(plan.replacesPending ? ((data.current as DefinitionContent | null) ?? null) : base, content);
    if (fields.length === 0) throw fail.invalid("No changes to save");
    tx.update(ref, {
      ...(data.current ? {} : listingFields(content)),
      status: plan.status,
      pendingVersion: plan.version,
      latestVersion: Math.max(state.latestVersion, plan.version),
      pending: content,
      lastProposed: content,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(ref.collection("versions").doc(String(plan.version)), {
      version: plan.version,
      content,
      status: "PENDING_APPROVAL",
      changedFields: fields,
      proposedBy: caller.uid,
      proposedByName: caller.displayName || caller.email,
      proposedAt: FieldValue.serverTimestamp(),
      decidedBy: null,
      decidedAt: null,
      remarks: remarks ?? null,
    });
    writeAudit(tx, caller, {
      action: plan.replacesPending ? "DEFINITION_PENDING_VERSION_REPLACED" : "DEFINITION_CHANGE_PROPOSED",
      recordType: "definition",
      recordId: definitionId,
      companyId,
      previous: base,
      next: { version: plan.version, changedFields: fields, content },
      reason: remarks,
    });
    return plan.version;
  });
  return { definitionId, version, warnings };
});

/** Company Admin: approve or reject the pending version of a definition. */
export const decideDefinition = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const definitionId = input.id("definitionId");
  const version = input.int("version", 1, 100_000);
  const decision = input.oneOf("decision", ["APPROVE", "REJECT"] as const);
  const remarks = input.optString("remarks", 1000);
  if (decision === "REJECT" && !remarks) throw fail.invalid("Remarks are required when rejecting a definition");
  const [system, company] = await Promise.all([loadSystemSettings(), db.doc(`companies/${companyId}`).get()]);
  // Self-approval needs both the platform and the company to allow it, except that
  // a customer company with a single administrator has nobody else to ask.
  const soleAdmin = async () => (await loadMembers(companyId)).filter((m) => m.roles.includes("COMPANY_ADMIN")).length === 1;
  const selfApprovalAllowed =
    (system.allowDefinitionSelfApproval === true && company.get("settings.allowDefinitionSelfApproval") === true) || (!!company.get("billing.accountId") && (await soleAdmin()));

  const ref = defsCol(companyId).doc(definitionId);
  const status = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw fail.notFound("Compliance definition");
    const data = snap.data()!;
    const versionRef = ref.collection("versions").doc(String(version));
    const versionSnap = await tx.get(versionRef);
    if (!versionSnap.exists) throw fail.notFound("Definition version");
    const outcome = unwrap(
      decidePendingVersion(stateOf(data), version, decision, { actorUid: caller.uid, proposedBy: String(versionSnap.get("proposedBy")), selfApprovalAllowed }),
    );
    const content = versionSnap.get("content") as DefinitionContent;
    const decided = { decidedBy: caller.uid, decidedByName: caller.displayName || caller.email, decidedAt: FieldValue.serverTimestamp(), remarks: remarks ?? null };
    tx.update(versionRef, { status: decision === "APPROVE" ? "APPROVED" : "REJECTED", ...decided });
    if (outcome.supersedes !== null) tx.update(ref.collection("versions").doc(String(outcome.supersedes)), { status: "SUPERSEDED" });
    const update: Record<string, unknown> = { status: outcome.status, pendingVersion: null, pending: null, updatedAt: FieldValue.serverTimestamp() };
    if (decision === "APPROVE") {
      Object.assign(update, listingFields(content), {
        current: content,
        currentVersion: outcome.currentVersion,
        approvedBy: caller.uid,
        approvedByName: caller.displayName || caller.email,
        approvedAt: FieldValue.serverTimestamp(),
      });
    }
    tx.update(ref, update);
    writeAudit(tx, caller, {
      action: decision === "APPROVE" ? "DEFINITION_VERSION_APPROVED" : "DEFINITION_VERSION_REJECTED",
      recordType: "definition",
      recordId: definitionId,
      companyId,
      previous: { status: data.status, currentVersion: data.currentVersion ?? null },
      next: { status: outcome.status, currentVersion: outcome.currentVersion, decidedVersion: version },
      reason: remarks,
    });
    return outcome.status;
  });
  return { status };
});

/** Company Admin: activate or deactivate an approved definition. */
export const setDefinitionStatus = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const definitionId = input.id("definitionId");
  const to = input.oneOf("status", ["ACTIVE", "INACTIVE"] as const);
  const reason = input.string("reason", { max: 1000 });
  const ref = defsCol(companyId).doc(definitionId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw fail.notFound("Compliance definition");
    const status = unwrap(decideStatusChange(stateOf(snap.data()!), to));
    tx.update(ref, { status, updatedAt: FieldValue.serverTimestamp() });
    writeAudit(tx, caller, {
      action: to === "ACTIVE" ? "DEFINITION_ACTIVATED" : "DEFINITION_DEACTIVATED",
      recordType: "definition",
      recordId: definitionId,
      companyId,
      previous: { status: snap.get("status") },
      next: { status },
      reason,
    });
  });
  return { ok: true };
});

/** Company Admin: copy a definition under a new code (and optionally a new title) as a new pending definition. */
export const duplicateDefinition = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const sourceId = input.id("definitionId");
  const newCode = normalizeCode(input.string("code", { max: 40 }));
  const newTitle = input.optString("title", 200);
  const source = await defsCol(companyId).doc(sourceId).get();
  if (!source.exists) throw fail.notFound("Compliance definition");
  const base = (source.get("current") ?? source.get("pending") ?? source.get("lastProposed")) as DefinitionContent | null;
  if (!base) throw fail.conflict("The source definition has no content to copy");
  const content: DefinitionContent = { ...base, code: newCode, title: newTitle ?? `${base.title} (copy)` };
  await validateOrThrow(content);
  const id = await db.runTransaction((tx) => createInTx(tx, caller, content, "DEFINITION_DUPLICATED", { duplicatedFrom: sourceId }));
  return { definitionId: id };
});

/**
 * Company Admin: import definitions. Each row is validated and created as a
 * new definition pending approval. Rows with errors or existing codes are
 * reported and skipped; valid rows are still imported.
 */
export const importDefinitions = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const rows = input.raw("rows");
  if (!Array.isArray(rows) || rows.length === 0) throw fail.invalid("rows must be a non-empty list");
  if (rows.length > MAX_IMPORT_ROWS) throw fail.invalid(`At most ${MAX_IMPORT_ROWS} definitions can be imported at once`);
  const lookups = await loadLookups();
  const codes = lookupCodes(lookups);
  const seen = new Set<string>();
  const results: Array<{ row: number; code: string; ok: boolean; definitionId?: string; errors?: Record<string, string> }> = [];
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      results.push({ row: i + 1, code: "", ok: false, errors: { row: "Row must be an object" } });
      continue;
    }
    const content = coerceDefinitionContent(raw as Record<string, unknown>);
    const errors = validateDefinitionContent(content, codes);
    if (seen.has(content.code)) errors.code = "Code appears more than once in this import";
    seen.add(content.code);
    if (Object.keys(errors).length) {
      results.push({ row: i + 1, code: content.code, ok: false, errors });
      continue;
    }
    try {
      const id = await db.runTransaction((tx) => createInTx(tx, caller, content, "DEFINITION_IMPORTED"));
      results.push({ row: i + 1, code: content.code, ok: true, definitionId: id });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not import this row";
      results.push({ row: i + 1, code: content.code, ok: false, errors: { row: message } });
    }
  }
  const imported = results.filter((r) => r.ok).length;
  return { imported, failed: results.length - imported, results };
});
