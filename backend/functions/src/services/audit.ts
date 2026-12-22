/**
 * Append-only audit trail. Entries are written only by the backend inside the
 * same transaction / batch as the change they describe. Firestore rules deny
 * every client write to `auditLogs`, so entries cannot be edited or deleted.
 */
import { FieldValue, Transaction, WriteBatch } from "firebase-admin/firestore";
import { Caller } from "./access";
import { db } from "./common";

export interface AuditEntry {
  action: string;
  recordType: string;
  recordId: string;
  companyId: string | null;
  establishmentId?: string | null;
  previous?: unknown;
  next?: unknown;
  reason?: string | null;
}

/** Removes undefined values and caps size so audit payloads always store. */
function sanitize(value: unknown): unknown {
  if (value === undefined) return null;
  const json = JSON.stringify(value, (_k, v) => (v === undefined ? null : v));
  if (json === undefined) return null;
  if (json.length > 200_000) return { truncated: true, preview: json.slice(0, 2000) };
  return JSON.parse(json);
}

export function writeAudit(writer: Transaction | WriteBatch, actor: Caller | { uid: string; email: string }, entry: AuditEntry): void {
  const ref = db.collection("auditLogs").doc();
  const doc = {
    actorId: actor.uid,
    actorEmail: actor.email,
    action: entry.action,
    recordType: entry.recordType,
    recordId: entry.recordId,
    companyId: entry.companyId,
    establishmentId: entry.establishmentId ?? null,
    previous: sanitize(entry.previous ?? null),
    next: sanitize(entry.next ?? null),
    reason: entry.reason ?? null,
    at: FieldValue.serverTimestamp(),
  };
  // Transaction.set and WriteBatch.set share a signature.
  (writer as WriteBatch).set(ref, doc);
}

/** System actor used by scheduled jobs. */
export const SYSTEM_ACTOR = { uid: "system", email: "system@complydesk" };
