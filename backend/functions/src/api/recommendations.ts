/**
 * Rule-based compliance recommendations.
 *
 * Admin-maintained templates (complianceTemplates) are matched against the
 * company and its establishments. Results are stored at
 * companies/{cid}/recommendations/{templateId} for review. Nothing is activated
 * automatically: accepting a recommendation creates a definition that still
 * needs approval through the normal definition workflow.
 */
import { FieldValue } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { todayInIndia } from "../domain/dates";
import { coerceDefinitionContent, normalizeCode } from "../domain/definitions";
import { ExistingDefinition, recommend } from "../domain/recommendations";
import { ComplianceTemplate, DefinitionContent } from "../domain/types";
import { requireCompanyCaller } from "../services/access";
import { writeAudit } from "../services/audit";
import { db, fail, Input, REGION } from "../services/common";
import { statesCoveredForCompany } from "../services/billing";
import { allTargets, loadCompanyContext } from "../services/companyData";
import { createInTx, validateOrThrow } from "./definitions";

const opts = { region: REGION };

/** Decisions that are kept when recommendations are regenerated. */
const STICKY = new Set(["ACCEPTED", "REJECTED"]);

/** Company Admin: (re)generate recommendations for the company. */
export const generateRecommendations = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const [states, ctx, templatesSnap, defsSnap] = await Promise.all([
    statesCoveredForCompany(companyId),
    loadCompanyContext(companyId),
    db.collection("complianceTemplates").where("active", "==", true).get(),
    db.collection(`companies/${companyId}/definitions`).select("code", "current", "pending", "lastProposed").get(),
  ]);
  // A plan can limit which states' law lists are included; central laws always are.
  const included = templatesSnap.docs.filter((d) => {
    const jurisdiction = String(d.get("jurisdiction") ?? "CENTRAL");
    return states === null || jurisdiction === "CENTRAL" || states.includes(jurisdiction);
  });
  const templates: ComplianceTemplate[] = included.map((d) => ({
    id: d.id,
    version: (d.get("version") as number) ?? 1,
    active: true,
    conditions: d.get("conditions"),
    content: d.get("content") as DefinitionContent,
  }));
  const existing: ExistingDefinition[] = defsSnap.docs.map((d) => {
    const c = (d.get("current") ?? d.get("pending") ?? d.get("lastProposed") ?? {}) as Partial<DefinitionContent>;
    return { id: d.id, code: String(d.get("code") ?? ""), title: c.title ?? "", actName: c.actName ?? "", ruleName: c.ruleName ?? "", section: c.section ?? "" };
  });
  const results = recommend(templates, allTargets(ctx), existing);

  const col = db.collection(`companies/${companyId}/recommendations`);
  const previous = await col.get();
  const prevById = new Map(previous.docs.map((d) => [d.id, d.data()]));
  const today = todayInIndia();
  let fresh = 0;
  const batch = db.batch();
  for (const r of results) {
    const prev = prevById.get(r.templateId);
    const prevStatus = String(prev?.status ?? "");
    const deferredActive = prevStatus === "DEFERRED" && typeof prev?.deferredUntil === "string" && prev.deferredUntil > today;
    const keepDecision = STICKY.has(prevStatus) || deferredActive;
    if (!prev) fresh++;
    batch.set(col.doc(r.templateId), {
      ...r,
      status: keepDecision ? prevStatus : "PENDING",
      generatedAt: FieldValue.serverTimestamp(),
      ...(keepDecision ? {} : { decidedBy: null, decidedAt: null, remarks: null, deferredUntil: null, definitionId: null }),
    }, { merge: true });
  }
  // Recommendations that no longer match are marked stale (kept for history).
  const matched = new Set(results.map((r) => r.templateId));
  for (const d of previous.docs) {
    if (!matched.has(d.id) && d.get("status") === "PENDING") batch.update(d.ref, { status: "NO_LONGER_MATCHES", generatedAt: FieldValue.serverTimestamp() });
  }
  writeAudit(batch, caller, {
    action: "RECOMMENDATIONS_GENERATED",
    recordType: "company",
    recordId: companyId,
    companyId,
    next: { matched: results.length, new: fresh, templatesEvaluated: templates.length },
  });
  await batch.commit();
  return { matched: results.length, new: fresh };
});

/**
 * Company Admin: decide on a recommendation.
 *  ACCEPT – creates a definition pending approval (optionally with edited content)
 *  REJECT – requires remarks
 *  DEFER  – hides the recommendation until a date
 */
export const decideRecommendation = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const templateId = input.id("templateId");
  const decision = input.oneOf("decision", ["ACCEPT", "REJECT", "DEFER"] as const);
  const remarks = input.optString("remarks", 1000);
  const ref = db.doc(`companies/${companyId}/recommendations/${templateId}`);
  const snap = await ref.get();
  if (!snap.exists) throw fail.notFound("Recommendation");
  const status = String(snap.get("status"));
  if (status === "ACCEPTED") throw fail.conflict("This recommendation has already been accepted");

  if (decision === "REJECT" || decision === "DEFER") {
    if (decision === "REJECT" && !remarks) throw fail.invalid("Remarks are required when rejecting a recommendation");
    const deferredUntil = decision === "DEFER" ? input.date("deferredUntil") : null;
    if (deferredUntil && deferredUntil <= todayInIndia()) throw fail.invalid("Defer until must be a future date");
    const batch = db.batch();
    const next = { status: decision === "REJECT" ? "REJECTED" : "DEFERRED", remarks: remarks ?? null, deferredUntil, decidedBy: caller.uid, decidedAt: FieldValue.serverTimestamp() };
    batch.update(ref, next);
    writeAudit(batch, caller, { action: `RECOMMENDATION_${next.status}`, recordType: "recommendation", recordId: templateId, companyId, previous: { status }, next: { status: next.status, deferredUntil }, reason: remarks });
    await batch.commit();
    return { status: next.status };
  }

  // ACCEPT: start from the template content (at the version that was recommended) unless edited content is supplied.
  const template = await db.doc(`complianceTemplates/${templateId}`).get();
  if (!template.exists) throw fail.notFound("Compliance template");
  const edited = input.raw("content");
  const content = edited !== undefined && edited !== null
    ? coerceDefinitionContent(input.object("content"))
    : { ...(template.get("content") as DefinitionContent), code: normalizeCode(String(template.get("content.code"))) };
  await validateOrThrow(content);
  const definitionId = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get("status") === "ACCEPTED") throw fail.conflict("This recommendation has already been accepted");
    const id = await createInTx(tx, caller, content, "DEFINITION_CREATED_FROM_RECOMMENDATION", {
      sourceTemplateId: templateId,
      sourceTemplateVersion: template.get("version") ?? null,
    });
    tx.update(ref, { status: "ACCEPTED", definitionId: id, remarks: remarks ?? null, decidedBy: caller.uid, decidedAt: FieldValue.serverTimestamp() });
    writeAudit(tx, caller, { action: "RECOMMENDATION_ACCEPTED", recordType: "recommendation", recordId: templateId, companyId, previous: { status }, next: { status: "ACCEPTED", definitionId: id, edited: edited != null }, reason: remarks });
    return id;
  });
  return { status: "ACCEPTED", definitionId };
});
