/**
 * Evidence upload in three steps, so no file is ever public and every file is
 * checked by the server:
 *
 *  1. beginEvidenceUpload   – the server checks permission, file type and size
 *     and creates companies/{cid}/obligations/{oid}/evidence/{eid} with status
 *     PENDING_UPLOAD and the exact storage path.
 *  2. The client uploads the file to that path with the Firebase Storage SDK.
 *     storage.rules only accept the upload from the same user, with the
 *     declared size and content type, while the record is PENDING_UPLOAD.
 *  3. completeEvidenceUpload – the server reads the stored object's metadata,
 *     verifies it and marks the evidence ACTIVE (a new version when it
 *     replaces earlier evidence).
 *
 * Files are downloaded with the Storage SDK; storage.rules allow reads only to
 * active company members with access to the obligation's establishment.
 */
import { FieldValue } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { CompanyRole, PRE_SUBMISSION_STATUSES, ObligationStatus } from "../domain/types";
import { CompanyCaller, requireCompanyCaller, requireEstablishmentAccess } from "../services/access";
import { writeAudit } from "../services/audit";
import { db, fail, Input, REGION, storage } from "../services/common";
import { EvidenceTypeConfig, loadLookups, loadSystemSettings } from "../services/config";
import { historyEntry } from "../services/generation";

const opts = { region: REGION };

/** Throws unless the caller may add or remove evidence on this obligation right now. */
function requireEvidenceEditor(caller: CompanyCaller, o: FirebaseFirestore.DocumentData): void {
  requireEstablishmentAccess(caller, (o.establishmentId as string | null) ?? null);
  if (o.locked) throw fail.conflict("This compliance is locked. It must be reopened before evidence can change.");
  if (!PRE_SUBMISSION_STATUSES.includes(o.status as ObligationStatus)) throw fail.conflict("Evidence can only be changed before submission or after the compliance is returned");
  const maker: CompanyRole = "MAKER";
  if (!caller.roles.includes(maker)) throw fail.denied("Only a Maker can upload or withdraw evidence");
  if (o.makerId && o.makerId !== caller.uid) throw fail.denied("Only the assigned Maker can change evidence for this compliance");
}

export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!cleaned || cleaned.startsWith(".")) throw fail.invalid("File name is not valid");
  return cleaned;
}

export function matchEvidenceType(types: EvidenceTypeConfig[], fileName: string, contentType: string): EvidenceTypeConfig | null {
  const ext = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  return (
    types.find(
      (t) => t.active !== false && t.extensions.map((e) => e.toLowerCase().replace(/^\./, "")).includes(ext) && t.mimeTypes.map((m) => m.toLowerCase()).includes(contentType.toLowerCase()),
    ) ?? null
  );
}

export const beginEvidenceUpload = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["MAKER"]);
  const obligationId = input.id("obligationId");
  const fileName = safeFileName(input.string("fileName", { max: 255 }));
  const contentType = input.string("contentType", { max: 120 }).toLowerCase();
  const sizeBytes = input.int("sizeBytes", 1, 1024 * 1024 * 1024);
  const description = input.optString("description", 500);
  const replacesEvidenceId = input.optId("replacesEvidenceId");

  const [lookups, system] = await Promise.all([loadLookups(), loadSystemSettings()]);
  if (sizeBytes > system.maxEvidenceSizeMb * 1024 * 1024) throw fail.invalid(`Files must be ${system.maxEvidenceSizeMb} MB or smaller`);

  const ref = db.doc(`companies/${companyId}/obligations/${obligationId}`);
  const snap = await ref.get();
  if (!snap.exists) throw fail.notFound("Obligation");
  const o = snap.data()!;
  requireEvidenceEditor(caller, o);
  const allowed = (o.evidenceTypes as string[] | undefined)?.length ? lookups.evidenceTypes.filter((t) => (o.evidenceTypes as string[]).includes(t.code)) : lookups.evidenceTypes;
  const type = matchEvidenceType(allowed, fileName, contentType);
  if (!type) {
    const names = allowed.flatMap((t) => t.extensions).map((e) => e.toUpperCase()).join(", ");
    throw fail.invalid(`This file type is not accepted here. Accepted: ${names || "none configured"}`);
  }
  if (replacesEvidenceId) {
    const old = await ref.collection("evidence").doc(replacesEvidenceId).get();
    if (!old.exists || old.get("status") !== "ACTIVE") throw fail.conflict("Only active evidence can be replaced");
  }
  const evidenceRef = ref.collection("evidence").doc();
  const storagePath = `evidence/${companyId}/${obligationId}/${evidenceRef.id}/${fileName}`;
  await evidenceRef.set({
    evidenceId: evidenceRef.id,
    obligationId,
    companyId,
    establishmentId: o.establishmentId ?? null,
    fileName,
    contentType,
    sizeBytes,
    evidenceType: type.code,
    description: description ?? "",
    storagePath,
    status: "PENDING_UPLOAD",
    uploaderId: caller.uid,
    uploaderName: caller.displayName || caller.email,
    replacesEvidenceId: replacesEvidenceId ?? null,
    version: 1,
    submissionVersion: null,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { evidenceId: evidenceRef.id, storagePath };
});

export const completeEvidenceUpload = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["MAKER"]);
  const obligationId = input.id("obligationId");
  const evidenceId = input.id("evidenceId");
  const ref = db.doc(`companies/${companyId}/obligations/${obligationId}`);
  const evidenceRef = ref.collection("evidence").doc(evidenceId);
  const pending = await evidenceRef.get();
  if (!pending.exists) throw fail.notFound("Evidence");
  const e = pending.data()!;
  if (e.uploaderId !== caller.uid) throw fail.denied("Only the uploader can complete this upload");
  if (e.status === "ACTIVE") return { status: "ACTIVE", version: e.version };
  if (e.status !== "PENDING_UPLOAD") throw fail.conflict("This upload can no longer be completed");

  const file = storage().bucket().file(String(e.storagePath));
  const [exists] = await file.exists();
  if (!exists) throw fail.conflict("The file has not finished uploading. Try again.");
  const [meta] = await file.getMetadata();
  const size = Number(meta.size ?? -1);
  if (size !== e.sizeBytes || String(meta.contentType ?? "").toLowerCase() !== e.contentType) {
    await file.delete({ ignoreNotFound: true });
    await evidenceRef.update({ status: "FAILED", failedReason: "Uploaded file did not match the declared size or type" });
    throw fail.invalid("The uploaded file did not match what was declared. Upload it again.");
  }

  const result = await db.runTransaction(async (tx) => {
    const [oSnap, eSnap] = await Promise.all([tx.get(ref), tx.get(evidenceRef)]);
    if (!oSnap.exists) throw fail.notFound("Obligation");
    const o = oSnap.data()!;
    requireEvidenceEditor(caller, o);
    if (eSnap.get("status") !== "PENDING_UPLOAD") return { status: String(eSnap.get("status")), version: eSnap.get("version") as number };
    let version = 1;
    let countDelta = 1;
    const replaces = eSnap.get("replacesEvidenceId") as string | null;
    if (replaces) {
      const oldRef = ref.collection("evidence").doc(replaces);
      const old = await tx.get(oldRef);
      if (old.exists && old.get("status") === "ACTIVE") {
        version = ((old.get("version") as number) ?? 1) + 1;
        countDelta = 0;
        tx.update(oldRef, { status: "SUPERSEDED", supersededBy: evidenceId, supersededAt: FieldValue.serverTimestamp() });
      }
    }
    tx.update(evidenceRef, { status: "ACTIVE", version, uploadedAt: FieldValue.serverTimestamp() });
    tx.update(ref, { evidenceCount: FieldValue.increment(countDelta), updatedAt: FieldValue.serverTimestamp() });
    tx.create(ref.collection("history").doc(), historyEntry(caller, "EVIDENCE_ADDED", o.status, o.status, null, { evidenceId, fileName: e.fileName, version }));
    writeAudit(tx, caller, {
      action: replaces ? "EVIDENCE_REPLACED" : "EVIDENCE_UPLOADED",
      recordType: "evidence",
      recordId: evidenceId,
      companyId,
      establishmentId: (o.establishmentId as string | null) ?? null,
      previous: replaces ? { evidenceId: replaces } : null,
      next: { obligationId, fileName: e.fileName, sizeBytes: e.sizeBytes, contentType: e.contentType, version },
    });
    return { status: "ACTIVE", version };
  });
  return result;
});

/** Maker: withdraw evidence that has not yet been part of a submission. The record is kept. */
export const withdrawEvidence = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["MAKER"]);
  const obligationId = input.id("obligationId");
  const evidenceId = input.id("evidenceId");
  const reason = input.string("reason", { max: 1000 });
  const ref = db.doc(`companies/${companyId}/obligations/${obligationId}`);
  const evidenceRef = ref.collection("evidence").doc(evidenceId);
  await db.runTransaction(async (tx) => {
    const [oSnap, eSnap] = await Promise.all([tx.get(ref), tx.get(evidenceRef)]);
    if (!oSnap.exists) throw fail.notFound("Obligation");
    if (!eSnap.exists) throw fail.notFound("Evidence");
    const o = oSnap.data()!;
    requireEvidenceEditor(caller, o);
    if (eSnap.get("status") !== "ACTIVE") throw fail.conflict("Only active evidence can be withdrawn");
    if (eSnap.get("submissionVersion") != null) throw fail.conflict("Evidence that was part of a submission is kept. Upload a replacement instead.");
    tx.update(evidenceRef, { status: "WITHDRAWN", withdrawnBy: caller.uid, withdrawnAt: FieldValue.serverTimestamp(), withdrawnReason: reason });
    tx.update(ref, { evidenceCount: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() });
    tx.create(ref.collection("history").doc(), historyEntry(caller, "EVIDENCE_WITHDRAWN", o.status, o.status, reason, { evidenceId }));
    writeAudit(tx, caller, { action: "EVIDENCE_WITHDRAWN", recordType: "evidence", recordId: evidenceId, companyId, establishmentId: (o.establishmentId as string | null) ?? null, previous: { status: "ACTIVE" }, next: { status: "WITHDRAWN" }, reason });
  });
  return { ok: true };
});
