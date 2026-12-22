/**
 * Loads the starting lookups and settings into Firestore if they do not exist.
 *
 *   npm run build && npm run seed
 *
 * Uses Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS or
 * `gcloud auth application-default login`), or the emulator when
 * FIRESTORE_EMULATOR_HOST is set. Existing configuration is never overwritten.
 */
import { FieldValue } from "firebase-admin/firestore";
import { SYSTEM_ACTOR, writeAudit } from "../services/audit";
import { db } from "../services/common";
import { DEFAULT_NOTIFICATIONS, DEFAULT_SYSTEM, validateLookups } from "../services/config";
import { DEFAULT_LOOKUPS } from "./defaultLookups";

async function main() {
  const errors = validateLookups(DEFAULT_LOOKUPS as unknown as Record<string, unknown>);
  if (errors.length) throw new Error(`Default lookups are invalid: ${errors.join("; ")}`);
  const docs: Array<[string, object]> = [
    ["lookups", DEFAULT_LOOKUPS],
    ["system", DEFAULT_SYSTEM],
    ["notifications", DEFAULT_NOTIFICATIONS],
  ];
  for (const [id, data] of docs) {
    const ref = db.doc(`config/${id}`);
    const created = await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) return false;
      tx.set(ref, { ...data, updatedAt: FieldValue.serverTimestamp(), updatedBy: SYSTEM_ACTOR.uid });
      writeAudit(tx, SYSTEM_ACTOR, { action: "CONFIG_SEEDED", recordType: "config", recordId: id, companyId: null, next: data });
      return true;
    });
    console.log(created ? `config/${id}: created` : `config/${id}: already exists, left unchanged`);
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
